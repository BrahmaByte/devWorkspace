window.addEventListener("message", (event) => {
  const message = event.data;
  if (
    message?.type === "confluence.state" &&
    message.state &&
    Array.isArray(message.state.pages)
  )
    renderConfluence(message.state);
  else if (message?.type === "confluence.reloadDocuments") {
    selectedConfluenceDocument = undefined;
    document.querySelector("#confluence-detail").dataset.loadingPage = "";
    if (selectedConfluencePage) renderConfluenceDetail(selectedConfluencePage);
    if (readerDialog.open && readerPageId)
      requestFocusReader(
        readerPageId,
        document.querySelector("#reader-title").textContent,
        readerNoteId,
      );
  } else if (
    message?.type === "confluence.preview" &&
    message.document &&
    Array.isArray(message.document.headings)
  )
    renderWikiPreview(message.document);
  else if (
    message?.type === "confluence.reader" &&
    message.document &&
    Array.isArray(message.document.headings)
  )
    renderReader(message.document);
  else if (message?.type === "confluence.readError") {
    if (
      message.target === "preview" &&
      selectedConfluencePage?.id === message.id
    ) {
      const article = document.querySelector(".knowledge-article");
      article.removeAttribute("aria-busy");
      article.textContent = message.message;
      article.setAttribute("role", "alert");
      document.querySelector("#confluence-detail").dataset.loadingPage = "";
    } else if (message.target === "reader" && readerPageId === message.id)
      document.querySelector("#reader-meta").textContent = message.message;
  } else if (
    message?.type === "confluence.bookmarked" &&
    typeof message.noteId === "string"
  )
    notesController.expectBookmark(message.noteId);
});
