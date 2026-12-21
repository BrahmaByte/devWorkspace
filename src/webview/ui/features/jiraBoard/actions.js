document.querySelector("#jira-form").addEventListener("submit", (event) => {
  event.preventDefault();
  vscode.postMessage({
    type: "jira.connect",
    baseUrl: document.querySelector("#jira-url").value,
  });
});
document.querySelector("#jira-search").addEventListener("submit", (event) => {
  event.preventDefault();
  highlightedJiraIssue = undefined;
  submitJiraQuery();
});
document.querySelector("#jira-sync").addEventListener("click", (event) => {
  pendingSyncId = createRequestId();
  event.currentTarget.disabled = true;
  event.currentTarget.classList.add("is-syncing");
  document.querySelector("#jira-message").textContent = "Syncing Jira…";
  vscode.postMessage({ type: "jira.refresh", requestId: pendingSyncId });
});
document
  .querySelector("#jira-local-form")
  .addEventListener("submit", (event) => {
    event.preventDefault();
    const summary = document.querySelector("#jira-local-summary"),
      cardStatus = document.querySelector("#jira-local-status");
    vscode.postMessage({
      type: "jira.local.create",
      summary: summary.value,
      status: cardStatus.value,
    });
    summary.value = "";
  });
document
  .querySelector("#jira-refresh")
  .addEventListener("click", () =>
    vscode.postMessage({ type: "jira.refresh" }),
  );
document
  .querySelector("#jira-disconnect")
  .addEventListener("click", () =>
    vscode.postMessage({ type: "jira.disconnect" }),
  );
