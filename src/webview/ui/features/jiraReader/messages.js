function receive(message) {
  if (message.type === "jira.issue") {
    const issue = message.issue;
    if (!issue?.key) return;
    if (!jiraReaderKey) openJiraIssue(issue.key);
    if (issue.key !== jiraReaderKey || !jiraDialog.open) return;
    jiraReaderAssigneeId = issue.assigneeId || "";
    jiraReaderAssigneeName = issue.assignee || "";
    if (jiraAssignee.options.length) selectCurrentAssignee();
    renderJiraIssue(issue);
    return;
  }
  if (!jiraReaderKey) return;
  if (message?.issueKey !== jiraReaderKey) return;
  if (message.type === "jira.actions") renderJiraActions(message.actions);
  else if (message.type === "jira.action.result") {
    setJiraActionPending(false, message.message);
    if (message.issue?.key === jiraReaderKey) {
      jiraReaderAssigneeId = message.issue.assigneeId || "";
      jiraReaderAssigneeName = message.issue.assignee || "";
      selectCurrentAssignee();
      renderJiraIssue(message.issue);
    }
  } else if (message.type === "jira.comments") {
    commentLoading = false;
    commentMore.disabled = false;
    if (message.startAt === 0) commentList.replaceChildren();
    message.page.comments.forEach(appendJiraComment);
    commentNext = message.page.nextStartAt;
    commentMore.hidden = commentNext === undefined;
    commentMessage.textContent = commentList.childElementCount
      ? ""
      : "No comments yet.";
  } else if (message.type === "jira.comment.result") {
    commentPosting = false;
    commentSubmit.disabled = false;
    commentBody.disabled = false;
    if (message.comment) {
      appendJiraComment(message.comment);
      commentBody.value = "";
      commentDrafts.delete(jiraReaderKey);
      commentMessage.textContent = "Comment posted.";
    } else
      commentMessage.textContent =
        message.message || "Comment could not be posted.";
  } else if (message.type === "jira.viewer.error") {
    if (message.target === "issue")
      document.querySelector("#jira-detail").textContent = message.message;
    else if (message.target === "actions") {
      jiraWorkflow.hidden = false;
      setJiraActionPending(false, message.message);
      jiraAssign.disabled = true;
      jiraTransitionApply.disabled = true;
    } else {
      commentLoading = false;
      commentMore.disabled = false;
      commentMessage.textContent = message.message;
    }
  }
}
