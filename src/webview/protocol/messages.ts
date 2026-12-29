import type { UpstreamStatus } from "../../application/services/gitBranchService";
import type { Note, StickyNote } from "../../domain/notes/models";
import type {
  CalendarInput,
  CalendarState,
  LeaveType,
  JsonCalendarSource,
} from "../../domain/calendar";
import type { HomeState } from "../../domain/home/models";
import type {
  ConfluenceReaderDocument,
  ConfluenceState,
} from "../../domain/confluence/models";
import type { SearchResultType, SearchState } from "../../domain/search/models";
import type {
  JiraBoardStatus,
  JiraComment,
  JiraCommentPage,
  JiraIssue,
  JiraIssueActions,
  JiraSavedFilter,
  JiraState,
  JiraQuickFilter,
} from "../../domain/jira/models";
import type { WorkspaceState } from "../../domain/workspace/models";
import type {
  GitHubPullRequest,
  GitHubPullRequestDiffFile,
  GitHubPullRequestFilters,
  GitHubPullRequestReviewDecision,
  GitHubPullRequestsState,
  GitHubState,
} from "../../domain/github";

export const shellPages = [
  "home",
  "jira",
  "calendar",
  "workspace",
  "notes",
  "knowledge",
  "settings",
  "search",
] as const;

export type ShellPage = (typeof shellPages)[number];

