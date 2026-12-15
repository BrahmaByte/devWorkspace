export interface JiraConnection {
  readonly id: string;
  readonly baseUrl: string;
  readonly displayName: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface JiraUser {
  readonly accountId: string;
  readonly displayName: string;
  readonly emailAddress?: string;
}

export const defaultJiraBoardJql =
  "assignee = currentUser() AND sprint in openSprints() ORDER BY updated DESC";

export const jiraQuickFilters = {
  mine: "assignee = currentUser() AND resolution = Unresolved ORDER BY updated DESC",
  reported: "reporter = currentUser() ORDER BY updated DESC",
  unassigned:
    "assignee IS EMPTY AND statusCategory != Done ORDER BY updated DESC",
  recent: "updated >= -7d ORDER BY updated DESC",
  done: "assignee = currentUser() AND statusCategory = Done ORDER BY updated DESC",
} as const;
export type JiraQuickFilter = keyof typeof jiraQuickFilters;

export interface JiraSprint {
  readonly id: string;
  readonly name: string;
  readonly startDate?: string;
  readonly endDate?: string;
}

export interface JiraSprintProgress extends JiraSprint {
  readonly total: number;
  readonly done: number;
}

export interface JiraIssue {
  readonly id: string;
  readonly key: string;
  readonly summary: string;
  readonly status: string;
  readonly statusCategory?: "new" | "indeterminate" | "done";
  readonly project?: string;
  readonly openSprints?: readonly string[];
  readonly activeSprints?: readonly JiraSprint[];
  readonly updatedAt: string;
  readonly description?: string;
  readonly descriptionHtml?: string;
  readonly issueType?: string;
  readonly priority?: string;
  readonly assignee?: string;
  readonly assigneeId?: string;
  readonly reporter?: string;
  readonly parentKey?: string;
  readonly labels?: readonly string[];
  readonly createdAt?: string;
}

export interface JiraAssignableUser {
  readonly id: string;
  readonly displayName: string;
}

export interface JiraTransition {
  readonly id: string;
  readonly name: string;
  readonly toStatus: string;
}

export interface JiraIssueActions {
  readonly users: readonly JiraAssignableUser[];
  readonly transitions: readonly JiraTransition[];
}

export interface JiraComment {
  readonly id: string;
  readonly author: string;
  readonly createdAt: string;
  readonly html: string;
}
export interface JiraCommentPage {
  readonly comments: readonly JiraComment[];
  readonly nextStartAt?: number;
}

export const jiraBoardStatuses = ["todo", "in_progress", "done"] as const;
export type JiraBoardStatus = (typeof jiraBoardStatuses)[number];

export interface JiraLocalCard {
  readonly id: string;
  readonly summary: string;
  readonly status: JiraBoardStatus;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface JiraState {
  readonly connection?: JiraConnection;
  readonly currentUser?: JiraUser;
  readonly issues: readonly JiraIssue[];
  readonly localCards: readonly JiraLocalCard[];
  readonly status: "disconnected" | "connected" | "expired" | "error";
  readonly message?: string;
  readonly filter: string;
  readonly hasMore?: boolean;
  readonly resultLimitReached?: boolean;
}
export interface JiraSavedFilter {
  readonly id: string;
  readonly name: string;
  readonly jql: string;
}
