// Route incoming host events here. Feature controllers own their UI state.
let jiraDisconnected = false;
let jiraConnected = false;
const statusBarUI = (() => {
  const byId = (id) =>
    typeof document === "undefined" ? null : document.querySelector("#" + id);
  const formatShortDate = (iso) => {
    const parts = typeof iso === "string" ? iso.split("-") : [];
    if (parts.length !== 3) return iso || "";
    const d = new Date(Date.UTC(+parts[0], +parts[1] - 1, +parts[2]));
    return Number.isNaN(d.getTime())
      ? iso
      : new Intl.DateTimeFormat(undefined, {
          day: "numeric",
          month: "short",
          timeZone: "UTC",
        }).format(d);
  };
  const todayIso = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  };
  const setConn = (id, label, connected, targetPage) => {
    const btn = byId(id);
    if (!btn) return;
    btn.dataset.state = connected ? "connected" : "disconnected";
    btn.dataset.targetPage = connected ? targetPage : "settings";
    const tip = `${label}: ${connected ? "Connected" : "Not connected"}`;
    btn.title = tip;
    btn.setAttribute("aria-label", tip);
  };
  const setPrs = (state) => {
    const btn = byId("sb-prs"),
      label = byId("sb-prs-label");
    if (!btn || !label) return;
    if (!state?.connected) {
      btn.dataset.state = "disconnected";
      label.textContent = "PRs —";
      btn.title = "Connect GitHub in Settings to view open pull requests";
      return;
    }
    const rev = Array.isArray(state.reviewRequested)
      ? state.reviewRequested.length
      : 0;
    const auth = Array.isArray(state.authored) ? state.authored.length : 0;
    const total = rev + auth;
    btn.dataset.state = rev > 0 ? "attention" : "connected";
    label.textContent = total === 1 ? "1 open PR" : `${total} open PRs`;
    btn.title = `Open pull requests: ${rev} review requested, ${auth} authored`;
  };
  const setJiraTasks = (issues, connected) => {
    const btn = byId("sb-jira-tasks"),
      label = byId("sb-jira-tasks-label");
    if (!btn || !label) return;
    if (!connected) {
      btn.dataset.state = "disconnected";
      label.textContent = "Tasks —";
      btn.title = "Connect Jira in Settings to view open Jira tasks";
      return;
    }
    const list = Array.isArray(issues) ? issues : [];
    const open = list.filter((i) => i?.statusCategory !== "done").length;
    btn.dataset.state = open > 0 ? "attention" : "connected";
    label.textContent = open === 1 ? "1 Jira task" : `${open} Jira tasks`;
    btn.title = `Open Jira tasks: ${open} open (${list.length} recent)`;
  };
  const setMeeting = (meetings) => {
    const btn = byId("sb-meeting"),
      label = byId("sb-meeting-label");
    if (!btn || !label) return;
    const list = Array.isArray(meetings) ? meetings : [];
    if (!list.length) {
      btn.dataset.state = "idle";
      label.textContent = "No meetings";
      btn.title = "No upcoming meetings today";
      return;
    }
    const next = list[0];
    if (next.inProgress) {
      btn.dataset.state = "active";
      label.textContent = `In meeting: ${next.title}`;
      btn.title = `In progress: ${next.title} (${next.timeLabel || ""})`;
    } else {
      btn.dataset.state = "upcoming";
      label.textContent = next.startTime
        ? `${next.startTime} · ${next.title}`
        : next.title;
      btn.title = `Next meeting: ${next.title} (${next.timeLabel || next.startTime || ""})`;
    }
  };
  const setLeaves = (leaves) => {
    const btn = byId("sb-leaves"),
      label = byId("sb-leaves-label");
    if (!btn || !label) return;
    const list = Array.isArray(leaves) ? leaves : [];
    if (!list.length) {
      btn.dataset.state = "idle";
      label.textContent = "No upcoming leave";
      btn.title = "No upcoming leave scheduled";
      return;
    }
    const today = todayIso();
    const first = list[0];
    const active = first.startDate <= today && first.endDate >= today;
    btn.dataset.state = active ? "active" : "upcoming";
    const extra = list.length > 1 ? ` (+${list.length - 1})` : "";
    label.textContent = active
      ? `On leave${extra}`
      : `Leave: ${formatShortDate(first.startDate)}${extra}`;
    btn.title = list
      .slice(0, 3)
      .map((l) => `${l.title} (${l.startDate} to ${l.endDate})`)
      .join("\n");
  };
  const setLeavesFromEntries = (entries) => {
    if (!Array.isArray(entries)) return;
    const today = todayIso();
    setLeaves(
      entries
        .filter((e) => e.kind === "leave" && e.endDate >= today)
        .sort((a, b) => a.startDate.localeCompare(b.startDate))
        .slice(0, 10),
    );
  };
  byId("app-status-bar")?.addEventListener("click", (event) => {
    const conn = event.target.closest?.(".status-conn");
    if (!conn) return;
    const page = conn.dataset.targetPage || "settings";
    if (typeof selectPage === "function" && selectPage(page)) {
      vscode?.postMessage?.({ type: "navigation.select", page });
    }
  });
  return {
    setConn,
    setPrs,
    setJiraTasks,
    setMeeting,
    setLeaves,
    setLeavesFromEntries,
  };
})();
function receiveHostMessage(message) {
  switch (message?.type) {
    case "shell.state":
      if (selectPage(message.page)) {
        if (message.page === "calendar") calendarController.receive(message);
        status.textContent = "Ready · " + message.platform;
        status.dataset.error = "false";
      }
      break;
    case "calendar.state":
    case "calendar.saved":
      if (!message.state) return;
      calendarController.receive(message);
      jsonCalendarController.receive(message);
      statusBarUI.setLeavesFromEntries(message.state.entries);
      break;
    case "calendar.sources":
      jsonCalendarController.receive(message);
      break;
    case "calendar.invalidated":
    case "calendar.error":
      calendarController.receive(message);
      break;
    case "walkthrough.state":
      walkthroughController.receive(message);
      break;
    case "search.state":
    case "search.note":
      searchController.receive(message);
      break;
    case "urls.saved":
      homeController.finishUrlGroupEdit();
      break;
    case "home.meetings":
      if (message.state) {
        homeController.renderCalendarCards(message.state);
        statusBarUI.setMeeting(message.state.meetings);
        if (Array.isArray(message.state.upcomingLeaves))
          statusBarUI.setLeaves(message.state.upcomingLeaves);
      }
      break;
    case "home.state":
      if (
        message.state &&
        Array.isArray(message.state.stickyNotes) &&
        Array.isArray(message.state.urlGroups) &&
        Array.isArray(message.state.developerApplications)
      ) {
        notesController.renderStickies(message.state.stickyNotes);
        homeController.render(message.state);
        statusBarUI.setJiraTasks(
          message.state.recentJiraIssues,
          !jiraDisconnected &&
            (jiraConnected ||
              (Array.isArray(message.state.recentJiraIssues) &&
                message.state.recentJiraIssues.length > 0)),
        );
        statusBarUI.setMeeting(message.state.meetings);
        if (Array.isArray(message.state.upcomingLeaves))
          statusBarUI.setLeaves(message.state.upcomingLeaves);
        if (jiraDisconnected) homeController.clearRecentJira();
      }
      break;
    case "ide.state":
    case "integration.error":
      settingsController.receive(message);
      break;
    case "github.state":
      githubController.receive(message);
      statusBarUI.setConn(
        "sb-github",
        "GitHub",
        Boolean(message.state?.connected),
        "workspace",
      );
      if (message.state?.connected)
        vscode?.postMessage?.({ type: "github.pullRequests.refresh" });
      else {
        const disconnectedPrs = {
          connected: false,
          reviewRequested: [],
          authored: [],
          message: "Connect GitHub in Settings to view pull requests.",
        };
        homeController.renderPullRequests?.(disconnectedPrs);
        statusBarUI.setPrs(disconnectedPrs);
      }
      break;
    case "github.pullRequests.state":
      if (message.state) {
        homeController.renderPullRequests?.(message.state);
        statusBarUI.setPrs(message.state);
      }
      break;
    case "github.pullRequests.diff":
      homeController.renderPullRequestDiff?.(message);
      break;
    case "github.pullRequests.diffError":
      homeController.renderPullRequestDiffError?.(message);
      break;
    case "confluence.state":
    case "confluence.reloadDocuments":
    case "confluence.preview":
    case "confluence.reader":
    case "confluence.readError":
      if (message.type === "confluence.state") {
        settingsController.receive(message);
        statusBarUI.setConn(
          "sb-confluence",
          "Confluence",
          Boolean(message.state?.connection),
          "knowledge",
        );
      }
      knowledgeController.receive(message);
      break;
    case "confluence.bookmarked":
      if (typeof message.noteId === "string" && message.noteId)
        notesController.expectBookmark(message.noteId);
      break;
    case "jira.state":
    case "jira.local.state":
    case "jira.filters":
      if (message.type === "jira.state") {
        settingsController.receive(message);
        if (message.state && "connection" in message.state) {
          jiraConnected = Boolean(message.state.connection);
          statusBarUI.setConn("sb-jira", "Jira", jiraConnected, "jira");
          if (!jiraConnected) statusBarUI.setJiraTasks([], false);
          else if (
            Array.isArray(message.state.issues) &&
            message.state.issues.length > 0
          )
            statusBarUI.setJiraTasks(message.state.issues, true);
        }
        if (Array.isArray(message.state?.issues)) {
          jiraDisconnected = !message.state.connection;
          if (jiraDisconnected) homeController.clearRecentJira();
        }
      }
      jiraBoardController.receive(message);
      break;
    case "jira.issue":
    case "jira.actions":
    case "jira.action.result":
    case "jira.comments":
    case "jira.comment.result":
    case "jira.viewer.error":
      jiraReaderController.receive(message);
      break;
    case "workspace.upstream":
      workspaceController.updateUpstream(message);
      break;
    case "workspace.state":
      if (
        Array.isArray(message.projects) &&
        Array.isArray(message.commands) &&
        Array.isArray(message.environmentProfiles)
      ) {
        workspaceController.render(message);
        status.textContent = "Workspace saved locally";
        status.dataset.error = "false";
      }
      break;
    case "projects.pathSelected":
      workspaceController.selectProjectPath(message);
      break;
    case "commands.pathSelected":
      workspaceController.selectCommandPath(message);
      break;
    case "notes.createFailed":
    case "notes.created":
    case "notes.saved":
    case "notes.saveFailed":
    case "notes.state":
      notesController.receive(message);
      break;
    case "protocol.error":
      if (message.correlation?.requestType?.startsWith("calendar."))
        calendarController.receive(message);
      else if (
        message.correlation?.requestType === "jira.more" ||
        message.correlation?.requestType === "jira.refresh"
      )
        jiraBoardController.receive(message);
      showError();
      break;
  }
}
window.addEventListener("message", (event) => {
  try {
    receiveHostMessage(event.data);
  } catch {
    showError();
  }
});