export type WebviewRequest =
  | {
      readonly type:
        | "github.configure"
        | "github.disconnect"
        | "github.refresh"
        | "github.discoverMore"
        | "github.status";
    }
  | {
      readonly type: "github.repositories";
      readonly owner: string;
      readonly more: boolean;
    }
  | { readonly type: "github.clone"; readonly id: string }
  | {
      readonly type: "github.pullRequests.refresh";
      readonly filters?: GitHubPullRequestFilters;
    }
  | {
      readonly type: "github.pullRequests.open";
      readonly id: string;
    }
  | {
      readonly type: "github.pullRequests.more";
      readonly tab: "review" | "authored";
    }
  | {
      readonly type: "github.pullRequests.diff";
      readonly requestId: number;
      readonly id: string;
    }
  | {
      readonly type: "github.pullRequests.review";
      readonly id: string;
      readonly headSha: string;
      readonly decision: GitHubPullRequestReviewDecision;
    }
  | { readonly type: "calendar.refresh"; readonly year: number }
  | {
      readonly type: "calendar.json.add";
      readonly holidays: boolean;
      readonly color: `#${string}`;
      readonly year: number;
    }
  | {
      readonly type: "calendar.json.refresh" | "calendar.json.remove";
      readonly id: string;
      readonly year: number;
    }
  | {
      readonly type: "calendar.json.event";
      readonly id: string;
      readonly year: number;
    }
  | {
      readonly type: "calendar.json.open";
      readonly id: string;
      readonly year: number;
    }
  | {
      readonly type: "calendar.save";
      readonly year: number;
      readonly entry: CalendarInput;
    }
  | {
      readonly type: "calendar.delete" | "calendar.type.delete";
      readonly year: number;
      readonly id: string;
    }
  | {
      readonly type: "calendar.type.save";
      readonly year: number;
      readonly leaveType: Omit<LeaveType, "id"> & { readonly id?: string };
    }
  | { readonly type: "walkthrough.open" }
  | { readonly type: "shell.fullscreen" }
  | { readonly type: "network.configure" }
  | { readonly type: "shell.ready" }
  | { readonly type: "home.refresh" }
  | { readonly type: "home.search"; readonly query: string }
  | {
      readonly type: "urls.create";
      readonly name: string;
      readonly urls: readonly string[];
    }
  | {
      readonly type: "urls.update";
      readonly id: string;
      readonly name: string;
      readonly urls: readonly string[];
    }
  | { readonly type: "urls.delete" | "urls.openAll"; readonly id: string }
  | { readonly type: "urls.open"; readonly id: string; readonly index: number }
  | { readonly type: "apps.browse" }
  | {
      readonly type: "apps.launch" | "apps.close" | "apps.delete";
      readonly id: string;
    }
  | { readonly type: "search.query"; readonly query: string }
  | {
      readonly type: "search.open";
      readonly resultType: SearchResultType;
      readonly id: string;
    }
  | {
      readonly type: "confluence.connect";
      readonly baseUrl: string;
    }
  | { readonly type: "confluence.refresh" | "confluence.disconnect" }
  | { readonly type: "confluence.search"; readonly query: string }
  | { readonly type: "github.tokenHelp" }
  | {
      readonly type: "confluence.export";
      readonly id: string;
      readonly noteId?: string;
    }
  | { readonly type: "confluence.link.open"; readonly linkId: string }
  | {
      readonly type:
        | "confluence.open"
        | "confluence.reader"
        | "confluence.preview"
        | "confluence.bookmark";
      readonly id: string;
      readonly noteId?: string;
    }
  | {
      readonly type: "jira.connect";
      readonly baseUrl: string;
    }
  | { readonly type: "jira.refresh" | "jira.disconnect" | "jira.more" }
  | { readonly type: "jira.issue"; readonly issueKey: string }
  | { readonly type: "jira.actions"; readonly issueKey: string }
  | {
      readonly type: "jira.assign";
      readonly issueKey: string;
      readonly assigneeId: string | null;
    }
  | {
      readonly type: "jira.transition";
      readonly issueKey: string;
      readonly transitionId: string;
    }
  | {
      readonly type: "jira.comments";
      readonly issueKey: string;
      readonly startAt: number;
    }
  | {
      readonly type: "jira.comment.add";
      readonly issueKey: string;
      readonly body: string;
    }
  | { readonly type: "jira.open"; readonly issueKey: string }
  | { readonly type: "jira.search"; readonly query: string }
  | { readonly type: "jira.filters" }
  | { readonly type: "jira.preset"; readonly preset: JiraQuickFilter }
  | {
      readonly type: "jira.local.create";
      readonly summary: string;
      readonly status: JiraBoardStatus;
    }
  | {
      readonly type: "jira.local.move";
      readonly id: string;
      readonly status: JiraBoardStatus;
    }
  | { readonly type: "jira.local.delete"; readonly id: string }
  | { readonly type: "navigation.select"; readonly page: ShellPage }
  | { readonly type: "notes.refresh"; readonly query: string }
  | {
      readonly type: "notes.create";
      readonly requestId: string;
      readonly title: string;
      readonly content: string;
    }
  | {
      readonly type: "notes.update";
      readonly expected: string;
      readonly id: string;
      readonly title: string;
      readonly content: string;
    }
  | {
      readonly type: "notes.delete";
      readonly expected: string;
      readonly id: string;
    }
  | {
      readonly type: "sticky.create";
      readonly content: string;
      readonly color: "yellow" | "blue" | "green" | "pink";
      readonly sortOrder: number;
    }
  | {
      readonly type: "sticky.update";
      readonly expected: string;
      readonly id: string;
      readonly content: string;
      readonly color: "yellow" | "blue" | "green" | "pink";
      readonly sortOrder: number;
    }
  | {
      readonly type: "sticky.delete";
      readonly expected: string;
      readonly id: string;
    }
  | { readonly type: "workspace.refresh" }
  | { readonly type: "environment.search"; readonly query: string }
  | { readonly type: "environment.configure"; readonly name?: string }
  | { readonly type: "ide.configure" }
  | { readonly type: "ide.remove"; readonly id: string }
  | { readonly type: "projects.browse" }
  | { readonly type: "commands.browse" }
  | {
      readonly type: "projects.create" | "projects.update";
      readonly id?: string;
      readonly name: string;
      readonly localPath: string;
    }
  | {
      readonly type: "projects.delete" | "projects.terminal" | "projects.open";
      readonly id: string;
    }
  | {
      readonly type: "commands.create";
      readonly name: string;
      readonly command: string;
      readonly workingDirectory?: string;
    }
  | {
      readonly type: "commands.delete" | "commands.execute";
      readonly id: string;
    }
  | {
      readonly type: "environments.create";
      readonly projectId?: string;
      readonly name: string;
      readonly description: string;
      readonly variableNames: readonly string[];
    }
  | { readonly type: "environments.delete"; readonly id: string };

// Only controls that wait for a specific response can opt into correlation.
export const trackedActions = [
  "calendar.save",
  "calendar.delete",
  "calendar.type.save",
  "calendar.type.delete",
  "calendar.json.refresh",
  "jira.refresh",
  "jira.more",
] as const satisfies readonly WebviewRequest["type"][];
export interface RequestCorrelation {
  readonly requestType: (typeof trackedActions)[number];
  readonly requestId: string;
}

