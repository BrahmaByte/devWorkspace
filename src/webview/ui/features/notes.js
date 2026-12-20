const noteId = document.querySelector("#note-id"),
  noteTitle = document.querySelector("#note-title"),
  noteContent = document.querySelector("#note-content"),
  noteSearch = document.querySelector("#note-search"),
  noteList = document.querySelector("#note-list"),
  noteCount = document.querySelector("#note-count"),
  editorMeta = document.querySelector("#editor-meta"),
  stickyList = document.querySelector("#sticky-list"),
  stickyDialog = document.querySelector("#sticky-dialog"),
  stickyId = document.querySelector("#sticky-id"),
  stickyContent = document.querySelector("#sticky-content"),
  stickyColor = document
    .querySelector("#sticky-form")
    .elements.namedItem("stickyColor");
let currentNotes = [],
  selectedNote,
  pendingBookmarkedNoteId,
  activeFilter = "all",
  autosaveTimer,
  creatingNote = false,
  creatingSnapshot;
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
      requestFocusReader(details.id, note.title, note.id),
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
  actions.append(reader, browser);
  container.append(title, description, meta, actions);
};
const pendingSaves = new Map();
const submitEdit = (id, expected, edit) => {
  pendingSaves.set(id, { edit });
  vscode.postMessage({ type: "notes.update", id, expected, ...edit });
};
const saveExisting = () => {
  const id = noteId.value;
  if (!id || !noteTitle.value.trim()) return;
  const edit = { title: noteTitle.value, content: noteContent.value };
  const pending = pendingSaves.get(id);
  if (pending) {
    pending.next = edit;
    return;
  }
  submitEdit(id, selectedNote.updatedAt, edit);
};
const createDraft = () => {
  if (!creatingNote && !noteId.value && noteTitle.value.trim()) {
    creatingNote = true;
    creatingSnapshot = { title: noteTitle.value, content: noteContent.value };
    vscode.postMessage({ type: "notes.create", ...creatingSnapshot });
  }
};
const flushAutosave = () => {
  if (autosaveTimer) {
    window.clearTimeout(autosaveTimer);
    autosaveTimer = undefined;
    noteId.value ? saveExisting() : createDraft();
  }
};
const clearEditor = () => {
  window.clearTimeout(autosaveTimer);
  autosaveTimer = undefined;
  creatingNote = false;
  creatingSnapshot = undefined;
  selectedNote = undefined;
  noteId.value = "";
  noteTitle.value = "";
  noteContent.value = "";
  editorMeta.textContent = "New note";
  renderNoteBookmark();
};
const selectNote = (note) => {
  flushAutosave();
  selectedNote = note;
  noteId.value = note.id;
  noteTitle.value = note.title;
  noteContent.value = note.content;
  editorMeta.textContent = new Date(note.updatedAt).toLocaleString();
  renderNoteBookmark(note);
  renderNotes(currentNotes);
};
const scheduleAutosave = () => {
  window.clearTimeout(autosaveTimer);
  renderNoteBookmark(noteId.value ? { content: noteContent.value } : undefined);
  if (!noteTitle.value.trim()) return;
  status.textContent = "Saving…";
  autosaveTimer = window.setTimeout(() => {
    autosaveTimer = undefined;
    noteId.value ? saveExisting() : createDraft();
  }, 650);
};
const renderNotes = (notes) => {
  noteList.replaceChildren();
  noteCount.textContent = String(notes.length);
  const visible =
    activeFilter === "pinned"
      ? notes.filter((note) => note.isPinned)
      : activeFilter === "archived"
        ? notes.filter((note) => note.isArchived)
        : notes.filter((note) => !note.isArchived);
  if (visible.length === 0) {
    const empty = document.createElement("p");
    empty.className = "empty";
    empty.textContent = "No notes found.";
    noteList.append(empty);
    return;
  }
  visible.forEach((note) => {
    const row = button("", () => selectNote(note));
    row.className = "note-row";
    row.title = "Open " + note.title;
    if (selectedNote?.id === note.id) row.classList.add("active");
    const heading = document.createElement("span");
    heading.className = "note-row-title";
    heading.textContent = (note.isPinned ? "● " : "") + note.title;
    const preview = document.createElement("span");
    preview.className = "note-row-preview";
    preview.textContent =
      new Date(note.updatedAt).toLocaleDateString() +
      "  " +
      note.content.replace(/\s+/g, " ");
    row.replaceChildren(heading, preview);
    noteList.append(row);
  });
};
let stickyVersion;
const openSticky = (note) => {
  stickyVersion = note?.updatedAt;
  stickyId.value = note?.id || "";
  stickyContent.value = note?.content || "";
  stickyColor.value = note?.color || "yellow";
  stickyDialog.querySelector(".sticky-dialog").dataset.color =
    stickyColor.value;
  document.querySelector("#sticky-delete").hidden = !note;
  stickyDialog.showModal();
  stickyContent.focus();
};
const renderStickies = (notes) => {
  stickyList.replaceChildren();
  if (notes.length === 0) {
    const empty = document.createElement("p");
    empty.className = "empty";
    empty.textContent = "No sticky notes yet.";
    stickyList.append(empty);
    return;
  }
  notes.forEach((note) => {
    const article = button("", () => openSticky(note));
    article.className = "sticky";
    article.dataset.color = note.color;
    article.title = "Open sticky note";
    article.setAttribute("aria-label", article.title);
    const content = document.createElement("p");
    content.textContent = note.content;
    article.replaceChildren(content);
    stickyList.append(article);
  });
};
function receiveNotes(message) {
  if (
    message?.type === "notes.created" &&
    typeof message.id === "string" &&
    creatingNote
  ) {
    creatingNote = false;
    if (!noteId.value && !selectedNote) {
      noteId.value = message.id;
      selectedNote = {
        id: message.id,
        updatedAt: message.updatedAt,
        ...creatingSnapshot,
      };
      status.textContent = "Saved locally";
    }
    creatingSnapshot = undefined;
    if (noteId.value === message.id) scheduleAutosave();
  } else if (message?.type === "notes.saveFailed") {
    pendingSaves.delete(message.id);
    showError();
  } else if (message?.type === "notes.saved") {
    const pending = pendingSaves.get(message.originalId);
    pendingSaves.delete(message.originalId);
    if (pending && noteId.value === message.originalId) {
      noteId.value = message.id;
      selectedNote = {
        ...pending.edit,
        id: message.id,
        updatedAt: message.updatedAt,
      };
    }
    if (pending?.next) submitEdit(message.id, message.updatedAt, pending.next);
  } else if (
    message?.type === "notes.state" &&
    Array.isArray(message.notes) &&
    Array.isArray(message.stickyNotes)
  ) {
    currentNotes = message.notes;
    noteSearch.value = typeof message.query === "string" ? message.query : "";
    if (pendingBookmarkedNoteId) {
      const bookmarked = currentNotes.find(
        (note) => note.id === pendingBookmarkedNoteId,
      );
      pendingBookmarkedNoteId = undefined;
      if (bookmarked) selectNote(bookmarked);
    } else if (
      selectedNote &&
      !pendingSaves.has(selectedNote.id) &&
      !autosaveTimer &&
      noteTitle.value === selectedNote.title &&
      noteContent.value === selectedNote.content
    ) {
      const latest = currentNotes.find((note) => note.id === selectedNote.id);
      if (latest && latest.updatedAt !== selectedNote.updatedAt)
        selectNote(latest);
      else if (!latest && !message.query) clearEditor();
    }
    renderNotes(currentNotes);
    renderStickies(message.stickyNotes);
    if (
      !autosaveTimer &&
      !creatingNote &&
      !pendingSaves.size &&
      (!selectedNote ||
        (noteTitle.value === selectedNote.title &&
          noteContent.value === selectedNote.content))
    ) {
      status.textContent = "Saved locally";
      status.dataset.error = "false";
    }
  }
}
document.querySelectorAll("[data-filter]").forEach((element) =>
  element.addEventListener("click", () => {
    activeFilter = element.dataset.filter;
    document
      .querySelectorAll("[data-filter]")
      .forEach((folder) =>
        folder.classList.toggle("active", folder === element),
      );
    renderNotes(currentNotes);
  }),
);
document.querySelector("#note-form").addEventListener("submit", (event) => {
  event.preventDefault();
  window.clearTimeout(autosaveTimer);
  autosaveTimer = undefined;
  noteId.value ? saveExisting() : createDraft();
});
noteTitle.addEventListener("input", scheduleAutosave);
noteContent.addEventListener("input", scheduleAutosave);
document.querySelector("#note-new").addEventListener("click", () => {
  flushAutosave();
  clearEditor();
  noteTitle.focus();
});
document.querySelector("#note-delete").addEventListener("click", () => {
  if (selectedNote && !pendingSaves.has(selectedNote.id)) {
    vscode.postMessage({
      type: "notes.delete",
      expected: selectedNote.updatedAt,
      id: selectedNote.id,
    });
    clearEditor();
  }
});
noteSearch.addEventListener("input", () =>
  vscode.postMessage({ type: "notes.refresh", query: noteSearch.value }),
);
document
  .querySelector("#sticky-new")
  .addEventListener("click", () => openSticky());
document
  .querySelector("#sticky-close")
  .addEventListener("click", () => stickyDialog.close());
document.querySelector("#sticky-delete").addEventListener("click", () => {
  if (stickyId.value) {
    vscode.postMessage({
      type: "sticky.delete",
      expected: stickyVersion,
      id: stickyId.value,
    });
    stickyDialog.close();
  }
});
document.querySelector("#sticky-color").addEventListener("change", () => {
  stickyDialog.querySelector(".sticky-dialog").dataset.color =
    stickyColor.value;
});
document.querySelector("#sticky-form").addEventListener("submit", (event) => {
  event.preventDefault();
  vscode.postMessage(
    stickyId.value
      ? {
          type: "sticky.update",
          expected: stickyVersion,
          id: stickyId.value,
          content: stickyContent.value,
          color: stickyColor.value,
          sortOrder: 0,
        }
      : {
          type: "sticky.create",
          content: stickyContent.value,
          color: stickyColor.value,
          sortOrder: 0,
        },
  );
  stickyDialog.close();
});
