import { createHash } from "node:crypto";

import type {
  JiraClient,
  JiraClientFactory,
} from "../../application/services/jiraService";
import { defaultJiraBoardJql } from "../../domain/jira/models";
import type {
  JiraIssue,
  JiraSprint,
  JiraIssueActions,
  JiraAssignableUser,
  JiraTransition,
  JiraUser,
  JiraComment,
  JiraCommentPage,
  JiraSavedFilter,
} from "../../domain/jira/models";
import {
  authorizationHeader,
  type AtlassianCredential,
} from "../../application/services/atlassianAuth";
import { VscodeHttpTransport } from "../http/vscodeHttpTransport";
import { formatJiraDescription } from "../http/richText";
import { sanitizeConfluenceHtml } from "../confluence/fetchConfluenceClient";

type JsonRecord = Record<string, unknown>;
type SprintFieldCache = {
  entry?: {
    key: string;
    expiresAt: number;
    fields: Promise<readonly string[]>;
  };
};
const sprintFieldTimeoutMs = 1_500;
const sprintFieldCacheMs = 15 * 60_000;

export class FetchJiraClientFactory implements JiraClientFactory {
  private readonly sprintFields: SprintFieldCache = {};

  public constructor(
    private readonly transport: VscodeHttpTransport = new VscodeHttpTransport(),
  ) {}

  public create(baseUrl: string, credential: AtlassianCredential): JiraClient {
    return new FetchJiraClient(
      baseUrl,
      credential,
      this.transport,
      this.sprintFields,
    );
  }
}

export class JiraRequestError extends Error {
  public constructor(public readonly status: number) {
    super(`Jira request failed (${status}).`);
  }
}

export class FetchJiraClient implements JiraClient {
  public constructor(
    private readonly baseUrl: string,
    private readonly credential: AtlassianCredential,
    private readonly transport: VscodeHttpTransport = new VscodeHttpTransport(),
    private readonly sprintFieldCache: SprintFieldCache = {},
  ) {}

  public async getCurrentUser(): Promise<JiraUser> {
    const data = await this.request(`/rest/api/${this.apiVersion}/myself`);
    return {
      accountId: requiredString(data.accountId ?? data.key ?? data.name),
      displayName: requiredString(data.displayName),
      ...(typeof data.emailAddress === "string"
        ? { emailAddress: data.emailAddress }
        : {}),
    };
  }

  public async getSavedFilters(): Promise<readonly JiraSavedFilter[]> {
    const filters = new Map<string, JiraSavedFilter>();
    let startAt = 0;
    for (let page = 0; page < 20 && startAt < 500; page++) {
      const hostname = new URL(this.baseUrl).hostname;
      const cloud =
        this.apiVersion === 3 ||
        hostname.endsWith(".atlassian.net") ||
        hostname === "api.atlassian.com";
      const result = await this.request(
        cloud
          ? `/rest/api/${this.apiVersion}/filter/search?startAt=${startAt}&maxResults=50&orderBy=name&expand=jql`
          : "/rest/api/2/filter/favourite?expand=jql",
        {},
        !cloud,
      );
      if (!Array.isArray(result.values))
        throw new Error("Invalid saved filter response.");
      for (const value of result.values.slice(0, 500 - startAt)) {
        if (
          !isRecord(value) ||
          typeof value.id !== "string" ||
          !/^[1-9][0-9]{0,19}$/u.test(value.id) ||
          typeof value.name !== "string" ||
          !value.name.trim() ||
          value.name.length > 200 ||
          typeof value.jql !== "string" ||
          !value.jql.trim() ||
          value.jql.length > 500 ||
          /[\0\r\n]/u.test(value.jql)
        )
          throw new Error("Invalid saved filter.");
        filters.set(value.id, {
          id: value.id,
          name: value.name,
          jql: value.jql,
        });
      }
      startAt += result.values.length;
      if (
        !cloud ||
        result.isLast === true ||
        result.values.length === 0 ||
        (typeof result.total === "number" && startAt >= result.total)
      )
        break;
    }
    return [...filters.values()].sort((a, b) => a.name.localeCompare(b.name));
  }

  public async getAssignedIssues(): Promise<readonly JiraIssue[]> {
    return this.searchIssues(defaultJiraBoardJql);
  }

  public async searchIssues(query: string): Promise<readonly JiraIssue[]> {
    return (await this.search(query, 1)).issues;
  }

  public async searchBoard(
    query: string | undefined,
    pages: number,
    includeSprints = false,
  ) {
    const fields = includeSprints ? await this.getSprintFields() : [];
    return this.search(query, pages, fields);
  }

