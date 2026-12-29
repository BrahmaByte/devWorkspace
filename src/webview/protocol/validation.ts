import {
  trackedActions,
  type RequestCorrelation,
  shellPages,
  type ShellPage,
  type WebviewRequest,
} from "./messages";
import {
  githubOwner,
  githubPullRequestId,
  githubRepositoryId,
  validPullRequestAge,
  type GitHubPullRequestFilters,
} from "../../domain/github";
import {
  calendarYear,
  calendarId,
  validCalendarInput,
  validLeaveType,
} from "../../domain/calendar";
import { noteLimits } from "../../application/services/noteService";
import { stickyColors, type StickyColor } from "../../domain/notes/models";
import { workspaceLimits } from "../../application/services/workspaceService";
import { jiraLimits } from "../../application/services/jiraService";
import { confluenceLimits } from "../../application/services/confluenceService";
import { jiraBoardLimits } from "../../application/services/jiraService";
import {
  jiraBoardStatuses,
  jiraQuickFilters,
  type JiraBoardStatus,
  type JiraQuickFilter,
} from "../../domain/jira/models";
import { searchLimit } from "../../application/services/searchService";
import { urlGroupLimits } from "../../application/services/urlGroupService";
import {
  searchResultTypes,
  type SearchResultType,
} from "../../domain/search/models";

export type ParseResult = { readonly correlation?: RequestCorrelation } & (
  | { readonly ok: true; readonly value: WebviewRequest }
  | { readonly ok: false; readonly error: string }
);

function isRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    return false;
  const prototype = Object.getPrototypeOf(value) as unknown;
  return prototype === Object.prototype || prototype === null;
}

function hasOnlyKeys(
  value: Record<string, unknown>,
  allowed: readonly string[],
): boolean {
  return Object.keys(value).every((key) => allowed.includes(key));
}

function isShellPage(value: unknown): value is ShellPage {
  return (
    typeof value === "string" &&
    (shellPages as readonly string[]).includes(value)
  );
}

function isString(value: unknown, maximum: number): value is string {
  return typeof value === "string" && value.length <= maximum;
}

function isId(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f-]{36}$/iu.test(value);
}

function isStickyColor(value: unknown): value is StickyColor {
  return (
    typeof value === "string" &&
    (stickyColors as readonly string[]).includes(value)
  );
}

function isOptionalString(
  value: unknown,
  maximum: number,
): value is string | undefined {
  return value === undefined || isString(value, maximum);
}
function isJiraBoardStatus(value: unknown): value is JiraBoardStatus {
  return (
    typeof value === "string" &&
    (jiraBoardStatuses as readonly string[]).includes(value)
  );
}
function isSearchResultType(value: unknown): value is SearchResultType {
  return (
    typeof value === "string" &&
    (searchResultTypes as readonly string[]).includes(value)
  );
}
function isRequestId(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9]{32}$/u.test(value);
}

export function parseWebviewRequest(value: unknown): ParseResult {
  if (isRecord(value) && "requestId" in value) {
    const requestType = trackedActions.find((type) => type === value.type);
    if (requestType) {
      const { requestId, ...payload } = value;
      if (!isRequestId(requestId))
        return { ok: false, error: "Invalid request ID." };
      // Retain only validated metadata so rejected payloads can unlock their own control.
      return {
        ...parsePayload(payload),
        correlation: { requestType, requestId },
      };
    }
  }
  return parsePayload(value);
}

