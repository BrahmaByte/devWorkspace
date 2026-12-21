document.querySelector("#jira-reader-back").addEventListener("click", () => {
  if (!commentPosting && !jiraActionPending) jiraDialog.close();
});
jiraDialog.addEventListener("cancel", (event) => {
  if (commentPosting || jiraActionPending) event.preventDefault();
});
document.querySelector("#jira-reader-browser").addEventListener("click", () => {
  if (jiraReaderKey)
    vscode.postMessage({ type: "jira.open", issueKey: jiraReaderKey });
});
document.querySelector("#jira-reader-refresh").addEventListener("click", () => {
  if (jiraReaderKey && !commentPosting && !jiraActionPending)
    openJiraIssue(jiraReaderKey);
});
jiraTransition.addEventListener("change", () => {
  jiraTransitionApply.disabled = jiraActionPending || !jiraTransition.value;
});
jiraAssign.addEventListener("click", () => {
  if (jiraActionPending || !jiraReaderKey) return;
  setJiraActionPending(true, "Confirm the assignee change in VS Code…");
  vscode.postMessage({
    type: "jira.assign",
    issueKey: jiraReaderKey,
    assigneeId: jiraAssignee.value || null,
  });
});
jiraTransitionApply.addEventListener("click", () => {
  if (jiraActionPending || !jiraReaderKey || !jiraTransition.value) return;
  setJiraActionPending(true, "Confirm the status change in VS Code…");
  vscode.postMessage({
    type: "jira.transition",
    issueKey: jiraReaderKey,
    transitionId: jiraTransition.value,
  });
});
commentMore.addEventListener("click", () => {
  if (commentNext === undefined || commentLoading) return;
  commentLoading = true;
  commentMore.disabled = true;
  vscode.postMessage({
    type: "jira.comments",
    issueKey: jiraReaderKey,
    startAt: commentNext,
  });
});
document
  .querySelector("#jira-comment-form")
  .addEventListener("submit", (event) => {
    event.preventDefault();
    if (commentPosting || !jiraReaderKey || !commentBody.value.trim()) return;
    commentPosting = true;
    commentSubmit.disabled = true;
    commentBody.disabled = true;
    commentMessage.textContent = "Confirm posting in VS Code…";
    vscode.postMessage({
      type: "jira.comment.add",
      issueKey: jiraReaderKey,
      body: commentBody.value,
    });
  });
