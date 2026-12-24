const bookmarkDetails = (content) => {
  if (!content.startsWith("CONFLUENCE REFERENCE BOOKMARK")) return;
  const lines = content.split(String.fromCharCode(10)),
    id = lines.find((line) => line.startsWith("Document ID: "))?.slice(13),
    url = lines.find((line) => line.startsWith("URL: "))?.slice(5),
    space = lines.find((line) => line.startsWith("Space: "))?.slice(7);
  return /^[0-9A-Za-z_-]{1,100}$/u.test(id || "") && url?.startsWith("http")
    ? { id, url, space }
    : undefined;
};
const renderNoteBookmark = (note) => {
  const container = document.querySelector("#note-bookmark"),
    details = note ? bookmarkDetails(note.content) : undefined;
  container.replaceChildren();
  container.hidden = !details;
  if (!details) return;
  const title = document.createElement("div"),
    icon = createIcon("book"),
    label = document.createElement("span"),
    description = document.createElement("p"),
    meta = document.createElement("pre"),
    actions = document.createElement("div"),
    reader = iconButton("focus", "Open Confluence page in focus reader", () =>
      openConfluenceBookmark(details.id, note.title, note.id),
    ),
    browser = iconButton(
      "external",
      "Open Confluence page in default browser",
      () =>
        vscode.postMessage({
          type: "confluence.open",
          id: details.id,
          noteId: note.id,
        }),
    ),
    download = iconButton(
      "download",
      "Download Confluence page",
      () =>
        vscode.postMessage({
          type: "confluence.export",
          id: details.id,
          noteId: note.id,
        }),
    );
  title.className = "note-bookmark-title";
  label.textContent = "Confluence reference bookmark";
  title.append(icon, label);
  description.textContent =
    "This note is a local reference bookmark. Use the reader for a focused, fully formatted view.";
  meta.className = "note-bookmark-meta";
  meta.textContent = [
    "Document ID: " + details.id,
    ...(details.space ? ["Space: " + details.space] : []),
    "URL: " + details.url,
  ].join(String.fromCharCode(10));
  actions.className = "note-bookmark-actions";
  actions.append(reader, browser, download);
  container.append(title, description, meta, actions);
};