export type ExtensionResponse =
  | { readonly type: "calendar.invalidated" }
  | {
      readonly type: "github.state";
      readonly state: GitHubState;
      readonly statusOnly?: true;
    }
  | {
      readonly type: "github.pullRequests.state";
      readonly state: GitHubPullRequestsState;
    }
  | {
      readonly type: "github.pullRequests.diff";
      readonly requestId: number;
      readonly pr: GitHubPullRequest;
      readonly files: readonly GitHubPullRequestDiffFile[];
    }
  | {
      readonly type: "github.pullRequests.diffError";
      readonly requestId: number;
      readonly message: string;
    }
  | {
      readonly type: "calendar.state" | "calendar.saved";
      readonly correlation?: RequestCorrelation;
      readonly state: CalendarState;
    }
  | {
      readonly type: "calendar.error";
      readonly correlation?: RequestCorrelation;
      readonly message: string;
    }
  | {
      readonly type: "calendar.sources";
      readonly sources: readonly JsonCalendarSource[];
      readonly message?: string;
      readonly error?: boolean;
    }
  | { readonly type: "urls.saved" }
  | {
      readonly type: "environment.results";
      readonly query: string;
      readonly names: readonly string[];
      readonly message?: string;
    }
  | {
      readonly type: "walkthrough.state";
      readonly mode: "tour" | "update";
      readonly version: string;
    }
  | {
      readonly type: "home.meetings";
      readonly state: Pick<
        HomeState,
        "meetings" | "todaySchedule" | "upcomingLeaves"
      >;
    }
  | { readonly type: "home.state"; readonly state: HomeState }
  | { readonly type: "jira.state"; readonly state: JiraState }
  | {
      readonly type: "jira.local.state";
      readonly state: JiraState;
    }
  | {
      readonly type: "jira.filters";
      readonly filters: readonly JiraSavedFilter[];
      readonly message?: string;
    }
  | { readonly type: "confluence.state"; readonly state: ConfluenceState }
  | { readonly type: "confluence.reloadDocuments" }
  | {
      readonly type: "confluence.reader" | "confluence.preview";
      readonly document: ConfluenceReaderDocument;
    }
  | {
      readonly type: "confluence.readError";
      readonly id: string;
      readonly target: "preview" | "reader";
      readonly message: string;
    }
  | { readonly type: "confluence.bookmarked"; readonly noteId: string }
  | { readonly type: "search.state"; readonly state: SearchState }
  | { readonly type: "search.note"; readonly id: string }
  | {
      readonly type: "integration.error";
      readonly provider: "jira" | "confluence";
      readonly message: string;
    }
  | { readonly type: "jira.issue"; readonly issue: JiraIssue }
  | {
      readonly type: "jira.actions";
      readonly issueKey: string;
      readonly actions: JiraIssueActions;
    }
  | {
      readonly type: "jira.action.result";
      readonly issueKey: string;
      readonly issue?: JiraIssue;
      readonly message: string;
    }
  | {
      readonly type: "jira.comments";
      readonly issueKey: string;
      readonly startAt: number;
      readonly page: JiraCommentPage;
    }
  | {
      readonly type: "jira.comment.result";
      readonly issueKey: string;
      readonly comment?: JiraComment;
      readonly message?: string;
    }
  | {
      readonly type: "jira.viewer.error";
      readonly issueKey: string;
      readonly target: "issue" | "comments" | "actions";
      readonly message: string;
    }
  | {
      readonly type: "shell.state";
      readonly page: ShellPage;
      readonly platform: "windows" | "macos" | "linux";
    }
  | {
      readonly type: "protocol.error";
      readonly correlation?: RequestCorrelation;
      readonly code: "invalid_message" | "operation_failed";
      readonly message: string;
    }
  | {
      readonly type: "notes.state";
      readonly query: string;
      readonly notes: readonly Note[];
      readonly stickyNotes: readonly StickyNote[];
    }
  | {
      readonly type: "notes.saveFailed";
      readonly id: string;
    }
  | {
      readonly type: "notes.saved";
      readonly originalId: string;
      readonly updatedAt: string;
      readonly id: string;
    }
  | {
      readonly type: "notes.createFailed";
      readonly requestId: string;
    }
  | {
      readonly type: "notes.created";
      readonly requestId: string;
      readonly updatedAt: string;
      readonly id: string;
    }
  | {
      readonly type: "projects.pathSelected";
      readonly localPath: string;
      readonly name: string;
    }
  | {
      readonly type: "ide.state";
      readonly ides: readonly { readonly id: string; readonly name: string }[];
    }
  | {
      readonly type: "commands.pathSelected";
      readonly localPath: string;
    }
  | ({
      readonly type: "workspace.state";
      readonly revision: number;
      readonly checkUpstream: boolean;
    } & WorkspaceState)
  | {
      readonly type: "workspace.upstream";
      readonly revision: number;
      readonly id: string;
      readonly status: UpstreamStatus;
    };
