import { randomUUID } from "node:crypto";

import type {
  JiraConnection,
  JiraComment,
  JiraCommentPage,
  JiraBoardStatus,
  JiraIssue,
  JiraSprintProgress,
  JiraIssueActions,
  JiraState,
  JiraUser,
  JiraSavedFilter,
} from "../../domain/jira/models";
import type { JiraRepository } from "../../infrastructure/database/jiraRepository";
import { DatabaseWriteConflict } from "../../infrastructure/database/localDatabase";
import {
  createAtlassianCredential,
  deserializeCredential,
  serializeCredential,
  type AtlassianCredential,
} from "./atlassianAuth";

export interface JiraClient {
  searchBoard?(
    query: string | undefined,
    pages: number,
    includeSprints?: boolean,
  ): Promise<{
    issues: readonly JiraIssue[];
    hasMore: boolean;
  }>;
  getSavedFilters?(): Promise<readonly JiraSavedFilter[]>;
  getCurrentUser(): Promise<JiraUser>;
  getAssignedIssues(): Promise<readonly JiraIssue[]>;
  searchIssues(query: string): Promise<readonly JiraIssue[]>;
  getIssue(issueKey: string): Promise<JiraIssue>;
  getComments(issueKey: string, startAt: number): Promise<JiraCommentPage>;
  addComment(issueKey: string, body: string): Promise<JiraComment>;
  getIssueActions(issueKey: string): Promise<JiraIssueActions>;
  assignIssue(issueKey: string, assigneeId: string | null): Promise<void>;
  transitionIssue(issueKey: string, transitionId: string): Promise<void>;
}

export interface JiraClientFactory {
  create(baseUrl: string, credential: AtlassianCredential): JiraClient;
}

export interface SecretStore {
  get(key: string): PromiseLike<string | undefined>;
  store(key: string, value: string): PromiseLike<void>;
  delete(key: string): PromiseLike<void>;
}

export const jiraLimits = { name: 100, url: 2_000 } as const;
export class JiraBoardRequestSuperseded extends Error {}
export const jiraBoardLimits = { filter: 500, localSummary: 200 } as const;
const secretKey = (connectionId: string) =>
  `devworkspace.jira.${connectionId}.pat`;
const defaultFilterRejected =
  "Jira rejected the default active-sprint filter. Enter custom JQL supported by your Jira site.";

export class JiraService {
  private boardGeneration = 0;
  private boardPages = 1;
  private board: JiraState | undefined;
  private changingConnection = false;

  public boardState(): JiraState {
    const connection = this.repository.getConnection();
    const filter = this.repository.getFilter();
    const localCards = this.repository.listLocalCards();
    if (
      this.board &&
      this.board.filter === filter &&
      this.board.connection?.id === connection?.id &&
      this.board.connection?.updatedAt === connection?.updatedAt
    )
      return { ...this.board, localCards };
    return {
      connection,
      filter,
      localCards,
      issues: connection ? this.repository.listIssues(connection.id) : [],
      status: connection ? "error" : "disconnected",
    };
  }

  private async boardResults(
    client: JiraClient,
    filter: string,
    pages: number,
    includeSprints = false,
  ) {
    if (client.searchBoard)
      return client.searchBoard(filter || undefined, pages, includeSprints);
    return {
      issues: filter
        ? await client.searchIssues(filter)
        : await client.getAssignedIssues(),
      hasMore: false,
    };
  }
  public async getSavedFilters(): Promise<readonly JiraSavedFilter[]> {
    const generation = this.recentGeneration;
    const connection = this.repository.getConnection();
    if (!connection)
      throw new Error("Connect Jira before loading saved filters.");
    const stored = await this.secrets.get(secretKey(connection.id));
    if (!stored) throw new Error("Reconnect Jira to load saved filters.");
    const client = this.clients.create(
      connection.baseUrl,
      deserializeCredential(stored),
    );
    if (!client.getSavedFilters)
      throw new Error("Saved filters are unavailable.");
    const filters = await client.getSavedFilters();
    if (
      generation !== this.recentGeneration ||
      this.repository.getConnection()?.id !== connection.id ||
      (await this.secrets.get(secretKey(connection.id))) !== stored
    )
      throw new Error("Jira connection changed. Reload saved filters.");
    return filters;
  }
  private recentConnectionId: string | undefined;
  private recentIssues: readonly JiraIssue[] = [];
  private recentSprints: readonly JiraSprintProgress[] = [];
  private recentGeneration = 0;
  private recentRefresh = 0;
  private recentMessage: string | undefined;

