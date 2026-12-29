export interface GitHubRepository {
  readonly id: string;
  readonly name: string;
  readonly owner: string;
  readonly description: string;
  readonly private: boolean;
  readonly archived: boolean;
}
export interface GitHubState {
  readonly connected: boolean;
  readonly login: string;
  readonly organizations: readonly string[];
  readonly owner: string;
  readonly repositories: readonly GitHubRepository[];
  readonly hasMore: boolean;
  readonly hasMoreOrganizations: boolean;
  readonly message: string;
}
export interface GitHubPullRequestCheck {
  readonly name: string;
  readonly status: "passing" | "failing" | "pending" | "skipped";
}
export interface GitHubPullRequest {
  readonly headSha: string;
  readonly changedFiles: number;
  readonly id: string;
  readonly repository: string;
  readonly number: number;
  readonly title: string;
  readonly author: string;
  readonly authorName?: string;
  readonly team: string;
  readonly draft: boolean;
  readonly updatedAt: string;
  readonly checkStatus: "passing" | "failing" | "pending" | "none";
  readonly mergeReadiness?:
    "ready" | "changes_requested" | "conflicts" | "none";
  readonly checks: readonly GitHubPullRequestCheck[];
}
export interface GitHubPullRequestDiffFile {
  readonly filename: string;
  readonly status: string;
  readonly additions: number;
  readonly deletions: number;
  readonly patch: string;
  readonly truncated: boolean;
}
export type GitHubPullRequestAgeFilter = 0 | 7 | 14 | 30 | 90;
export interface GitHubPullRequestFilters {
  readonly author?: string;
  readonly org?: string;
  readonly maxAgeDays?: GitHubPullRequestAgeFilter;
}
export interface GitHubPullRequestsState {
  readonly moreReviews?: boolean;
  readonly moreAuthored?: boolean;
  readonly connected: boolean;
  readonly reviewRequested: readonly GitHubPullRequest[];
  readonly authored: readonly GitHubPullRequest[];
  readonly filters?: GitHubPullRequestFilters;
  readonly message: string;
}
export type GitHubPullRequestReviewDecision = "approve" | "request_changes";
export const validPullRequestAge = (
  value: unknown,
): value is GitHubPullRequestAgeFilter =>
  value === 0 || value === 7 || value === 14 || value === 30 || value === 90;
export const githubOwner = (value: unknown): value is string =>
  typeof value === "string" && /^[a-z0-9][a-z0-9_-]{0,38}$/iu.test(value);
export const githubRepositoryId = (value: unknown): value is string =>
  typeof value === "string" && /^[1-9][0-9]{0,19}$/u.test(value);
export const githubPullRequestId = (value: unknown): value is string =>
  typeof value === "string" &&
  /^[a-z0-9][a-z0-9_-]{0,38}\/[a-z0-9_.-]{1,100}#[1-9][0-9]{0,9}$/iu.test(
    value,
  );
