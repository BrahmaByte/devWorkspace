const searchController = (() => {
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
  function receive(message) {
    if (
      message?.type === "search.state" &&
      message.state &&
      Array.isArray(message.state.results) &&
      Array.isArray(message.state.unavailableProviders)
    )
      renderSearch(message.state);
    else if (message?.type === "search.note") {
      notesController.openById(message.id);
    }
  }
  document
    .querySelector("#global-search")
    .addEventListener("submit", (event) => {
      event.preventDefault();
      vscode.postMessage({
        type: "search.query",
        query: document.querySelector("#global-search-query").value,
      });
    });
  return { receive };
})();