  private getSprintFields(): Promise<readonly string[]> {
    const key = createHash("sha256")
      .update(
        JSON.stringify([this.baseUrl, authorizationHeader(this.credential)]),
      )
      .digest("hex");
    const cached = this.sprintFieldCache.entry;
    if (cached?.key === key && cached.expiresAt > Date.now())
      return cached.fields;

    const fields = this.request(
      `/rest/api/${this.apiVersion}/field`,
      { signal: AbortSignal.timeout(sprintFieldTimeoutMs) },
      true,
    )
      .then(({ values }) => {
        if (!Array.isArray(values)) throw new Error("Invalid Jira field list.");
        const ids = values.flatMap((field) =>
          isRecord(field) &&
          isRecord(field.schema) &&
          field.schema.custom === "com.pyxis.greenhopper.jira:gh-sprint" &&
          typeof field.id === "string" &&
          /^customfield_\d{1,20}$/u.test(field.id)
            ? [field.id]
            : [],
        );
        return [...new Set(ids)].slice(0, 10);
      })
      .catch(() => {
        if (this.sprintFieldCache.entry?.fields === fields)
          delete this.sprintFieldCache.entry;
        return [];
      });
    this.sprintFieldCache.entry = {
      key,
      expiresAt: Date.now() + sprintFieldCacheMs,
      fields,
    };
    return fields;
  }

  private async search(
    query: string | undefined,
    pages: number,
    sprintFields: readonly string[] = [],
  ) {
    const cloud = this.credential.type === "basic";
    const searchPath = cloud ? "/rest/api/3/search/jql" : "/rest/api/2/search";
    const issues = new Map<string, JiraIssue>();
    const seenTokens = new Set<string>();
    let nextPageToken: string | undefined;
    let startAt = 0;
    let hasMore = false;
    for (let page = 0; page < Math.min(pages, 10); page++) {
      const data = await this.request(searchPath, {
        method: "POST",
        body: JSON.stringify({
          jql: query ?? defaultJiraBoardJql,
          ...(cloud
            ? nextPageToken
              ? { nextPageToken }
              : {}
            : startAt
              ? { startAt }
              : {}),
          maxResults: 50,
          fields: [
            "summary",
            "status",
            "updated",
            "description",
            "issuetype",
            "priority",
            "assignee",
            "reporter",
            "parent",
            "labels",
            "created",
            "project",
            ...sprintFields,
          ],
        }),
      });
      if (!Array.isArray(data.issues))
        throw new Error("Invalid Jira response.");
      for (const value of data.issues) {
        const issue = toIssue(value, sprintFields);
        issues.set(issue.id, issue);
      }
      startAt += data.issues.length;
      nextPageToken =
        typeof data.nextPageToken === "string" && data.nextPageToken
          ? data.nextPageToken
          : undefined;
      hasMore = cloud
        ? !!nextPageToken && data.isLast !== true
        : data.issues.length > 0 &&
          typeof data.total === "number" &&
          startAt < data.total;
      if (!hasMore) break;
      if (nextPageToken) {
        if (seenTokens.has(nextPageToken))
          throw new Error("Jira repeated a page token.");
        seenTokens.add(nextPageToken);
      }
    }
    return { issues: [...issues.values()], hasMore };
  }

  public async getIssue(issueKey: string): Promise<JiraIssue> {
    return toIssue(
      await this.request(
        `/rest/api/${this.apiVersion}/issue/${encodeURIComponent(issueKey)}?fields=summary,status,updated,description,issuetype,priority,assignee,reporter,parent,labels,created&expand=renderedFields`,
      ),
    );
  }

  public async getIssueActions(issueKey: string): Promise<JiraIssueActions> {
    const encodedKey = encodeURIComponent(issueKey);
    const [users, transitions] = await Promise.all([
      this.request(
        `/rest/api/${this.apiVersion}/user/assignable/search?issueKey=${encodedKey}&startAt=0&maxResults=100`,
        {},
        true,
      ),
      this.request(
        `/rest/api/${this.apiVersion}/issue/${encodedKey}/transitions`,
      ),
    ]);
    if (!Array.isArray(users.values) || users.values.length > 100)
      throw new Error("Invalid Jira assignee response.");
    if (
      !Array.isArray(transitions.transitions) ||
      transitions.transitions.length > 100
    )
      throw new Error("Invalid Jira transition response.");
    return {
      users: users.values.map(toAssignableUser),
      transitions: transitions.transitions.map(toTransition),
    };
  }

  public async assignIssue(
    issueKey: string,
    assigneeId: string | null,
  ): Promise<void> {
    await this.request(
      `/rest/api/${this.apiVersion}/issue/${encodeURIComponent(issueKey)}/assignee`,
      {
        method: "PUT",
        body: JSON.stringify(
          this.apiVersion === 3
            ? { accountId: assigneeId }
            : { name: assigneeId },
        ),
      },
      false,
      true,
    );
  }

