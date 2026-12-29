import {
  githubOwner,
  githubPullRequestId,
  validPullRequestAge,
  type GitHubPullRequest,
  type GitHubPullRequestAgeFilter,
  type GitHubPullRequestCheck,
  type GitHubPullRequestFilters,
} from "../../domain/github";
import { record, GitHubError } from "./githubCommon";
export const inboxQuery = `
  query($reviewQuery: String!, $authoredQuery: String!) {
    review: search(query: $reviewQuery, type: ISSUE, first: 10) {
      pageInfo { hasNextPage }
      nodes {
        ...InboxPullRequest
        ... on PullRequest {
          reviewRequests(first: 5) { nodes { requestedReviewer { ... on Team { slug } } } }
        }
      }
    }
    authored: search(query: $authoredQuery, type: ISSUE, first: 10) {
      pageInfo { hasNextPage }
      nodes { ...InboxPullRequest }
    }
  }
  fragment InboxPullRequest on PullRequest {
    headRefOid changedFiles number title url isDraft updatedAt reviewDecision mergeable
    author { login ... on User { name } }
    repository { nameWithOwner }
    commits(last: 1) {
      nodes {
        commit {
          statusCheckRollup {
            state
            contexts(first: 20) {
              nodes {
                __typename
                ... on CheckRun { name status conclusion }
                ... on StatusContext { context state }
              }
            }
          }
        }
      }
    }
  }
`;
export const prMaxAgeMs = 30 * 24 * 60 * 60_000;

export function normalizePullRequestFilters(
  filters?: GitHubPullRequestFilters,
): Required<GitHubPullRequestFilters> {
  const author =
    typeof filters?.author === "string" && githubOwner(filters.author.trim())
      ? filters.author.trim()
      : "";
  const org =
    typeof filters?.org === "string" && githubOwner(filters.org.trim())
      ? filters.org.trim()
      : "";
  const maxAgeDays: GitHubPullRequestAgeFilter = validPullRequestAge(
    filters?.maxAgeDays,
  )
    ? filters.maxAgeDays
    : 30;
  return { author, org, maxAgeDays };
}

export function buildInboxQueries(filters?: GitHubPullRequestFilters): {
  readonly reviewQuery: string;
  readonly authoredQuery: string;
} {
  const clean = normalizePullRequestFilters(filters);
  const reviewParts = ["is:pr", "is:open", "review-requested:@me"];
  const authoredParts = ["is:pr", "is:open", "author:@me"];
  if (clean.org) {
    reviewParts.push(`org:${clean.org}`);
    authoredParts.push(`org:${clean.org}`);
  }
  if (clean.author) {
    reviewParts.push(`author:${clean.author}`);
  }
  reviewParts.push("sort:updated-desc");
  authoredParts.push("sort:updated-desc");
  return {
    reviewQuery: reviewParts.join(" "),
    authoredQuery: authoredParts.join(" "),
  };
}

