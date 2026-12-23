let readerNoteId;
function requestFocusReader(id, title, noteId) {
  readerNoteId = noteId;
  readerPageId = id;
  document.querySelector("#reader-title").textContent =
    title || "Confluence reader";
  document.querySelector("#reader-meta").textContent = "Loading page content…";
  document.querySelector("#reader-metadata")?.remove();
  document.querySelector("#reader-article").replaceChildren();
  document.querySelector("#reader-toc").replaceChildren();
  if (!readerDialog.open) readerDialog.showModal();
  if (!noteId && selectedConfluenceDocument?.page.id === id)
    renderReader(selectedConfluenceDocument);
  else
    vscode.postMessage({
      type: "confluence.reader",
      id,
      ...(noteId ? { noteId } : {}),
    });
}
function renderReader(documentData) {
  if (readerPageId !== documentData.page.id || !readerDialog.open) return;
  document.querySelector("#reader-title").textContent = documentData.page.title;
  document.querySelector("#reader-meta").textContent =
    (documentData.page.spaceName || "Confluence") +
    " · Updated " +
    new Date(documentData.page.updatedAt).toLocaleString();
  document.querySelector("#reader-metadata")?.remove();
  const metadata = wikiMetadata(documentData);
  metadata.id = "reader-metadata";
  document.querySelector(".reader-header-copy").append(metadata);
  const article = document.querySelector("#reader-article"),
    toc = document.querySelector("#reader-toc"),
    tocHeading = document.createElement("h3");
  renderRichContent(article, documentData, "focus-");
  toc.replaceChildren();
  tocHeading.textContent = "Contents";
  toc.append(tocHeading);
  documentData.headings.forEach((item) => {
    const link = button(item.text, () =>
      article
        .querySelector("#focus-" + item.id)
        ?.scrollIntoView({ behavior: "smooth", block: "start" }),
    );
    link.style.paddingLeft = 0.35 + (item.level - 1) * 0.65 + "rem";
    toc.append(link);
  });
  if (!documentData.headings.length)
    homeEmpty(toc, "No headings on this page.");
}