  public async transitionIssue(
    issueKey: string,
    transitionId: string,
  ): Promise<void> {
    await this.request(
      `/rest/api/${this.apiVersion}/issue/${encodeURIComponent(issueKey)}/transitions`,
      {
        method: "POST",
        body: JSON.stringify({ transition: { id: transitionId } }),
      },
      false,
      true,
    );
  }

  private get apiVersion(): 2 | 3 {
    return this.credential.type === "basic" ? 3 : 2;
  }

  public async getComments(
    issueKey: string,
    startAt: number,
  ): Promise<JiraCommentPage> {
    const data = await this.request(
      `/rest/api/${this.apiVersion}/issue/${encodeURIComponent(issueKey)}/comment?startAt=${startAt}&maxResults=50&orderBy=created&expand=renderedBody`,
    );
    if (!Array.isArray(data.comments) || data.comments.length > 50)
      throw new Error("Invalid Jira comments.");
    const next = startAt + data.comments.length;
    return {
      comments: data.comments.map(toComment),
      ...(typeof data.total === "number" && next < data.total && next > startAt
        ? { nextStartAt: next }
        : {}),
    };
  }
  public async addComment(
    issueKey: string,
    text: string,
  ): Promise<JiraComment> {
    const body =
      this.apiVersion === 3
        ? {
            type: "doc",
            version: 1,
            content: text.split(/\r\n|\n|\r/u).map((line) => ({
              type: "paragraph",
              content: line ? [{ type: "text", text: line }] : [],
            })),
          }
        : text;
    return toComment(
      await this.request(
        `/rest/api/${this.apiVersion}/issue/${encodeURIComponent(issueKey)}/comment?expand=renderedBody`,
        { method: "POST", body: JSON.stringify({ body }) },
      ),
    );
  }

  private async request(
    path: string,
    init: RequestInit = {},
    arrayResponse = false,
    emptyResponse = false,
  ): Promise<JsonRecord> {
    const response = await this.transport.fetch(`${this.baseUrl}${path}`, {
      ...init,
      headers: {
        Accept: "application/json",
        Authorization: authorizationHeader(this.credential),
        ...(init.body ? { "Content-Type": "application/json" } : {}),
      },
    });
    if (!response.ok) throw new JiraRequestError(response.status);
    const declaredLength = Number(response.headers.get("content-length") ?? 0);
    if (declaredLength > 2_000_000)
      throw new Error("Jira response is too large.");
    const body = await response.text();
    if (body.length > 2_000_000) throw new Error("Jira response is too large.");
    if (emptyResponse && !body) return {};
    const parsed: unknown = JSON.parse(body);
    if (arrayResponse && Array.isArray(parsed)) return { values: parsed };
    if (!isRecord(parsed)) throw new Error("Invalid Jira response.");
    return parsed;
  }
}

function toAssignableUser(value: unknown): JiraAssignableUser {
  if (!isRecord(value)) throw new Error("Invalid Jira assignee.");
  const id = value.accountId ?? value.name ?? value.key;
  return {
    id: boundedString(id, 255, "Invalid Jira assignee."),
    displayName: boundedString(
      value.displayName,
      200,
      "Invalid Jira assignee.",
    ),
  };
}

function toTransition(value: unknown): JiraTransition {
  if (!isRecord(value) || !isRecord(value.to))
    throw new Error("Invalid Jira transition.");
  const id = boundedString(value.id, 20, "Invalid Jira transition.");
  if (!/^[1-9][0-9]{0,19}$/u.test(id))
    throw new Error("Invalid Jira transition.");
  return {
    id,
    name: boundedString(value.name, 200, "Invalid Jira transition."),
    toStatus: boundedString(value.to.name, 200, "Invalid Jira transition."),
  };
}

function toComment(value: unknown): JiraComment {
  if (!isRecord(value)) throw new Error("Invalid Jira comment.");
  return {
    id: requiredString(value.id),
    author:
      isRecord(value.author) && typeof value.author.displayName === "string"
        ? value.author.displayName
        : "Unknown",
    createdAt: requiredString(value.created),
    html: sanitizeConfluenceHtml(
      typeof value.renderedBody === "string"
        ? value.renderedBody
        : formatJiraDescription(value.body),
    ).html,
  };
}

