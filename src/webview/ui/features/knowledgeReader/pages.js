function renderConfluence(state) {
  if (
    state.query &&
    state.query !== document.querySelector("#confluence-query").value.trim()
  )
    return;
  const summary = document.querySelector("#confluence-summary"),
    pages = document.querySelector("#confluence-pages"),
    message = document.querySelector("#confluence-message"),
    url = document.querySelector("#confluence-url");
  summary.replaceChildren();
  pages.replaceChildren();
  message.textContent =
    state.message ||
    (!state.connection
      ? "Configure Confluence from Settings to search pages."
      : "");
  if (state.connection) {
    url.value = state.connection.baseUrl;
    const connectionState = document.createElement("span");
    connectionState.textContent =
      state.status === "connected"
        ? "Connected"
        : state.status === "expired"
          ? "Credentials required"
          : "Connection unavailable";
    summary.append(connectionState);
  } else {
    const empty = document.createElement("p");
    empty.textContent = "No Confluence connection.";
    summary.append(empty);
  }
  (state.pages || []).forEach((page) => {
    const row = document.createElement("button"),
      title = document.createElement("strong"),
      meta = document.createElement("small");
    row.type = "button";
    row.className = "knowledge-page-row";
    row.setAttribute("aria-label", "View " + page.title);
    row.title = "View " + page.title;
    row.classList.toggle("active", selectedConfluencePage?.id === page.id);
    title.textContent = page.title;
    meta.textContent =
      page.spaceName || new Date(page.updatedAt).toLocaleDateString();
    row.append(title, meta);
    row.addEventListener("click", () => {
      document
        .querySelectorAll(".knowledge-page-row")
        .forEach((item) => item.classList.toggle("active", item === row));
      renderConfluenceDetail(page);
    });
    pages.append(row);
  });
  if (selectedConfluencePage)
    renderConfluenceDetail(
      (state.pages || []).find((page) => page.id === selectedConfluencePage.id),
    );
  if (!state.pages?.length) {
    renderConfluenceDetail();
    homeEmpty(
      pages,
      state.query
        ? "No matching Confluence pages."
        : state.connection
          ? "Search for a page to populate this view."
          : "No Confluence connection.",
    );
  }
}
