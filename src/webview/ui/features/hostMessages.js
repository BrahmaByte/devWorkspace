// Route incoming host events here. Feature controllers own their UI state.
let jiraDisconnected = false;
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
    case "environment.results":
      environmentController.receive(message);
      break;
    case "urls.saved":
      homeController.finishUrlGroupEdit();
      break;
    case "home.meetings":
      if (message.state) homeController.renderCalendarCards(message.state);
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
        if (jiraDisconnected) homeController.clearRecentJira();
      }
      break;
    case "ide.state":
    case "integration.error":
      settingsController.receive(message);
      break;
    case "github.state":
      githubController.receive(message);
      if (message.state?.connected)
        vscode?.postMessage?.({ type: "github.pullRequests.refresh" });
      else
        homeController.renderPullRequests?.({
          connected: false,
          reviewRequested: [],
          authored: [],
          message: "Connect GitHub in Settings to view pull requests.",
        });
      break;
    case "github.pullRequests.state":
      if (message.state) homeController.renderPullRequests?.(message.state);
      break;
    case "github.pullRequests.diff":
      homeController.renderPullRequestDiff?.(message);
      break;
    case "github.pullRequests.diffError":
      homeController.renderPullRequestDiffError?.(message.message);
      break;
    case "confluence.state":
    case "confluence.reloadDocuments":
    case "confluence.preview":
    case "confluence.reader":
    case "confluence.readError":
      if (message.type === "confluence.state")
        settingsController.receive(message);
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
