function renderWikiPreview(documentData) {
  if (selectedConfluencePage?.id !== documentData.page.id) return;
  selectedConfluenceDocument = documentData;
  const detail = document.querySelector("#confluence-detail");
  detail.dataset.loadingPage = "";
  detail.querySelector(".wiki-metadata")?.remove();
  detail
    .querySelector(".knowledge-header-panel")
    .append(wikiMetadata(documentData));
  const article = detail.querySelector(".knowledge-article");
  article.removeAttribute("aria-busy");
  article.removeAttribute("role");
  renderRichContent(article, documentData, "preview-");
  if (readerPageId === documentData.page.id && readerDialog.open)
    renderReader(documentData);
}
function renderConfluenceDetail(page) {
  const changed = selectedConfluencePage?.id !== page?.id;
  selectedConfluencePage = page;
  const detail = document.querySelector("#confluence-detail");
  if (!page) {
    selectedConfluenceDocument = undefined;
    detail.dataset.loadingPage = "";
    detail.replaceChildren();
    homeEmpty(
      detail,
      "Select a Confluence page to read it or save it to Notes.",
    );
    return;
  }
  if (changed) selectedConfluenceDocument = undefined;
  const dropdown = document.createElement("div"),
    panel = document.createElement("div"),
    header = document.createElement("div"),
    copy = document.createElement("div"),
    heading = document.createElement("h2"),
    meta = document.createElement("p"),
    actions = document.createElement("div");
  const reader = iconButton(
      "reader",
      "Open " + page.title + " in Focus Reader",
      () => requestFocusReader(page.id, page.title),
    ),
    bookmark = iconButton(
      "bookmark",
      "Bookmark " + page.title + " in Notes",
      () => vscode.postMessage({ type: "confluence.bookmark", id: page.id }),
    ),
    open = iconButton(
      "external",
      "Open " + page.title + " in default browser",
      () => vscode.postMessage({ type: "confluence.open", id: page.id }),
    ),
    article = document.createElement("article");
  const toggle = iconButton("chevron-down", "Show Confluence page details", () => {
    const expanded = toggle.getAttribute("aria-expanded") === "true";
    toggle.setAttribute("aria-expanded", String(!expanded));
  });
  toggle.setAttribute("aria-expanded", "false");
  toggle.setAttribute("aria-controls", "confluence-page-header");
  dropdown.className = "knowledge-header-dropdown";
  panel.id = "confluence-page-header";
  panel.className = "knowledge-header-panel";
  dropdown.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    toggle.setAttribute("aria-expanded", "false");
    toggle.focus();
  });
  header.className = "knowledge-detail-header";
  actions.className = "knowledge-detail-actions knowledge-preview-actions";
  actions.setAttribute("role", "group");
  actions.setAttribute("aria-label", "Confluence page actions");
  heading.textContent = page.title;
  meta.className = "knowledge-detail-meta";
  meta.textContent =
    (page.spaceName || "Confluence") +
    " · Updated " +
    new Date(page.updatedAt).toLocaleString();
  copy.append(heading, meta);
  actions.append(reader, bookmark, open, iconButton(
    "download",
    "Download " + page.title,
    () => vscode.postMessage({ type: "confluence.export", id: page.id }),
  ));
  header.append(copy);
  panel.append(header);
  dropdown.append(toggle, panel);
  article.className = "reader-article knowledge-article";
  article.setAttribute("aria-busy", "true");
  article.textContent = "Loading page content…";
  dropdown.prepend(actions);
  detail.replaceChildren(dropdown, article);
  if (selectedConfluenceDocument?.page.id === page.id)
    renderWikiPreview(selectedConfluenceDocument);
  else if (changed || !detail.dataset.loadingPage) {
    detail.dataset.loadingPage = page.id;
    vscode.postMessage({ type: "confluence.preview", id: page.id });
  }
}
