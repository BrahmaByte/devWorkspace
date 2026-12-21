let pendingMoreId;
const more = document.querySelector("#jira-more");
const pageStatus = document.querySelector("#jira-page-status");
more.addEventListener("click", () => {
  more.disabled = true;
  pendingMoreId = createRequestId();
  vscode.postMessage({ type: "jira.more", requestId: pendingMoreId });
});

function highlight(issue) {
  highlightedJiraIssue = issue;
  selectPage("jira");
  if (latestJiraState) renderJira(latestJiraState, true);
  vscode.postMessage({ type: "navigation.select", page: "jira" });
}

function receive(message) {
  if (message.type === "protocol.error") {
    const { requestType, requestId } = message.correlation || {};
    if (!requestId) return;
    if (requestType === "jira.more" && pendingMoreId === requestId) {
      pendingMoreId = undefined;
      more.disabled = false;
    } else if (requestType === "jira.refresh" && pendingSyncId === requestId) {
      pendingSyncId = undefined;
      const sync = document.querySelector("#jira-sync");
      sync.disabled = false;
      sync.classList.remove("is-syncing");
      document.querySelector("#jira-message").textContent = message.message;
    }
    return;
  }
  if (message.type === "jira.filters") {
    receiveSavedFilters(message);
    return;
  }
  const state = message.state;
  if (message.type === "jira.local.state") {
    const base = latestJiraState || state;
    if (Array.isArray(base?.issues) && Array.isArray(state?.localCards))
      renderJira({ ...base, localCards: state.localCards }, true);
    return;
  }
  if (!Array.isArray(state?.issues)) return;
  if (!state.connection) {
    highlightedJiraIssue = undefined;
    jiraBoardSearch = "";
    jiraBoardSelections = {};
    document.querySelector("#jira-board-search").value = "";
    document.querySelector("#jira-filter-count").textContent = "";
    homeController.clearRecentJira();
  }
  receiveSavedFilters(message);
  receiveJiraQuery(message.state);
  pendingMoreId = undefined;
  more.hidden = !state.hasMore || !!state.resultLimitReached;
  more.disabled = false;
  pageStatus.hidden = !state.resultLimitReached;
  pageStatus.textContent = state.resultLimitReached
    ? "Board limit reached. Refine the JQL to see other issues."
    : "";
  renderJira(state);
}