export function parseInbox(
  data: Record<string, unknown>,
  now = Date.now(),
  maxAgeDays: GitHubPullRequestAgeFilter = 30,
) {
  const cutoffMs =
    maxAgeDays === 0 ? -Infinity : now - maxAgeDays * 24 * 60 * 60_000;
  const nextMap = new Map<
    string,
    {
      pr: GitHubPullRequest;
      url: string;
      owner: string;
      repo: string;
      number: number;
    }
  >();
  const mapCheckStatus = (
    raw: unknown,
  ): "passing" | "failing" | "pending" | "none" => {
    const value = typeof raw === "string" ? raw.toUpperCase() : "";
    if (value === "SUCCESS") return "passing";
    if (value === "FAILURE" || value === "ERROR") return "failing";
    if (value === "PENDING" || value === "EXPECTED") return "pending";
    return "none";
  };
  const parseNodes = (
    section: unknown,
  ): { items: GitHubPullRequest[]; trimmedByAge: boolean } => {
    const nodes = record(section).nodes;
    if (!Array.isArray(nodes))
      throw new GitHubError("GitHub returned incomplete inbox data.");
    const items: GitHubPullRequest[] = [];
    let trimmedByAge = false;
    for (const raw of nodes.slice(0, 10)) {
      if (!raw || typeof raw !== "object") continue;
      const node = record(raw);
      const repoName = record(node.repository).nameWithOwner;
      const num = Number(node.number);
      if (
        typeof node.headRefOid !== "string" ||
        !/^[a-f0-9]{40}$/u.test(node.headRefOid) ||
        typeof node.changedFiles !== "number" ||
        !Number.isSafeInteger(node.changedFiles) ||
        node.changedFiles < 0
      )
        throw new GitHubError(
          "GitHub returned incomplete pull request details.",
        );
      const rawUrl = typeof node.url === "string" ? node.url : "";
      let safeUrl = "";
      try {
        const parsed = new URL(rawUrl);
        if (
          parsed.origin === "https://github.com" &&
          !parsed.username &&
          !parsed.password
        )
          safeUrl = parsed.href;
      } catch {
        safeUrl = "";
      }
      if (
        typeof repoName !== "string" ||
        !Number.isSafeInteger(num) ||
        num <= 0 ||
        !safeUrl
      )
        continue;
      const [owner, repo] = repoName.split("/");
      const id = `${repoName}#${num}`;
      if (!owner || !repo || !githubPullRequestId(id)) continue;
      const reqNodes = record(node.reviewRequests).nodes;
      const team = Array.isArray(reqNodes)
        ? (reqNodes
            .map((entry) => record(record(entry).requestedReviewer).slug)
            .find(
              (slug): slug is string => typeof slug === "string" && !!slug,
            ) ?? "")
        : "";
      const commitNodes = record(node.commits).nodes;
      const rollup = Array.isArray(commitNodes)
        ? record(record(record(commitNodes[0]).commit).statusCheckRollup)
        : {};
      const contextNodes = record(rollup.contexts).nodes;
      const checks: GitHubPullRequestCheck[] = [];
      if (Array.isArray(contextNodes)) {
        for (const ctxRaw of contextNodes.slice(0, 20)) {
          const ctx = record(ctxRaw);
          const kind = ctx.__typename;
          if (kind === "CheckRun" && typeof ctx.name === "string") {
            const conclusion =
              typeof ctx.conclusion === "string"
                ? ctx.conclusion.toUpperCase()
                : "";
            const runStatus =
              typeof ctx.status === "string" ? ctx.status.toUpperCase() : "";
            const status: GitHubPullRequestCheck["status"] =
              runStatus !== "COMPLETED"
                ? "pending"
                : conclusion === "SUCCESS"
                  ? "passing"
                  : ["SKIPPED", "NEUTRAL"].includes(conclusion)
                    ? "skipped"
                    : "failing";
            checks.push({ name: ctx.name.slice(0, 120), status });
          } else if (
            kind === "StatusContext" &&
            typeof ctx.context === "string"
          ) {
            const mapped = mapCheckStatus(ctx.state);
            checks.push({
              name: ctx.context.slice(0, 120),
              status: mapped === "none" ? "skipped" : mapped,
            });
          }
        }
      }
      const authorRecord = record(node.author);
      const authorLogin =
        typeof authorRecord.login === "string"
          ? authorRecord.login.slice(0, 40)
          : "unknown";
      const authorName =
        typeof authorRecord.name === "string"
          ? authorRecord.name.trim().slice(0, 80)
          : "";
      const updatedAt =
        typeof node.updatedAt === "string" ? node.updatedAt.slice(0, 40) : "";
      const updatedMs = Date.parse(updatedAt);
      if (!Number.isFinite(updatedMs) || updatedMs < cutoffMs) {
        if (Number.isFinite(updatedMs) && updatedMs < cutoffMs)
          trimmedByAge = true;
        continue;
      }
      const checkStatus = mapCheckStatus(rollup.state);
      const reviewDecision =
        typeof node.reviewDecision === "string"
          ? node.reviewDecision.toUpperCase()
          : "";
      const mergeable =
        typeof node.mergeable === "string" ? node.mergeable.toUpperCase() : "";
      const mergeReadiness: GitHubPullRequest["mergeReadiness"] =
        mergeable === "CONFLICTING"
          ? "conflicts"
          : reviewDecision === "CHANGES_REQUESTED"
            ? "changes_requested"
            : node.isDraft !== true &&
                reviewDecision === "APPROVED" &&
                checkStatus === "passing"
              ? "ready"
              : "none";
      const pr: GitHubPullRequest = {
        id,
        repository: repoName,
        headSha: node.headRefOid,
        changedFiles: node.changedFiles,
        number: num,
        title:
          typeof node.title === "string" ? node.title.slice(0, 200) : `#${num}`,
        author: authorLogin,
        ...(authorName ? { authorName } : {}),
        team: team.slice(0, 60),
        draft: node.isDraft === true,
        updatedAt,
        checkStatus,
        ...(mergeReadiness !== "none" ? { mergeReadiness } : {}),
        checks,
      };
      nextMap.set(id, { pr, url: safeUrl, owner, repo, number: num });
      items.push(pr);
    }
    items.sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
    return { items, trimmedByAge };
  };
  const review = parseNodes(data.review);
  const authored = parseNodes(data.authored);

  const more = (section: unknown, trimmedByAge: boolean) =>
    !trimmedByAge && record(record(section).pageInfo).hasNextPage === true;
  return {
    nextMap,
    reviewRequested: review.items,
    authored: authored.items,
    moreReviews: more(data.review, review.trimmedByAge),
    moreAuthored: more(data.authored, authored.trimmedByAge),
  };
}