  public async getRecentIssues(refresh = true): Promise<{
    issues: readonly JiraIssue[];
    sprints?: readonly JiraSprintProgress[];
    message?: string;
  }> {
    const generation = this.recentGeneration;
    const request = refresh ? ++this.recentRefresh : this.recentRefresh;
    const cached = () => ({
      issues: this.recentIssues,
      sprints: this.recentSprints,
      message: this.recentMessage,
    });
    const connection = this.repository.getConnection();
    if (connection?.id !== this.recentConnectionId) {
      this.recentConnectionId = connection?.id;
      this.recentIssues = [];
      this.recentSprints = [];
      this.recentMessage = undefined;
    }
    if (!connection) return { issues: [] };
    const stored = await this.secrets.get(secretKey(connection.id));
    if (!stored)
      return { issues: [], message: "Reconnect Jira to load recent work." };
    if (!refresh) return cached();
    try {
      const client = this.clients.create(
        connection.baseUrl,
        deserializeCredential(stored),
      );
      const { issues, hasMore } = await this.boardResults(
        client,
        "assignee = currentUser() ORDER BY updated DESC",
        1,
        true,
      );
      if (
        generation !== this.recentGeneration ||
        this.repository.getConnection()?.id !== connection.id ||
        (await this.secrets.get(secretKey(connection.id))) !== stored
      )
        return { issues: [] };
      if (request !== this.recentRefresh) return cached();
      this.recentIssues = [...issues]
        .sort(
          (a, b) =>
            (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0) ||
            a.key.localeCompare(b.key),
        )
        .slice(0, 5);
      const sprints = new Map<string, JiraSprintProgress>();
      for (const issue of issues) {
        const done = issue.statusCategory
          ? issue.statusCategory === "done"
          : /^(done|closed|resolved|complete|completed)$/iu.test(
              issue.status.trim(),
            );
        for (const sprint of new Map(
          (issue.activeSprints ?? []).map((item) => [item.id, item]),
        ).values()) {
          const previous = sprints.get(sprint.id);
          sprints.set(sprint.id, {
            ...sprint,
            startDate: sprint.startDate ?? previous?.startDate,
            endDate: sprint.endDate ?? previous?.endDate,
            total: (previous?.total ?? 0) + 1,
            done: (previous?.done ?? 0) + Number(done),
            ...(hasMore ? { partial: true as const } : {}),
          });
        }
      }
      this.recentSprints = [...sprints.values()];
      this.recentMessage = undefined;
      return { issues: this.recentIssues, sprints: this.recentSprints };
    } catch {
      if (generation !== this.recentGeneration) return { issues: [] };
      if (request !== this.recentRefresh) return cached();
      this.recentMessage =
        "Recent Jira work could not refresh. Showing last loaded issues.";
      return {
        issues: this.recentIssues,
        sprints: this.recentSprints,
        message: this.recentMessage,
      };
    }
  }
  private readonly posting = new Set<string>();
  private async issueClient(issueKey: string): Promise<JiraClient> {
    this.getIssueUrl(issueKey);
    const connection = this.repository.getConnection();
    if (!connection) throw new Error("Jira is not connected.");
    const stored = await this.secrets.get(secretKey(connection.id));
    if (!stored) throw new Error("Jira credentials are unavailable.");
    return this.clients.create(
      connection.baseUrl,
      deserializeCredential(stored),
    );
  }
  public async getComments(
    issueKey: string,
    startAt = 0,
  ): Promise<JiraCommentPage> {
    if (!Number.isInteger(startAt) || startAt < 0 || startAt > 1_000_000)
      throw new Error("Comment offset is invalid.");
    return (await this.issueClient(issueKey)).getComments(issueKey, startAt);
  }
  public async addComment(
    issueKey: string,
    body: string,
  ): Promise<JiraComment> {
    if (!body.trim() || body.length > 10_000 || body.includes("\0"))
      throw new Error("Comment is invalid.");
    if (this.posting.has(issueKey))
      throw new Error("A comment is already being posted.");
    this.posting.add(issueKey);
    try {
      return await (
        await this.issueClient(issueKey)
      ).addComment(issueKey, body);
    } finally {
      this.posting.delete(issueKey);
    }
  }
  public constructor(
    private readonly repository: JiraRepository,
    private readonly secrets: SecretStore,
    private readonly clients: JiraClientFactory,
  ) {}

