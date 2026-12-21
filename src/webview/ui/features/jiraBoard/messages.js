const more = document.querySelector("#jira-more");
const pageStatus = document.querySelector("#jira-page-status");
more.addEventListener("click", () => {
  more.disabled = true;
  vscode.postMessage({ type: "jira.more" });
});

function highlight(issue) {
  highlightedJiraIssue = issue;
  selectPage("jira");
  if (latestJiraState) renderJira(latestJiraState, true);
  vscode.postMessage({ type: "navigation.select", page: "jira" });
}

function receive(message) {
  if (message.type === "protocol.error") {
    more.disabled = false;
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
    const home = document.querySelector("#home-jira");
    home.replaceChildren();
    homeEmpty(home, "Connect Jira from Settings to load recent work.");
  }
  receiveSavedFilters(message);
  receiveJiraQuery(message.state);
  more.hidden = !state.hasMore || !!state.resultLimitReached;
  more.disabled = false;
  pageStatus.hidden = !state.resultLimitReached;
  pageStatus.textContent = state.resultLimitReached
    ? "Board limit reached. Refine the JQL to see other issues."
    : "";
  renderJira(state);
}