function toActiveSprint(value: unknown): JiraSprint | undefined {
  let sprint: JsonRecord;
  if (isRecord(value) && value.state === "active") sprint = value;
  else if (
    typeof value === "string" &&
    value.startsWith("com.atlassian.greenhopper.service.sprint.Sprint@")
  ) {
    const fields = Object.fromEntries(
      [...value.matchAll(/[,[]([a-zA-Z]+)=([^,\]\r\n]*)/gu)].map(
        (match): [string, string] => [match[1]!, match[2]!],
      ),
    );
    if (fields.state !== "ACTIVE") return;
    sprint = fields;
  } else return;
  const name = typeof sprint.name === "string" ? sprint.name.trim() : "";
  if (!name || name.length > 200) return;
  const id =
    typeof sprint.id === "string" || typeof sprint.id === "number"
      ? String(sprint.id)
      : "";
  const date = (value: unknown) =>
    typeof value === "string" &&
    value.length <= 40 &&
    Number.isFinite(Date.parse(value))
      ? value
      : undefined;
  return {
    id: /^\d{1,20}$/u.test(id) ? id : name,
    name,
    startDate: date(sprint.startDate),
    endDate: date(sprint.endDate),
  };
}

function toIssue(
  value: unknown,
  sprintFields: readonly string[] = [],
): JiraIssue {
  if (!isRecord(value) || !isRecord(value.fields))
    throw new Error("Invalid Jira issue.");
  const status = value.fields.status;
  const issueType = value.fields.issuetype;
  const priority = value.fields.priority;
  const assignee = value.fields.assignee;
  const assigneeId = isRecord(assignee)
    ? (assignee.accountId ?? assignee.name ?? assignee.key)
    : undefined;
  const reporter = value.fields.reporter;
  const parent = value.fields.parent;
  const labels = value.fields.labels;
  const project = value.fields.project;
  const fields = value.fields;
  const activeSprints = sprintFields.flatMap((field) => {
    const sprints: unknown = fields[field];
    return Array.isArray(sprints)
      ? sprints.flatMap((value: unknown) => {
          const sprint = toActiveSprint(value);
          return sprint ? [sprint] : [];
        })
      : [];
  });
  const statusCategory =
    isRecord(status) && isRecord(status.statusCategory)
      ? status.statusCategory.key
      : undefined;
  const rendered = isRecord(value.renderedFields)
    ? value.renderedFields.description
    : undefined;
  const descriptionHtml = sanitizeConfluenceHtml(
    typeof rendered === "string" && rendered.trim()
      ? rendered
      : formatJiraDescription(value.fields.description),
  ).html;
  return {
    id: requiredString(value.id),
    key: requiredString(value.key),
    summary: requiredString(value.fields.summary),
    status: isRecord(status) ? requiredString(status.name) : "Unknown",
    ...(isRecord(project) &&
    typeof project.name === "string" &&
    project.name.trim() &&
    project.name.length <= 200
      ? { project: project.name.trim() }
      : {}),
    ...(activeSprints.length ? { activeSprints } : {}),
    ...(statusCategory === "new" ||
    statusCategory === "indeterminate" ||
    statusCategory === "done"
      ? { statusCategory }
      : {}),
    updatedAt: requiredString(value.fields.updated),
    ...(descriptionHtml ? { descriptionHtml } : {}),
    ...(descriptionText(value.fields.description)
      ? { description: descriptionText(value.fields.description) }
      : {}),
    ...(isRecord(issueType) && typeof issueType.name === "string"
      ? { issueType: issueType.name }
      : {}),
    ...(isRecord(priority) && typeof priority.name === "string"
      ? { priority: priority.name }
      : {}),
    ...(isRecord(assignee) && typeof assignee.displayName === "string"
      ? { assignee: assignee.displayName }
      : {}),
    ...(typeof assigneeId === "string" ? { assigneeId } : {}),
    ...(isRecord(reporter) && typeof reporter.displayName === "string"
      ? { reporter: reporter.displayName }
      : {}),
    ...(isRecord(parent) && typeof parent.key === "string"
      ? { parentKey: parent.key }
      : {}),
    ...(Array.isArray(labels) &&
    labels.every((label) => typeof label === "string")
      ? { labels }
      : {}),
    ...(typeof value.fields.created === "string"
      ? { createdAt: value.fields.created }
      : {}),
  };
}

function descriptionText(value: unknown): string | undefined {
  if (typeof value === "string") return value;
  if (!isRecord(value) && !Array.isArray(value)) return undefined;
  const parts: string[] = [];
  const visit = (node: unknown): void => {
    if (isRecord(node)) {
      if (typeof node.text === "string") parts.push(node.text);
      if (Array.isArray(node.content)) node.content.forEach(visit);
      if (node.type === "paragraph" || node.type === "heading")
        parts.push("\n");
    } else if (Array.isArray(node)) node.forEach(visit);
  };
  visit(value);
  const result = parts.join("").trim();
  return result || undefined;
}

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function requiredString(value: unknown): string {
  if (typeof value !== "string" || value.length === 0 || value.length > 100_000)
    throw new Error("Invalid Jira response.");
  return value;
}

function boundedString(value: unknown, limit: number, message: string): string {
  if (
    typeof value !== "string" ||
    !value.trim() ||
    value.length > limit ||
    /[\0\r\n]/u.test(value)
  )
    throw new Error(message);
  return value;
}