  public async connect(
    displayName: string,
    baseUrl: string,
    token: string,
    email?: string,
  ): Promise<JiraState> {
    if (this.changingConnection)
      throw new Error("A Jira connection change is already running.");
    this.changingConnection = true;
    try {
      return await this.connectOnce(displayName, baseUrl, token, email);
    } finally {
      this.changingConnection = false;
    }
  }

  private async connectOnce(
    displayName: string,
    baseUrl: string,
    token: string,
    email?: string,
  ): Promise<JiraState> {
    this.boardGeneration++;
    this.recentGeneration++;
    this.recentIssues = [];
    this.recentSprints = [];
    this.recentMessage = undefined;
    const normalizedUrl = this.validateUrl(baseUrl);
    if (!displayName.trim() || displayName.length > jiraLimits.name)
      throw new Error("Connection name is invalid.");
    const credential = createAtlassianCredential(normalizedUrl, token, email);
    const client = this.clients.create(normalizedUrl, credential);
    const currentUser = await client.getCurrentUser();
    const existing = this.repository.getConnection();
    const sameSite = existing?.baseUrl === normalizedUrl;
    const switchingSite = !!existing && !sameSite;
    const filter = switchingSite ? "" : this.repository.getFilter();
    let issues =
      existing && sameSite
        ? this.repository.listIssues(existing.id)
        : ([] as readonly JiraIssue[]);
    let issueWarning: string | undefined;
    let hasMore = false;
    try {
      ({ issues, hasMore } = await this.boardResults(client, filter, 1));
    } catch (error) {
      const denied = hasStatus(error, 401, 403);
      issueWarning = denied
        ? "Connected to Jira, but this account cannot load assigned issues. Check Browse Projects and issue permissions."
        : !filter && hasStatus(error, 400)
          ? defaultFilterRejected
          : "Connected to Jira, but assigned issues could not be loaded. Check the network and Jira availability.";
    }
    const now = new Date().toISOString();
    const connection: JiraConnection = {
      id: sameSite && existing ? existing.id : randomUUID(),
      displayName: displayName.trim(),
      baseUrl: normalizedUrl,
      createdAt: sameSite && existing ? existing.createdAt : now,
      updatedAt: now,
    };
    const previousCredential = await this.secrets.get(secretKey(connection.id));
    await this.secrets.store(
      secretKey(connection.id),
      serializeCredential(credential),
    );
    try {
      await this.repository.saveConnection(connection, switchingSite);
    } catch (error) {
      if (previousCredential === undefined)
        await this.secrets.delete(secretKey(connection.id));
      else
        await this.secrets.store(secretKey(connection.id), previousCredential);
      throw error;
    }
    if (existing && existing.id !== connection.id)
      await this.secrets.delete(secretKey(existing.id));
    if (!issueWarning)
      await this.repository.replaceIssues(connection.id, issues);
    this.boardPages = 1;
    return (this.board = {
      connection,
      currentUser,
      issues,
      localCards: this.repository.listLocalCards(),
      status: "connected",
      ...(issueWarning ? { message: issueWarning } : {}),
      filter,
      hasMore,
    });
  }

