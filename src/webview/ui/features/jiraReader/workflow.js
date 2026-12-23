const workflowField = (label, control) => {
  const field = document.createElement("label");
  field.textContent = label;
  field.append(control);
  return field;
};
jiraWorkflow.id = "jira-workflow";
jiraWorkflow.className = "jira-workflow";
jiraWorkflow.hidden = true;
jiraWorkflow.setAttribute("aria-label", "Jira workflow actions");
jiraAssignee.id = "jira-assignee";
jiraTransition.id = "jira-transition";
jiraAssign.id = "jira-assign";
jiraAssign.type = "button";
jiraAssign.className = "icon-button primary-icon-button";
jiraAssign.textContent = "Update assignee";
jiraAssign.title = "Confirm assignee change in VS Code";
jiraTransitionApply.id = "jira-transition-apply";
jiraTransitionApply.type = "button";
jiraTransitionApply.className = "icon-button primary-icon-button";
jiraTransitionApply.textContent = "Change status";
jiraTransitionApply.title = "Confirm status change in VS Code";
jiraActionMessage.id = "jira-action-message";
jiraActionMessage.className = "jira-workflow-message";
jiraActionMessage.setAttribute("role", "status");
jiraWorkflow.append(
  workflowField("Assignee", jiraAssignee),
  jiraAssign,
  workflowField("Status", jiraTransition),
  jiraTransitionApply,
  jiraActionMessage,
);
document.querySelector(".jira-reader-content").prepend(jiraWorkflow);
function setJiraActionPending(pending, message) {
  jiraActionPending = pending;
  jiraAssignee.disabled = pending;
  jiraTransition.disabled = pending;
  jiraAssign.disabled = pending;
  jiraTransitionApply.disabled = pending || !jiraTransition.value;
  jiraActionMessage.textContent = message || "";
}
function selectCurrentAssignee() {
  if (
    jiraReaderAssigneeId &&
    ![...jiraAssignee.options].some(
      (option) => option.value === jiraReaderAssigneeId,
    )
  ) {
    const current = document.createElement("option");
    current.value = jiraReaderAssigneeId;
    current.textContent =
      (jiraReaderAssigneeName || "Current assignee") + " (current)";
    jiraAssignee.append(current);
  }
  jiraAssignee.value = jiraReaderAssigneeId;
}
function renderJiraActions(actions) {
  jiraAssignee.replaceChildren();
  const unassigned = document.createElement("option");
  unassigned.value = "";
  unassigned.textContent = "Unassigned";
  jiraAssignee.append(unassigned);
  actions.users.forEach((user) => {
    const option = document.createElement("option");
    option.value = user.id;
    option.textContent = user.displayName;
    jiraAssignee.append(option);
  });
  selectCurrentAssignee();
  jiraTransition.replaceChildren();
  const placeholder = document.createElement("option");
  placeholder.value = "";
  placeholder.textContent = actions.transitions.length
    ? "Choose a valid transition"
    : "No transitions available";
  jiraTransition.append(placeholder);
  actions.transitions.forEach((transition) => {
    const option = document.createElement("option");
    option.value = transition.id;
    option.textContent = transition.name + " → " + transition.toStatus;
    jiraTransition.append(option);
  });
  jiraWorkflow.hidden = false;
  setJiraActionPending(false, "");
}
