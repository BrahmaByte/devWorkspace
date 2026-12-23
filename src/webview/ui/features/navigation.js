// Header clicks wait for host acknowledgement. Back and Escape restore the
// previous view immediately and notify the host of the new selection.
function createNavigation({ document, flushAutosave, send }) {
  const allowedPages = new Set([
    "home",
    "jira",
    "calendar",
    "workspace",
    "notes",
    "knowledge",
    "settings",
    "search",
  ]);
  let displayedPage = "home",
    searchReturnPage = "home";
  const selectPage = (page) => {
    if (!allowedPages.has(page)) return false;
    const openingSearch = page === "search" && displayedPage !== "search";
    if (openingSearch) searchReturnPage = displayedPage;
    displayedPage = page;
    document
      .querySelectorAll("[data-page]")
      .forEach((element) =>
        element.dataset.page === page
          ? element.setAttribute("aria-current", "page")
          : element.removeAttribute("aria-current"),
      );
    document.querySelectorAll("[data-view]").forEach((view) => {
      view.hidden = view.dataset.view !== page;
    });
    if (openingSearch) document.querySelector("#global-search-query").focus();
    return true;
  };
  const closeGlobalSearch = () => {
    if (displayedPage !== "search") return;
    const page = searchReturnPage;
    selectPage(page);
    send({ type: "navigation.select", page });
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
  document.querySelectorAll("[data-page]").forEach((element) =>
    element.addEventListener("click", () => {
      flushAutosave();
      send({ type: "navigation.select", page: element.dataset.page });
    }),
  );
  return selectPage;
}
