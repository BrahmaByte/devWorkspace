function openJiraIssue(key) {
  if (commentPosting || jiraActionPending) return;
  if (jiraReaderKey) commentDrafts.set(jiraReaderKey, commentBody.value);
  jiraReaderKey = key;
  jiraReaderAssigneeId = "";
  jiraReaderAssigneeName = "";
  document.querySelector("#jira-reader-title").textContent = key;
  document.querySelector("#jira-detail").textContent = "Loading issue…";
  jiraWorkflow.hidden = true;
  jiraActionMessage.textContent = "Loading workflow actions…";
  commentList.replaceChildren();
  commentBody.value = commentDrafts.get(key) || "";
  commentMessage.textContent = "Loading comments…";
  commentNext = undefined;
  commentMore.hidden = true;
  commentLoading = true;
  commentSubmit.disabled = false;
  if (!jiraDialog.open) jiraDialog.showModal();
  vscode.postMessage({ type: "jira.issue", issueKey: key });
  vscode.postMessage({ type: "jira.actions", issueKey: key });
  vscode.postMessage({ type: "jira.comments", issueKey: key, startAt: 0 });
}
function appendJiraComment(comment) {
  if (
    [...commentList.children].some(
      (item) => item.dataset.commentId === comment.id,
    )
  )
    return;
  const card = document.createElement("article"),
    heading = document.createElement("p"),
    body = document.createElement("div");
  card.className = "jira-comment";
  card.dataset.commentId = comment.id;
  heading.textContent =
    comment.author + " · " + new Date(comment.createdAt).toLocaleString();
  body.className = "reader-article";
  renderRichContent(body, { html: comment.html });
  card.append(heading, body);
  commentList.append(card);
}