  public async refresh(loadMore = false): Promise<JiraState> {
    if (this.changingConnection) throw new JiraBoardRequestSuperseded();
    const generation = ++this.boardGeneration;
    const connection = this.repository.getConnection();
    const localCards = this.repository.listLocalCards();
    const filter = this.repository.getFilter();
    if (!connection)
      return { issues: [], localCards, status: "disconnected", filter };
    const storedCredential = await this.secrets.get(secretKey(connection.id));
    if (generation !== this.boardGeneration)
      throw new JiraBoardRequestSuperseded();
    if (!storedCredential)
      return {
        connection,
        issues: this.repository.listIssues(connection.id),
        localCards,
        status: "expired",
        message: "The Jira credential is unavailable.",
        filter,
      };
    try {
      const client = this.clients.create(
        connection.baseUrl,
        deserializeCredential(storedCredential),
      );
      const pages = loadMore
        ? Math.min(this.boardPages + 1, 10)
        : this.boardPages;
      const [currentUser, { issues, hasMore }] = await Promise.all([
        client.getCurrentUser(),
        this.boardResults(client, filter, pages),
      ]);
      if (generation !== this.boardGeneration)
        throw new JiraBoardRequestSuperseded();
      await this.repository.replaceIssues(connection.id, issues);
      if (generation !== this.boardGeneration)
        throw new JiraBoardRequestSuperseded();
      this.boardPages = pages;
      return (this.board = {
        connection,
        currentUser,
        issues,
        localCards: this.repository.listLocalCards(),
        status: "connected",
        filter,
        hasMore,
        resultLimitReached: hasMore && pages === 10,
      });
    } catch (error) {
      if (generation !== this.boardGeneration)
        throw new JiraBoardRequestSuperseded();
      if (error instanceof DatabaseWriteConflict) throw error;
      const authenticationFailed =
        typeof error === "object" &&
        error !== null &&
        "status" in error &&
        (error.status === 401 || error.status === 403);
      return {
        connection,
        issues: this.repository.listIssues(connection.id),
        localCards,
        status: authenticationFailed ? "expired" : "error",
        message: authenticationFailed
          ? "The Jira credential was rejected or has expired."
          : !filter && hasStatus(error, 400)
            ? defaultFilterRejected
            : "Jira could not be reached. Showing locally cached issues.",
        filter,
      };
    }
  }

  public async getIssue(issueKey: string): Promise<JiraIssue> {
    if (!/^[A-Z][A-Z0-9_]{0,19}-[1-9][0-9]{0,9}$/u.test(issueKey))
      throw new Error("Issue key is invalid.");
    const connection = this.repository.getConnection();
    if (!connection) throw new Error("Jira is not connected.");
    const storedCredential = await this.secrets.get(secretKey(connection.id));
    if (!storedCredential) throw new Error("Jira credentials are unavailable.");
    return this.clients
      .create(connection.baseUrl, deserializeCredential(storedCredential))
      .getIssue(issueKey);
  }

  public async getIssueActions(issueKey: string): Promise<JiraIssueActions> {
    return (await this.issueClient(issueKey)).getIssueActions(issueKey);
  }

  public async assignIssue(
    issueKey: string,
    assigneeId: string | null,
  ): Promise<JiraIssue> {
    if (
      assigneeId !== null &&
      (!assigneeId || assigneeId.length > 255 || /[\0\r\n]/u.test(assigneeId))
    )
      throw new Error("Jira assignee is invalid.");
    const client = await this.issueClient(issueKey);
    await client.assignIssue(issueKey, assigneeId);
    return client.getIssue(issueKey);
  }

  public async transitionIssue(
    issueKey: string,
    transitionId: string,
  ): Promise<JiraIssue> {
    if (!/^[1-9][0-9]{0,19}$/u.test(transitionId))
      throw new Error("Jira transition is invalid.");
    const client = await this.issueClient(issueKey);
    await client.transitionIssue(issueKey, transitionId);
    return client.getIssue(issueKey);
  }

  public getIssueUrl(issueKey: string): string {
    if (!/^[A-Z][A-Z0-9_]{0,19}-[1-9][0-9]{0,9}$/u.test(issueKey))
      throw new Error("Issue key is invalid.");
    const connection = this.repository.getConnection();
    if (!connection) throw new Error("Jira is not connected.");
    return `${connection.baseUrl}/browse/${issueKey}`;
  }

