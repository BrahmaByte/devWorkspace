import { record, GitHubError } from "./githubCommon";
export { GitHubError } from "./githubCommon";
import {
  buildInboxQueries,
  inboxQuery,
  normalizePullRequestFilters,
  parseInbox,
} from "./githubPullRequests";
import { createHash } from "node:crypto";
import {
  githubOwner,
  githubPullRequestId,
  githubRepositoryId,
  type GitHubPullRequest,
  type GitHubPullRequestDiffFile,
  type GitHubPullRequestFilters,
  type GitHubPullRequestReviewDecision,
  type GitHubPullRequestsState,
  type GitHubRepository,
  type GitHubState,
} from "../../domain/github";
import type { VscodeHttpTransport } from "../../infrastructure/http/vscodeHttpTransport";
import { networkDiagnosticHint } from "../../infrastructure/http/networkDiagnostics";
import { proxyTunnelErrorMessage } from "./integrationError";

export const githubSecretKey = "integrations.github.pat";
interface Secrets {
  get(key: string): PromiseLike<string | undefined>;
  store(key: string, value: string): PromiseLike<void>;
  delete(key: string): PromiseLike<void>;
}
function githubResponseError(response: Response): GitHubError {
  const status = response.status;
  const fromGitHub =
    response.headers.has("x-github-request-id") ||
    response.headers.has("x-github-media-type");
  if (status === 407)
    return new GitHubError(
      "The corporate proxy rejected authentication for the GitHub API. Check the system or VS Code proxy sign-in and retry.",
    );
  if (!fromGitHub) {
    if (status === 401 || status === 403)
      return new GitHubError(
        `A network proxy or security gateway blocked the GitHub API request (HTTP ${status}). GitHub did not identify this as a PAT rejection. Check access to api.github.com with your IT team.`,
      );
    if (status === 429)
      return new GitHubError(
        "A network proxy or security gateway rate-limited the GitHub API request. Wait or check the corporate route to api.github.com.",
      );
    if ([502, 503, 504].includes(status))
      return new GitHubError(
        `The network proxy or security gateway could not reach the GitHub API (HTTP ${status}). Check VPN, DNS and api.github.com access with your IT team.`,
      );
  }
  if (status === 401)
    return new GitHubError(
      "GitHub rejected the PAT. Update it in Settings.",
      401,
    );
  if (status === 403) {
    if (response.headers.get("x-ratelimit-remaining") === "0")
      return new GitHubError(
        "GitHub API rate limit reached. Wait until the limit resets, then retry.",
        429,
      );
    if (/\brequired\b/iu.test(response.headers.get("x-github-sso") ?? ""))
      return new GitHubError(
        "GitHub requires organization SSO authorization for this PAT. Authorize the PAT for the organization, then retry.",
        403,
      );
    return new GitHubError(
      "GitHub denied access. Check PAT permissions, organization policy and SSO authorization.",
      403,
    );
  }
  if (status === 429)
    return new GitHubError(
      "GitHub API rate limit reached. Wait until the limit resets, then retry.",
      429,
    );
  return new GitHubError(
    `GitHub request failed (HTTP ${status}). Check repository access and retry when ready.`,
    status,
  );
}
export class GitHubService {
  private generation = 0;
  private login = "";
  private organizations: string[] = [];
  private owner = "";
  private repositories: GitHubRepository[] = [];
  private nextPage = 0;
  private pullRequests = new Map<
    string,
    {
      pr: GitHubPullRequest;
      url: string;
      owner: string;
      repo: string;
      number: number;
    }
  >();
  private prLoadedAt = 0;
  private prGeneration = 0;
  private prDiffCache = new Map<
    string,
    {
      readonly files: readonly GitHubPullRequestDiffFile[];
      readonly cachedAt: number;
    }
  >();
  private prFilters: Required<GitHubPullRequestFilters> = {
    author: "",
    org: "",
    maxAgeDays: 30,
  };
  private nextDiscoveryPage = 0;
  private notice = "";
  private loadedAt = 0;
  private credentialHash = "";
  public constructor(
    private readonly secrets: Secrets,
    private readonly http: Pick<VscodeHttpTransport, "fetch">,
  ) {}
  private clear(): void {
    this.generation++;
    this.login = this.owner = this.notice = "";
    this.organizations = [];
    this.repositories = [];
    this.nextPage = this.nextDiscoveryPage = this.loadedAt = 0;
    this.pullRequests.clear();
    this.prDiffCache.clear();
    this.prLoadedAt = 0;
    this.prGeneration++;
    this.credentialHash = "";
  }
  public async state(message = this.notice): Promise<GitHubState> {
    const token = await this.secrets.get(githubSecretKey);
    if (
      this.credentialHash &&
      (!token || this.credentialHash !== this.hash(token))
    ) {
      this.clear();
      message = "GitHub connection changed. Refresh repositories.";
    }
    return {
      connected: !!token,
      login: this.login,
      organizations: this.organizations,
      owner: this.owner,
      repositories: this.repositories,
      hasMore: this.nextPage > 0,
      hasMoreOrganizations: this.nextDiscoveryPage > 0,
      message,
    };
  }
  private async json(path: string, token: string): Promise<unknown> {
    let response: Response;
    try {
      response = await this.http.fetch("https://api.github.com" + path, {
        headers: {
          Authorization: "Bearer " + token,
          Accept: "application/vnd.github+json",
          "X-GitHub-Api-Version": "2022-11-28",
          "User-Agent": "DevHarbor",
        },
      });
    } catch (error) {
      const proxy = proxyTunnelErrorMessage(error);
      throw new GitHubError(
        proxy
          ? `GitHub: ${proxy}`
          : "GitHub API could not be reached through the same system or VS Code proxy route used by Jira and Confluence. " +
              networkDiagnosticHint(error),
      );
    }
    if (!response.ok) {
      await response.body?.cancel();
      throw githubResponseError(response);
    }
    // Bound response content before JSON parsing; raw bodies/errors never cross the Webview.
    const reader = response.body?.getReader();
    if (!reader) throw new GitHubError("GitHub returned an empty response.");
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      while (true) {
        const chunk = await reader.read();
        if (chunk.done) break;
        size += chunk.value.length;
        if (size > 2_000_000)
          throw new GitHubError(
            "GitHub response is too large. Narrow repository access and retry.",
          );
        chunks.push(chunk.value);
      }
      return JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
    } catch (error) {
      if (error instanceof GitHubError) throw error;
      throw new GitHubError("GitHub returned an invalid response.");
    } finally {
      await reader.cancel();
    }
  }
  private async token(): Promise<string> {
    const token = await this.secrets.get(githubSecretKey);
    if (!token) throw new GitHubError("Connect GitHub in Settings first.");
    return token;
  }
  private check(generation: number): void {
    if (generation !== this.generation)
      throw new GitHubError(
        "GitHub connection changed. Refresh before retrying.",
      );
  }
  private hash(token: string): string {
    return createHash("sha256").update(token).digest("hex");
  }
  private async checkConnection(
    generation: number,
    token: string,
  ): Promise<void> {
    this.check(generation);
    if ((await this.secrets.get(githubSecretKey)) !== token) {
      this.clear();
      throw new GitHubError(
        "GitHub connection changed. Refresh before retrying.",
      );
    }
    this.check(generation);
  }
  public async connect(token: string): Promise<void> {
    if (!token || token.length > 1024 || /\s/u.test(token))
      throw new GitHubError("Enter a valid GitHub PAT without whitespace.");
    const generation = ++this.generation;
    const profile = record(await this.json("/user", token));
    if (!githubOwner(profile.login))
      throw new GitHubError("GitHub returned an invalid account.");
    this.check(generation);
    await this.secrets.store(githubSecretKey, token);
    this.clear();
  }
  public async disconnect(): Promise<void> {
    this.prFilters = { author: "", org: "", maxAgeDays: 30 };
    this.clear();
    await this.secrets.delete(githubSecretKey);
  }
  public async refresh(): Promise<GitHubState> {
    this.clear();
    const generation = this.generation,
      token = await this.token();
    const profile = record(await this.json("/user", token));
    if (!githubOwner(profile.login))
      throw new GitHubError("GitHub returned an invalid account.");
    const orgs = new Set<string>();
    let notice = "";
    try {
      for (let page = 1; page <= 10; page++) {
        const list = await this.json(
          "/user/orgs?per_page=100&page=" + page,
          token,
        );
        if (!Array.isArray(list) || list.length > 100)
          throw new GitHubError("GitHub returned invalid organizations.");
        list.forEach((raw: unknown) => {
          const item = record(raw);
          if (githubOwner(item?.login)) orgs.add(item.login);
        });
        if (list.length < 100) break;
        if (page === 10) notice = "Showing up to 1,000 organizations.";
      }
    } catch (error) {
      // Fine-grained tokens may not expose membership. Discover their visible owners instead.
      if (!(error instanceof GitHubError) || error.status !== 403) throw error;
      notice =
        "Organization membership is limited by this token; showing organizations found in accessible repositories.";
    }
    if (!orgs.size || notice.startsWith("Organization membership is limited")) {
      this.nextDiscoveryPage = await this.discoverOrganizations(1, token, orgs);
      if (this.nextDiscoveryPage)
        notice += " More organizations may be available.";
    }
    await this.checkConnection(generation, token);
    this.credentialHash = this.hash(token);
    this.login = profile.login;
    this.organizations = [...orgs].sort();
    this.notice = notice;
    return this.state();
  }
  private async discoverOrganizations(
    startPage: number,
    token: string,
    orgs: Set<string>,
  ): Promise<number> {
    for (let page = startPage; page < startPage + 5; page++) {
      const list = await this.json(
        "/user/repos?per_page=100&page=" + page,
        token,
      );
      if (!Array.isArray(list) || list.length > 100)
        throw new GitHubError("GitHub returned invalid repositories.");
      list.forEach((raw: unknown) => {
        const owner = record(record(raw).owner);
        if (owner.type === "Organization" && githubOwner(owner.login))
          orgs.add(owner.login);
      });
      if (list.length < 100 || page === 50) return 0;
      if (page === startPage + 4) return page + 1;
    }
    return 0;
  }
  public async discoverMore(): Promise<GitHubState> {
    await this.state();
    if (!this.nextDiscoveryPage)
      throw new GitHubError("Refresh GitHub organizations first.");
    const generation = this.generation;
    const token = await this.token();
    const orgs = new Set(this.organizations);
    const next = await this.discoverOrganizations(
      this.nextDiscoveryPage,
      token,
      orgs,
    );
    await this.checkConnection(generation, token);
    this.organizations = [...orgs].sort();
    this.nextDiscoveryPage = next;
    this.notice = next ? "More organizations may be available." : "";
    return this.state();
  }
  public async browse(owner: string, more = false): Promise<GitHubState> {
    await this.state();
    if (
      !githubOwner(owner) ||
      ![this.login, ...this.organizations].includes(owner)
    )
      throw new GitHubError("Select an organization loaded from GitHub first.");
    const generation = this.generation,
      token = await this.token();
    if (more && (owner !== this.owner || !this.nextPage))
      throw new GitHubError("Refresh this repository list first.");
    const page = more ? this.nextPage : 1;
    const path =
      owner === this.login
        ? "/user/repos?affiliation=owner,collaborator&"
        : "/orgs/" + encodeURIComponent(owner) + "/repos?type=all&";
    const list = await this.json(
      path + "per_page=100&sort=updated&page=" + page,
      token,
    );
    if (!Array.isArray(list) || list.length > 100)
      throw new GitHubError("GitHub returned invalid repositories.");
    const repositories: GitHubRepository[] = [];
    for (const raw of list as unknown[]) {
      const item = record(raw),
        ownerRecord = record(item.owner);
      if (
        !githubRepositoryId(String(item?.id)) ||
        !githubOwner(ownerRecord.login) ||
        typeof item?.name !== "string" ||
        !/^[a-z0-9_.-]{1,100}$/iu.test(item.name) ||
        [".", "..", ".git"].includes(item.name.toLowerCase()) ||
        typeof item.private !== "boolean"
      )
        throw new GitHubError("GitHub returned invalid repository metadata.");
      if (
        owner !== this.login &&
        ownerRecord.login.toLowerCase() !== owner.toLowerCase()
      )
        throw new GitHubError(
          "GitHub returned a repository outside the selected organization.",
        );
      repositories.push({
        id: String(item.id),
        owner: ownerRecord.login,
        name: item.name,
        description:
          typeof item.description === "string"
            ? item.description.slice(0, 500)
            : "",
        private: item.private,
        archived: item.archived === true,
      });
    }
    await this.checkConnection(generation, token);
    this.owner = owner;
    this.repositories = [
      ...new Map(
        [...(more ? this.repositories : []), ...repositories].map((repo) => [
          repo.id,
          repo,
        ]),
      ).values(),
    ];
    this.nextPage = list.length === 100 && page < 50 ? page + 1 : 0;
    this.loadedAt = Date.now();
    return this.state(
      page === 50 && list.length === 100
        ? "Repository limit reached (5,000). Narrow token access."
        : this.notice,
    );
  }
  public async repository(id: string): Promise<GitHubRepository> {
    await this.state();
    await this.token();
    const repo = this.repositories.find((repo) => repo.id === id);
    if (!repo || Date.now() - this.loadedAt > 10 * 60_000)
      throw new GitHubError(
        "Repository selection expired. Refresh the list before cloning.",
      );
    return repo;
  }
  private async requestJson(
    url: string,
    token: string,
    init?: RequestInit,
  ): Promise<unknown> {
    let response: Response;
    try {
      response = await this.http.fetch(url, {
        ...init,
        headers: {
          Accept: "application/vnd.github+json",
          Authorization: "Bearer " + token,
          "User-Agent": "WorkDeck",
          "X-GitHub-Api-Version": "2022-11-28",
          ...(init?.headers ?? {}),
        },
      });
    } catch (error) {
      const tunnel = proxyTunnelErrorMessage(error);
      if (tunnel) throw new GitHubError(tunnel);
      throw new GitHubError(
        `Unable to reach GitHub. ${networkDiagnosticHint(error)}`,
      );
    }
    if (!response.ok) throw githubResponseError(response);
    return response.json();
  }
  public pullRequestsFilters(): Required<GitHubPullRequestFilters> {
    return this.prFilters;
  }
  public async pullRequestsState(
    filters?: GitHubPullRequestFilters,
  ): Promise<GitHubPullRequestsState> {
    if (filters !== undefined) {
      this.prFilters = normalizePullRequestFilters(filters);
    }
    const token = await this.secrets.get(githubSecretKey);
    if (!token) {
      this.pullRequests.clear();
      this.prDiffCache.clear();
      this.prLoadedAt = 0;
      this.prFilters = { author: "", org: "", maxAgeDays: 30 };
      return {
        connected: false,
        reviewRequested: [],
        authored: [],
        filters: this.prFilters,
        message: "Connect GitHub in Settings to view pull requests.",
      };
    }
    const activeFilters = this.prFilters;
    const prGeneration = ++this.prGeneration;
    const payload = record(
      await this.requestJson("https://api.github.com/graphql", token, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          query: inboxQuery,
          variables: buildInboxQueries(activeFilters),
        }),
      }),
    );
    if (
      prGeneration !== this.prGeneration ||
      (await this.secrets.get(githubSecretKey)) !== token
    )
      throw new GitHubError("GitHub state changed while loading.");
    if (Array.isArray(payload.errors) && payload.errors.length > 0)
      throw new GitHubError(
        "GitHub could not load pull requests. Check PAT permissions and organization SSO authorization.",
      );
    const { nextMap, ...inbox } = parseInbox(
      record(payload.data),
      Date.now(),
      activeFilters.maxAgeDays,
    );
    this.pullRequests = nextMap;
    this.prLoadedAt = Date.now();
    return {
      connected: true,
      ...inbox,
      filters: activeFilters,
      message: "",
    };
  }
  private async resolvePullRequest(id: string) {
    if (!githubPullRequestId(id))
      throw new GitHubError("Invalid pull request selection.");
    const token = await this.token();
    const entry = this.pullRequests.get(id);
    if (!entry || Date.now() - this.prLoadedAt > 20 * 60_000)
      throw new GitHubError(
        "Pull request selection expired. Refresh the list and retry.",
      );
    return { token, entry };
  }
  public async pullRequestUrl(id: string): Promise<string> {
    const { entry } = await this.resolvePullRequest(id);
    return entry.url;
  }
  private pullUrl(entry: { owner: string; repo: string; number: number }) {
    return `https://api.github.com/repos/${encodeURIComponent(entry.owner)}/${encodeURIComponent(entry.repo)}/pulls/${entry.number}`;
  }
  private async checkHead(
    entry: {
      owner: string;
      repo: string;
      number: number;
      pr: GitHubPullRequest;
    },
    token: string,
    sha: string,
  ) {
    const current = record(await this.requestJson(this.pullUrl(entry), token));
    if (
      entry.pr.headSha !== sha ||
      record(current.head).sha !== sha ||
      current.state !== "open" ||
      (await this.secrets.get(githubSecretKey)) !== token ||
      this.pullRequests.get(entry.pr.id)?.pr.headSha !== sha
    )
      throw new GitHubError(
        "Pull request changed. Refresh and review the latest diff before continuing.",
      );
  }
  public async pullRequestFiles(id: string): Promise<{
    pr: GitHubPullRequest;
    files: readonly GitHubPullRequestDiffFile[];
  }> {
    const { token, entry } = await this.resolvePullRequest(id);
    const cacheKey = `${entry.pr.id}@${entry.pr.headSha}`;
    const cached = this.prDiffCache.get(cacheKey);
    if (cached && Date.now() - cached.cachedAt < 5 * 60_000) {
      await this.checkHead(entry, token, entry.pr.headSha);
      return { pr: entry.pr, files: cached.files };
    }
    const prGeneration = this.prGeneration;
    // Bound the webview payload to 300 patches (3 pages of 100 fetched in parallel with head verification).
    const pageCount = Math.min(
      3,
      Math.max(1, Math.ceil(entry.pr.changedFiles / 100)),
    );
    const [pages] = await Promise.all([
      Promise.all(
        Array.from({ length: pageCount }, (_, index) =>
          this.requestJson(
            this.pullUrl(entry) + `/files?per_page=100&page=${index + 1}`,
            token,
          ),
        ),
      ),
      this.checkHead(entry, token, entry.pr.headSha),
    ]);
    if (
      prGeneration !== this.prGeneration ||
      (await this.secrets.get(githubSecretKey)) !== token
    )
      throw new GitHubError("GitHub state changed while loading.");
    const files: GitHubPullRequestDiffFile[] = [];
    for (const list of pages) {
      if (!Array.isArray(list))
        throw new GitHubError("GitHub returned invalid pull request files.");
      for (const raw of list.slice(0, 100)) {
        const item = record(raw);
        const rawPatch = typeof item.patch === "string" ? item.patch : "";
        const truncated = rawPatch.length > 12_000;
        files.push({
          filename:
            typeof item.filename === "string"
              ? item.filename.slice(0, 300)
              : "unknown",
          status:
            typeof item.status === "string"
              ? item.status.slice(0, 20)
              : "modified",
          additions: Number(item.additions) || 0,
          deletions: Number(item.deletions) || 0,
          patch: truncated ? rawPatch.slice(0, 12_000) : rawPatch,
          truncated: truncated || !rawPatch,
        });
      }
      if (list.length < 100) break;
    }
    if (this.prDiffCache.size >= 5) {
      const oldest = this.prDiffCache.keys().next().value;
      if (oldest !== undefined) this.prDiffCache.delete(oldest);
    }
    this.prDiffCache.set(cacheKey, { files, cachedAt: Date.now() });
    return { pr: entry.pr, files };
  }
  public async reviewPullRequest(
    id: string,
    decision: GitHubPullRequestReviewDecision,
    body: string,
    headSha: string,
  ): Promise<void> {
    const { token, entry } = await this.resolvePullRequest(id);
    const trimmed = body.trim().slice(0, 4000);
    if (decision === "request_changes" && !trimmed)
      throw new GitHubError("A comment is required when requesting changes.");
    await this.checkHead(entry, token, headSha);
    await this.requestJson(this.pullUrl(entry) + "/reviews", token, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        commit_id: headSha,
        event: decision === "approve" ? "APPROVE" : "REQUEST_CHANGES",
        body: trimmed,
      }),
    });
  }
}
