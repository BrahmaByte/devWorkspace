// Messages coordinated by the shell. Feature-local listeners still handle
// independent updates such as integration status.
function receiveHostMessage(message) {
  switch (message?.type) {
    case "shell.state":
      if (selectPage(message.page)) {
        status.textContent = "Ready · " + message.platform;
        status.dataset.error = "false";
      }
      break;
    case "home.meetings":
      if (message.state) renderCalendarCards(message.state);
      break;
    case "home.state":
      if (
        message.state &&
        Array.isArray(message.state.stickyNotes) &&
        Array.isArray(message.state.urlGroups) &&
        Array.isArray(message.state.developerApplications)
      )
        renderHome(message.state);
      break;
    case "confluence.state":
    case "confluence.reloadDocuments":
    case "confluence.preview":
    case "confluence.reader":
    case "confluence.readError":
    case "confluence.bookmarked":
      knowledgeController.receive(message);
      break;
    case "jira.state":
      if (Array.isArray(message.state?.issues)) renderJira(message.state);
      break;
    case "jira.issue":
      if (!message.issue) return;
      if (!jiraReaderKey) openJiraIssue(message.issue.key);
      if (message.issue.key === jiraReaderKey && jiraDialog.open)
        renderJiraIssue(message.issue);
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
    case "notes.created":
    case "notes.saved":
    case "notes.saveFailed":
    case "notes.state":
      notesController.receive(message);
      break;
    case "protocol.error":
      notesController.cancelCreation();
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