  public async search(query: string): Promise<JiraState> {
    if (this.changingConnection)
      throw new Error("Wait for the Jira connection change to finish.");
    const normalized = query.trim();
    if (query.length > jiraBoardLimits.filter || /[\r\n\0]/u.test(query))
      throw new Error("Jira filter is invalid.");
    const generation = ++this.boardGeneration;
    const connection = this.repository.getConnection();
    if (!connection) throw new Error("Jira is not connected.");
    const storedCredential = await this.secrets.get(secretKey(connection.id));
    if (!storedCredential) throw new Error("Jira credentials are unavailable.");
    const client = this.clients.create(
      connection.baseUrl,
      deserializeCredential(storedCredential),
    );
    try {
      const [currentUser, { issues, hasMore }] = await Promise.all([
        client.getCurrentUser(),
        this.boardResults(client, normalized, 1),
      ]);
      if (generation !== this.boardGeneration)
        throw new JiraBoardRequestSuperseded();
      await this.repository.replaceIssues(connection.id, issues, normalized);
      if (generation !== this.boardGeneration)
        throw new JiraBoardRequestSuperseded();
      this.boardPages = 1;
      return (this.board = {
        connection,
        currentUser,
        issues,
        localCards: this.repository.listLocalCards(),
        status: "connected",
        filter: normalized,
        hasMore,
      });
    } catch (error) {
      if (generation !== this.boardGeneration)
        throw new JiraBoardRequestSuperseded();
      if (!normalized && hasStatus(error, 400))
        return { ...this.boardState(), message: defaultFilterRejected };
      throw error;
    }
  }

  public async createLocalCard(
    summary: string,
    status: JiraBoardStatus,
  ): Promise<void> {
    const normalized = this.validateLocalSummary(summary);
    const now = new Date().toISOString();
    await this.repository.saveLocalCard({
      id: randomUUID(),
      summary: normalized,
      status,
      createdAt: now,
      updatedAt: now,
    });
  }

  public async moveLocalCard(
    id: string,
    status: JiraBoardStatus,
  ): Promise<void> {
    const card = this.repository
      .listLocalCards()
      .find((item) => item.id === id);
    if (!card) throw new Error("Local card was not found.");
    await this.repository.saveLocalCard({
      ...card,
      status,
      updatedAt: new Date().toISOString(),
    });
  }

  public async deleteLocalCard(id: string): Promise<void> {
    await this.repository.deleteLocalCard(id);
  }

  public async disconnect(): Promise<void> {
    if (this.changingConnection)
      throw new Error("A Jira connection change is already running.");
    this.changingConnection = true;
    try {
      this.boardGeneration++;
      this.board = undefined;
      this.boardPages = 1;
      this.recentGeneration++;
      this.recentIssues = [];
      this.recentSprints = [];
      this.recentMessage = undefined;
      const connection = this.repository.getConnection();
      if (!connection) return;
      await this.secrets.delete(secretKey(connection.id));
      await this.repository.deleteConnection(connection.id);
    } finally {
      this.changingConnection = false;
    }
  }

  private validateUrl(value: string): string {
    if (!value || value.length > jiraLimits.url)
      throw new Error("Jira URL is invalid.");
    const url = new URL(value);
    const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
    if (
      url.username ||
      url.password ||
      (url.protocol !== "https:" && !(local && url.protocol === "http:"))
    )
      throw new Error("Jira URL must use HTTPS.");
    url.hash = "";
    url.search = "";
    return url.toString().replace(/\/$/u, "");
  }

  private validateLocalSummary(value: string): string {
    const normalized = value.trim();
    if (!normalized || normalized.length > jiraBoardLimits.localSummary)
      throw new Error("Local card summary is invalid.");
    return normalized;
  }
}

function hasStatus(error: unknown, ...statuses: readonly number[]): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "status" in error &&
    typeof error.status === "number" &&
    statuses.includes(error.status)
  );
}
