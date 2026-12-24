document.querySelector("#reader-close").addEventListener("click", () => {
  readerPageId = undefined;
  readerDialog.close();
});
readerDialog.addEventListener("cancel", () => {
  readerPageId = undefined;
});
document.querySelector("#reader-download")?.addEventListener("click", () => {
  if (readerPageId)
    vscode.postMessage({
      type: "confluence.export",
      id: readerPageId,
      ...(readerNoteId ? { noteId: readerNoteId } : {}),
    });
});
document.querySelector("#reader-browser").addEventListener("click", () => {
  if (readerPageId)
    vscode.postMessage({
      type: "confluence.open",
      id: readerPageId,
      ...(readerNoteId ? { noteId: readerNoteId } : {}),
    });
});
document
  .querySelector("#confluence-form")
  .addEventListener("submit", (event) => {
    event.preventDefault();
    vscode.postMessage({
      type: "confluence.connect",
      baseUrl: document.querySelector("#confluence-url").value,
    });
  });
let wikiSearchTimer,
  lastWikiQuery = "";
function searchWiki(force = false) {
  const query = document.querySelector("#confluence-query").value.trim();
  if (
    !query ||
    query.length > 200 ||
    (!force &&
      ((query.length < 2 && !/^\d$/u.test(query)) || query === lastWikiQuery))
  )
    return;
  lastWikiQuery = query;
  vscode.postMessage({ type: "confluence.search", query });
}
document
  .querySelector("#confluence-query")
  .setAttribute("placeholder", "Search by text or page ID");
document.querySelector("#confluence-query").setAttribute("autocomplete", "off");
document
  .querySelector("#confluence-search")
  .addEventListener("submit", (event) => {
    event.preventDefault();
    clearTimeout(wikiSearchTimer);
    searchWiki(true);
  });
document.querySelector("#confluence-query").addEventListener("input", () => {
  clearTimeout(wikiSearchTimer);
  wikiSearchTimer = setTimeout(() => searchWiki(), 350);
});
document.querySelector("#confluence-refresh").addEventListener("click", () => {
  selectedConfluenceDocument = undefined;
  document.querySelector("#confluence-detail").dataset.loadingPage = "";
  vscode.postMessage({ type: "confluence.refresh" });
});
document
  .querySelector("#confluence-disconnect")
  .addEventListener("click", () => {
    selectedConfluenceDocument = undefined;
    vscode.postMessage({ type: "confluence.disconnect" });
  });
