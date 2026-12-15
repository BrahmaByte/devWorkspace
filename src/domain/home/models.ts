import type { StickyNote } from "../notes/models";
import type { UrlGroup } from "./urlGroups";
import type { DeveloperApplicationSummary } from "../apps/models";
import type { JiraIssue, JiraSprintProgress } from "../jira/models";
import type { CalendarEntry } from "../calendar";

export interface HomeState {
  readonly stickyNotes: readonly StickyNote[];
  readonly urlGroups: readonly UrlGroup[];
  readonly developerApplications: readonly DeveloperApplicationSummary[];
  readonly recentJiraIssues?: readonly JiraIssue[];
  readonly recentJiraSprints?: readonly JiraSprintProgress[];
  readonly recentJiraMessage?: string;
  readonly nextMeeting?: CalendarEntry;
  readonly nextMeetingLink?: boolean;
  readonly todaySchedule?: readonly (CalendarEntry & {
    readonly conflict?: boolean;
  })[];
}