function parsePayload(value: unknown): ParseResult {
  if (!isRecord(value) || typeof value.type !== "string") {
    return { ok: false, error: "Message must be an object with a type." };
  }
  if (value.type.startsWith("github.")) {
    if (
      [
        "github.configure",
        "github.disconnect",
        "github.refresh",
        "github.discoverMore",
        "github.status",
      ].includes(value.type) &&
      hasOnlyKeys(value, ["type"])
    )
      return {
        ok: true,
        value: {
          type: value.type as
            | "github.configure"
            | "github.disconnect"
            | "github.refresh"
            | "github.discoverMore"
            | "github.status",
        },
      };
    if (
      value.type === "github.repositories" &&
      hasOnlyKeys(value, ["type", "owner", "more"]) &&
      githubOwner(value.owner) &&
      typeof value.more === "boolean"
    )
      return {
        ok: true,
        value: { type: value.type, owner: value.owner, more: value.more },
      };
    if (
      value.type === "github.clone" &&
      hasOnlyKeys(value, ["type", "id"]) &&
      githubRepositoryId(value.id)
    )
      return { ok: true, value: { type: value.type, id: value.id } };
    if (
      value.type === "github.pullRequests.refresh" &&
      hasOnlyKeys(value, ["type", "filters"])
    ) {
      if (value.filters === undefined)
        return { ok: true, value: { type: value.type } };
      if (
        !isRecord(value.filters) ||
        !hasOnlyKeys(value.filters, ["author", "org", "maxAgeDays"])
      )
        return { ok: false, error: "Invalid pull request filters." };
      const rawAuthor = value.filters.author;
      const rawOrg = value.filters.org;
      const rawAge = value.filters.maxAgeDays;
      const author =
        rawAuthor === undefined || rawAuthor === ""
          ? ""
          : githubOwner(rawAuthor)
            ? rawAuthor
            : undefined;
      const org =
        rawOrg === undefined || rawOrg === ""
          ? ""
          : githubOwner(rawOrg)
            ? rawOrg
            : undefined;
      const maxAgeDays =
        rawAge === undefined
          ? 30
          : validPullRequestAge(rawAge)
            ? rawAge
            : undefined;
      if (author === undefined || org === undefined || maxAgeDays === undefined)
        return { ok: false, error: "Invalid pull request filters." };
      const filters: GitHubPullRequestFilters = { author, org, maxAgeDays };
      return { ok: true, value: { type: value.type, filters } };
    }
    if (
      value.type === "github.pullRequests.more" &&
      hasOnlyKeys(value, ["type", "tab"]) &&
      (value.tab === "review" || value.tab === "authored")
    )
      return { ok: true, value: { type: value.type, tab: value.tab } };
    if (
      value.type === "github.pullRequests.diff" &&
      hasOnlyKeys(value, ["type", "id", "requestId"]) &&
      githubPullRequestId(value.id) &&
      typeof value.requestId === "number" &&
      Number.isSafeInteger(value.requestId) &&
      value.requestId > 0
    )
      return {
        ok: true,
        value: { type: value.type, id: value.id, requestId: value.requestId },
      };
    if (
      value.type === "github.pullRequests.open" &&
      hasOnlyKeys(value, ["type", "id"]) &&
      githubPullRequestId(value.id)
    )
      return { ok: true, value: { type: value.type, id: value.id } };
    if (
      value.type === "github.pullRequests.review" &&
      hasOnlyKeys(value, ["type", "id", "decision", "headSha"]) &&
      githubPullRequestId(value.id) &&
      typeof value.headSha === "string" &&
      /^[a-f0-9]{40}$/u.test(value.headSha) &&
      (value.decision === "approve" || value.decision === "request_changes")
    )
      return {
        ok: true,
        value: {
          type: value.type,
          id: value.id,
          headSha: value.headSha,
          decision: value.decision,
        },
      };
    return {
      ok: false,
      error:
        "Invalid GitHub action. Credentials, URLs and paths cannot be supplied by the Webview.",
    };
  }
  if (value.type === "calendar.json.add") {
    return hasOnlyKeys(value, ["type", "year", "holidays", "color"]) &&
      calendarYear(value.year) &&
      typeof value.holidays === "boolean" &&
      typeof value.color === "string" &&
      /^#[a-f0-9]{6}$/iu.test(value.color)
      ? {
          ok: true,
          value: {
            type: value.type,
            year: value.year,
            holidays: value.holidays,
            color: value.color as `#${string}`,
          },
        }
      : { ok: false, error: "Invalid JSON calendar request." };
  }
  if (
    value.type === "calendar.json.refresh" ||
    value.type === "calendar.json.remove"
  ) {
    return hasOnlyKeys(value, ["type", "year", "id"]) &&
      calendarYear(value.year) &&
      calendarId(value.id)
      ? {
          ok: true,
          value: { type: value.type, year: value.year, id: value.id },
        }
      : { ok: false, error: "Invalid JSON calendar request." };
  }
  if (
    value.type === "calendar.json.event" ||
    value.type === "calendar.json.open"
  ) {
    return hasOnlyKeys(value, ["type", "year", "id"]) &&
      calendarYear(value.year) &&
      typeof value.id === "string" &&
      /^[a-f0-9-]{36}:[a-f0-9]{64}$/iu.test(value.id)
      ? {
          ok: true,
          value: { type: value.type, year: value.year, id: value.id },
        }
      : { ok: false, error: "Invalid JSON calendar event." };
  }
  if (value.type.startsWith("calendar.")) {
    let request: WebviewRequest | undefined;
    if (calendarYear(value.year)) {
      if (
        value.type === "calendar.refresh" &&
        hasOnlyKeys(value, ["type", "year"])
      )
        request = { type: value.type, year: value.year };
      else if (
        value.type === "calendar.save" &&
        hasOnlyKeys(value, ["type", "year", "entry"]) &&
        validCalendarInput(value.entry)
      )
        request = { type: value.type, year: value.year, entry: value.entry };
      else if (
        (value.type === "calendar.delete" ||
          value.type === "calendar.type.delete") &&
        hasOnlyKeys(value, ["type", "year", "id"]) &&
        calendarId(value.id)
      )
        request = { type: value.type, year: value.year, id: value.id };
      else if (
        value.type === "calendar.type.save" &&
        hasOnlyKeys(value, ["type", "year", "leaveType"]) &&
        validLeaveType(value.leaveType)
      )
        request = {
          type: value.type,
          year: value.year,
          leaveType: value.leaveType,
        };
    }
    return request
      ? { ok: true, value: request }
      : { ok: false, error: "Invalid calendar request." };
  }
  if (value.type === "shell.ready") {
    return hasOnlyKeys(value, ["type"])
      ? { ok: true, value: { type: "shell.ready" } }
      : { ok: false, error: "shell.ready contains unknown fields." };
  }
  if (value.type === "shell.fullscreen") {
    return hasOnlyKeys(value, ["type"])
      ? { ok: true, value: { type: "shell.fullscreen" } }
      : { ok: false, error: "shell.fullscreen contains unknown fields." };
  }
  if (value.type === "walkthrough.open") {
    return hasOnlyKeys(value, ["type"])
      ? { ok: true, value: { type: "walkthrough.open" } }
      : { ok: false, error: "walkthrough.open contains unknown fields." };
  }
  if (value.type === "home.refresh") {
    return hasOnlyKeys(value, ["type"])
      ? { ok: true, value: { type: "home.refresh" } }
      : { ok: false, error: "home.refresh contains unknown fields." };
  }
  if (value.type === "home.search") {
    return hasOnlyKeys(value, ["type", "query"]) &&
      isString(value.query, noteLimits.search)
      ? { ok: true, value: { type: "home.search", query: value.query } }
      : { ok: false, error: "home.search is invalid." };
  }
  if (value.type === "urls.create" || value.type === "urls.update") {
    const update = value.type === "urls.update";
    return hasOnlyKeys(
      value,
      update ? ["type", "id", "name", "urls"] : ["type", "name", "urls"],
    ) &&
      (!update || isId(value.id)) &&
      isString(value.name, urlGroupLimits.name) &&
      Array.isArray(value.urls) &&
      value.urls.length > 0 &&
      value.urls.length <= urlGroupLimits.urls &&
      value.urls.every((url) => isString(url, urlGroupLimits.url))
      ? {
          ok: true,
          value: update
            ? {
                type: "urls.update",
                id: value.id as string,
                name: value.name,
                urls: value.urls,
              }
            : { type: "urls.create", name: value.name, urls: value.urls },
        }
      : { ok: false, error: "urls.create is invalid." };
  }
  if (value.type === "urls.delete" || value.type === "urls.openAll") {
    return hasOnlyKeys(value, ["type", "id"]) && isId(value.id)
      ? { ok: true, value: { type: value.type, id: value.id } }
      : { ok: false, error: `${value.type} is invalid.` };
  }
  if (value.type === "urls.open") {
    return hasOnlyKeys(value, ["type", "id", "index"]) &&
      isId(value.id) &&
      Number.isInteger(value.index) &&
      Number(value.index) >= 0 &&
      Number(value.index) < urlGroupLimits.urls
      ? {
          ok: true,
          value: {
            type: "urls.open",
            id: value.id,
            index: Number(value.index),
          },
        }
      : { ok: false, error: "urls.open is invalid." };
  }
  if (value.type === "apps.browse") {
    return hasOnlyKeys(value, ["type"])
      ? { ok: true, value: { type: "apps.browse" } }
      : { ok: false, error: "apps.browse is invalid." };
  }
  if (
    value.type === "apps.launch" ||
    value.type === "apps.close" ||
    value.type === "apps.delete"
  ) {
    return hasOnlyKeys(value, ["type", "id"]) && isId(value.id)
      ? { ok: true, value: { type: value.type, id: value.id } }
      : { ok: false, error: `${value.type} is invalid.` };
  }
  if (value.type === "search.query") {
    return hasOnlyKeys(value, ["type", "query"]) &&
      typeof value.query === "string" &&
      value.query.length <= searchLimit &&
      !/[\r\n\0]/u.test(value.query)
      ? { ok: true, value: { type: "search.query", query: value.query } }
      : { ok: false, error: "search.query is invalid." };
  }
  if (value.type === "search.open") {
    return hasOnlyKeys(value, ["type", "resultType", "id"]) &&
      isSearchResultType(value.resultType) &&
      typeof value.id === "string" &&
      value.id.length > 0 &&
      value.id.length <= 100
      ? {
          ok: true,
          value: {
            type: "search.open",
            resultType: value.resultType,
            id: value.id,
          },
        }
      : { ok: false, error: "search.open is invalid." };
  }
  if (value.type === "github.tokenHelp") {
    return hasOnlyKeys(value, ["type"])
      ? { ok: true, value: { type: value.type } }
      : { ok: false, error: `${value.type} contains unknown fields.` };
  }
  if (value.type === "confluence.connect") {
    return hasOnlyKeys(value, ["type", "baseUrl"]) &&
      isString(value.baseUrl, confluenceLimits.url)
      ? {
          ok: true,
          value: {
            type: "confluence.connect",
            baseUrl: value.baseUrl,
          },
        }
      : { ok: false, error: "confluence.connect is invalid." };
  }
  if (
    value.type === "network.configure" ||
    value.type === "confluence.refresh" ||
    value.type === "confluence.disconnect"
  ) {
    return hasOnlyKeys(value, ["type"])
      ? { ok: true, value: { type: value.type } }
      : { ok: false, error: `${value.type} is invalid.` };
  }
  if (value.type === "confluence.search") {
    return hasOnlyKeys(value, ["type", "query"]) &&
      typeof value.query === "string" &&
      value.query.trim().length > 0 &&
      value.query.length <= confluenceLimits.search &&
      !/[\r\n\0]/u.test(value.query)
      ? { ok: true, value: { type: "confluence.search", query: value.query } }
      : { ok: false, error: "confluence.search is invalid." };
  }
  if (value.type === "confluence.link.open") {
    return hasOnlyKeys(value, ["type", "linkId"]) &&
      typeof value.linkId === "string" &&
      /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u.test(value.linkId)
      ? { ok: true, value: { type: value.type, linkId: value.linkId } }
      : { ok: false, error: "confluence.link.open is invalid." };
  }
  if (
    value.type === "confluence.open" ||
    value.type === "confluence.reader" ||
    value.type === "confluence.export" ||
    value.type === "confluence.preview" ||
    value.type === "confluence.bookmark"
  ) {
    return hasOnlyKeys(value, ["type", "id", "noteId"]) &&
      typeof value.id === "string" &&
      /^[0-9A-Za-z_-]{1,100}$/u.test(value.id) &&
      (value.noteId === undefined ||
        ((value.type === "confluence.open" ||
          value.type === "confluence.reader" ||
          value.type === "confluence.export") &&
          typeof value.noteId === "string" &&
          /^[0-9a-f-]{36}$/iu.test(value.noteId)))
      ? {
          ok: true,
          value: {
            type: value.type,
            id: value.id,
            ...(value.noteId === undefined ? {} : { noteId: value.noteId }),
          },
        }
      : { ok: false, error: `${value.type} is invalid.` };
  }
  if (value.type === "jira.connect") {
    return hasOnlyKeys(value, ["type", "baseUrl"]) &&
      isString(value.baseUrl, jiraLimits.url)
      ? {
          ok: true,
          value: {
            type: "jira.connect",
            baseUrl: value.baseUrl,
          },
        }
      : { ok: false, error: "jira.connect is invalid." };
  }
  if (
    value.type === "jira.refresh" ||
    value.type === "jira.disconnect" ||
    value.type === "jira.more"
  ) {
    return hasOnlyKeys(value, ["type"])
      ? { ok: true, value: { type: value.type } }
      : { ok: false, error: `${value.type} is invalid.` };
  }
  if (value.type === "jira.comments" || value.type === "jira.comment.add") {
    const key =
      typeof value.issueKey === "string" &&
      /^[A-Z][A-Z0-9_]{0,19}-[1-9][0-9]{0,9}$/u.test(value.issueKey);
    if (!key) return { ok: false, error: "Invalid issue key." };
    if (
      value.type === "jira.comments" &&
      hasOnlyKeys(value, ["type", "issueKey", "startAt"]) &&
      typeof value.startAt === "number" &&
      Number.isInteger(value.startAt) &&
      value.startAt >= 0 &&
      value.startAt <= 1_000_000
    )
      return {
        ok: true,
        value: {
          type: value.type,
          issueKey: value.issueKey as string,
          startAt: value.startAt,
        },
      };
    if (
      value.type === "jira.comment.add" &&
      hasOnlyKeys(value, ["type", "issueKey", "body"]) &&
      typeof value.body === "string" &&
      value.body.trim().length > 0 &&
      value.body.length <= 10_000 &&
      !value.body.includes("\0")
    )
      return {
        ok: true,
        value: {
          type: value.type,
          issueKey: value.issueKey as string,
          body: value.body,
        },
      };
    return { ok: false, error: "Invalid Jira comment request." };
  }
  if (
    value.type === "jira.issue" ||
    value.type === "jira.open" ||
    value.type === "jira.actions"
  ) {
    return hasOnlyKeys(value, ["type", "issueKey"]) &&
      typeof value.issueKey === "string" &&
      /^[A-Z][A-Z0-9_]{0,19}-[1-9][0-9]{0,9}$/u.test(value.issueKey)
      ? { ok: true, value: { type: value.type, issueKey: value.issueKey } }
      : { ok: false, error: `${value.type} is invalid.` };
  }
  if (value.type === "jira.assign") {
    return hasOnlyKeys(value, ["type", "issueKey", "assigneeId"]) &&
      typeof value.issueKey === "string" &&
      /^[A-Z][A-Z0-9_]{0,19}-[1-9][0-9]{0,9}$/u.test(value.issueKey) &&
      (value.assigneeId === null ||
        (typeof value.assigneeId === "string" &&
          value.assigneeId.length > 0 &&
          value.assigneeId.length <= 255 &&
          !/[\0\r\n]/u.test(value.assigneeId)))
      ? {
          ok: true,
          value: {
            type: "jira.assign",
            issueKey: value.issueKey,
            assigneeId: value.assigneeId,
          },
        }
      : { ok: false, error: "jira.assign is invalid." };
  }
  if (value.type === "jira.transition") {
    return hasOnlyKeys(value, ["type", "issueKey", "transitionId"]) &&
      typeof value.issueKey === "string" &&
      /^[A-Z][A-Z0-9_]{0,19}-[1-9][0-9]{0,9}$/u.test(value.issueKey) &&
      typeof value.transitionId === "string" &&
      /^[1-9][0-9]{0,19}$/u.test(value.transitionId)
      ? {
          ok: true,
          value: {
            type: "jira.transition",
            issueKey: value.issueKey,
            transitionId: value.transitionId,
          },
        }
      : { ok: false, error: "jira.transition is invalid." };
  }
  if (value.type === "jira.filters") {
    return hasOnlyKeys(value, ["type"])
      ? { ok: true, value: { type: "jira.filters" } }
      : { ok: false, error: "Invalid saved filter request." };
  }
  if (value.type === "jira.search") {
    return hasOnlyKeys(value, ["type", "query"]) &&
      typeof value.query === "string" &&
      value.query.length <= jiraBoardLimits.filter &&
      !/[\r\n\0]/u.test(value.query)
      ? { ok: true, value: { type: "jira.search", query: value.query } }
      : { ok: false, error: "jira.search is invalid." };
  }
  if (value.type === "jira.preset") {
    return hasOnlyKeys(value, ["type", "preset"]) &&
      typeof value.preset === "string" &&
      Object.hasOwn(jiraQuickFilters, value.preset)
      ? {
          ok: true,
          value: {
            type: "jira.preset",
            preset: value.preset as JiraQuickFilter,
          },
        }
      : { ok: false, error: "Invalid Jira preset." };
  }
  if (value.type === "jira.local.create") {
    return hasOnlyKeys(value, ["type", "summary", "status"]) &&
      typeof value.summary === "string" &&
      value.summary.trim().length > 0 &&
      value.summary.length <= jiraBoardLimits.localSummary &&
      isJiraBoardStatus(value.status)
      ? {
          ok: true,
          value: {
            type: "jira.local.create",
            summary: value.summary,
            status: value.status,
          },
        }
      : { ok: false, error: "jira.local.create is invalid." };
  }
  if (value.type === "jira.local.move") {
    return hasOnlyKeys(value, ["type", "id", "status"]) &&
      isId(value.id) &&
      isJiraBoardStatus(value.status)
      ? {
          ok: true,
          value: {
            type: "jira.local.move",
            id: value.id,
            status: value.status,
          },
        }
      : { ok: false, error: "jira.local.move is invalid." };
  }
  if (value.type === "jira.local.delete") {
    return hasOnlyKeys(value, ["type", "id"]) && isId(value.id)
      ? { ok: true, value: { type: "jira.local.delete", id: value.id } }
      : { ok: false, error: "jira.local.delete is invalid." };
  }
  if (value.type === "navigation.select") {
    if (!hasOnlyKeys(value, ["type", "page"]) || !isShellPage(value.page)) {
      return { ok: false, error: "navigation.select has an invalid page." };
    }
    return { ok: true, value: { type: "navigation.select", page: value.page } };
  }
  if (value.type === "notes.refresh") {
    return hasOnlyKeys(value, ["type", "query"]) &&
      isString(value.query, noteLimits.search)
      ? { ok: true, value: { type: "notes.refresh", query: value.query } }
      : { ok: false, error: "notes.refresh is invalid." };
  }
  if (value.type === "notes.create" || value.type === "notes.update") {
    const isUpdate = value.type === "notes.update";
    const keys = isUpdate
      ? ["type", "id", "expected", "title", "content"]
      : ["type", "requestId", "title", "content"];
    if (
      !hasOnlyKeys(value, keys) ||
      (!isUpdate && !isRequestId(value.requestId)) ||
      (isUpdate &&
        (!isId(value.id) ||
          !isString(value.expected, 64) ||
          !value.expected)) ||
      !isString(value.title, noteLimits.title) ||
      !isString(value.content, noteLimits.content)
    )
      return { ok: false, error: `${value.type} is invalid.` };
    return isUpdate
      ? {
          ok: true,
          value: {
            type: "notes.update",
            id: value.id as string,
            expected: value.expected as string,
            title: value.title,
            content: value.content,
          },
        }
      : {
          ok: true,
          value: {
            type: "notes.create",
            requestId: value.requestId as string,
            title: value.title,
            content: value.content,
          },
        };
  }
  if (value.type === "notes.delete" || value.type === "sticky.delete") {
    return hasOnlyKeys(value, ["type", "id", "expected"]) &&
      isId(value.id) &&
      isString(value.expected, 64) &&
      value.expected
      ? {
          ok: true,
          value: { type: value.type, id: value.id, expected: value.expected },
        }
      : { ok: false, error: `${value.type} is invalid.` };
  }
  if (value.type === "sticky.create" || value.type === "sticky.update") {
    const isUpdate = value.type === "sticky.update";
    const keys = isUpdate
      ? ["type", "id", "expected", "content", "color", "sortOrder"]
      : ["type", "content", "color", "sortOrder"];
    if (
      !hasOnlyKeys(value, keys) ||
      (isUpdate &&
        (!isId(value.id) ||
          !isString(value.expected, 64) ||
          !value.expected)) ||
      !isString(value.content, noteLimits.stickyContent) ||
      !isStickyColor(value.color) ||
      !Number.isSafeInteger(value.sortOrder) ||
      (value.sortOrder as number) < 0 ||
      (value.sortOrder as number) > 10_000
    )
      return { ok: false, error: `${value.type} is invalid.` };
    return isUpdate
      ? {
          ok: true,
          value: {
            type: "sticky.update",
            id: value.id as string,
            expected: value.expected as string,
            content: value.content,
            color: value.color,
            sortOrder: value.sortOrder as number,
          },
        }
      : {
          ok: true,
          value: {
            type: "sticky.create",
            content: value.content,
            color: value.color,
            sortOrder: value.sortOrder as number,
          },
        };
  }
  if (
    value.type === "workspace.refresh" ||
    value.type === "projects.browse" ||
    value.type === "commands.browse" ||
    value.type === "ide.configure"
  )
    return hasOnlyKeys(value, ["type"])
      ? { ok: true, value: { type: value.type } }
      : { ok: false, error: `${value.type} is invalid.` };
  if (value.type === "projects.create" || value.type === "projects.update") {
    const update = value.type === "projects.update";
    if (
      !hasOnlyKeys(value, ["type", "id", "name", "localPath"]) ||
      (update && !isId(value.id)) ||
      !isString(value.name, workspaceLimits.name) ||
      !isString(value.localPath, workspaceLimits.path)
    )
      return { ok: false, error: `${value.type} is invalid.` };
    return {
      ok: true,
      value: {
        type: value.type,
        ...(update ? { id: value.id as string } : {}),
        name: value.name,
        localPath: value.localPath,
      } as WebviewRequest,
    };
  }
  if (
    [
      "projects.delete",
      "projects.terminal",
      "projects.open",
      "ide.remove",
      "commands.delete",
      "commands.execute",
      "environments.delete",
    ].includes(value.type)
  ) {
    if (!hasOnlyKeys(value, ["type", "id"]) || !isId(value.id))
      return { ok: false, error: `${value.type} is invalid.` };
    return {
      ok: true,
      value: { type: value.type, id: value.id } as WebviewRequest,
    };
  }
  if (value.type === "commands.create") {
    if (
      !hasOnlyKeys(value, ["type", "name", "command", "workingDirectory"]) ||
      !isString(value.name, workspaceLimits.name) ||
      !isString(value.command, workspaceLimits.command) ||
      /[\r\n\0]/u.test(value.command) ||
      !isOptionalString(value.workingDirectory, workspaceLimits.path)
    )
      return { ok: false, error: "commands.create is invalid." };
    return {
      ok: true,
      value: {
        type: "commands.create",
        name: value.name,
        command: value.command,
        ...(value.workingDirectory
          ? { workingDirectory: value.workingDirectory }
          : {}),
      },
    };
  }
  if (value.type === "environments.create") {
    if (
      !hasOnlyKeys(value, [
        "type",
        "projectId",
        "name",
        "description",
        "variableNames",
      ]) ||
      (value.projectId !== undefined && !isId(value.projectId)) ||
      !isString(value.name, workspaceLimits.name) ||
      !isString(value.description, workspaceLimits.description) ||
      !Array.isArray(value.variableNames) ||
      value.variableNames.length > 100 ||
      !value.variableNames.every((item) =>
        isString(item, workspaceLimits.variableName),
      )
    )
      return { ok: false, error: "environments.create is invalid." };
    return {
      ok: true,
      value: {
        type: "environments.create",
        ...(value.projectId ? { projectId: value.projectId } : {}),
        name: value.name,
        description: value.description,
        variableNames: value.variableNames,
      },
    };
  }
  if (value.type === "environment.search") {
    return hasOnlyKeys(value, ["type", "query"]) &&
      isString(value.query, 100) &&
      !/[\r\n\0]/u.test(value.query)
      ? { ok: true, value: { type: value.type, query: value.query } }
      : { ok: false, error: "Invalid environment search." };
  }
  if (value.type === "environment.configure") {
    return hasOnlyKeys(value, ["type", "name"]) &&
      (value.name === undefined ||
        (typeof value.name === "string" &&
          /^[A-Za-z_][A-Za-z0-9_]{0,99}$/u.test(value.name)))
      ? {
          ok: true,
          value: {
            type: value.type,
            ...(value.name === undefined ? {} : { name: value.name }),
          },
        }
      : { ok: false, error: "Invalid environment action." };
  }
  return { ok: false, error: "Unknown message type." };
}
