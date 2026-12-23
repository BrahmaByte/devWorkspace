const savedFilters = document.querySelector("#jira-saved-filters"),
  loadFilters = document.querySelector("#jira-load-filters");
let savedFiltersConnection;
let loadedSavedFilters = [];
loadFilters.addEventListener("click", () => {
  loadFilters.disabled = true;
  document.querySelector("#jira-message").textContent =
    "Loading saved filters…";
  vscode.postMessage({ type: "jira.filters" });
});
savedFilters.addEventListener("change", () => {
  const filter = loadedSavedFilters.find(
    (item) => item.id === savedFilters.value,
  );
  if (filter && typeof filter.jql === "string") {
    const query = filter.jql;
    resetJiraFieldSelections();
    jiraQueryInput.value = query;
    jiraQueryDraft = true;
    submitJiraQuery();
  }
});
function receiveSavedFilters(message) {
  if (message?.type === "jira.filters") {
    loadedSavedFilters = Array.isArray(message.filters) ? message.filters : [];
    loadFilters.disabled = false;
    savedFilters.replaceChildren();
    const placeholder = document.createElement("option");
    placeholder.value = "";
    placeholder.textContent = "Saved filters";
    savedFilters.append(placeholder);
    for (const filter of loadedSavedFilters) {
      const option = document.createElement("option");
      option.value = filter.id;
      option.textContent = filter.name;
      savedFilters.append(option);
    }
    document.querySelector("#jira-message").textContent =
      message.message ||
      (message.filters?.length
        ? ""
        : "No saved filters available. On Data Center, mark filters as favourites in Jira.");
  } else if (
    message?.type === "jira.state" &&
    savedFiltersConnection !==
      JSON.stringify([
        message.state.connection?.id,
        message.state.connection?.baseUrl,
        message.state.currentUser?.accountId,
      ])
  ) {
    savedFiltersConnection = JSON.stringify([
      message.state.connection?.id,
      message.state.connection?.baseUrl,
      message.state.currentUser?.accountId,
    ]);
    savedFilters.replaceChildren();
    loadedSavedFilters = [];
    const placeholder = document.createElement("option");
    placeholder.value = "";
    placeholder.textContent = "Saved filters";
    savedFilters.append(placeholder);
  }
}
