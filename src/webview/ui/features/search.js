const renderSearch = (state) => {
  const results = document.querySelector("#global-search-results"),
    providerStatus = document.querySelector("#search-provider-status"),
    query = document.querySelector("#global-search-query");
  results.replaceChildren();
  query.value = state.query;
  providerStatus.textContent = state.unavailableProviders.length
    ? "Unavailable: " + state.unavailableProviders.join(", ")
    : "";
  state.results.forEach((item) =>
    results.append(
      workspaceItem(
        item.title,
        item.type.replace("_", " ") + " · " + item.detail,
        [
          iconButton("book", "Open " + item.title, () =>
            vscode.postMessage({
              type: "search.open",
              resultType: item.type,
              id: item.id,
            }),
          ),
        ],
      ),
    ),
  );
  if (!state.results.length)
    homeEmpty(
      results,
      state.query ? "No matching resources." : "No recent resources.",
    );
};
window.addEventListener("message", (event) => {
  const message = event.data;
  if (
    message?.type === "search.state" &&
    message.state &&
    Array.isArray(message.state.results)
  )
    renderSearch(message.state);
  else if (message?.type === "search.note") {
    const note = currentNotes.find((item) => item.id === message.id);
    if (note) selectNote(note);
  }
});
const closeGlobalSearch = () => {
  if (displayedPage !== "search") return;
  const page = searchReturnPage;
  selectPage(page);
  vscode.postMessage({ type: "navigation.select", page });
  document.querySelector('.header-tools [data-page="search"]').focus();
};
document
  .querySelector("#global-search-back")
  .addEventListener("click", closeGlobalSearch);
document.addEventListener("keydown", (event) => {
  if (
    event.key === "Escape" &&
    displayedPage === "search" &&
    !event.defaultPrevented &&
    !document.querySelector("dialog[open]")
  ) {
    event.preventDefault();
    closeGlobalSearch();
  }
});
document.querySelector("#global-search").addEventListener("submit", (event) => {
  event.preventDefault();
  vscode.postMessage({
    type: "search.query",
    query: document.querySelector("#global-search-query").value,
  });
});
