const notesController = (() => {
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
    lastSelectedBookmarkId,
    activeFilter = "all",
    autosaveTimer,
    activeCreateId;
  /* @part bookmarks */
  /* @part editor */
  /* @part list */
  /* @part stickies */
  /* @part messages */
  /* @part actions */

  function selectPendingBookmark() {
    if (!pendingBookmarkedNoteId) return false;
    const bookmark = currentNotes.find((note) => note.id === pendingBookmarkedNoteId);
    if (!bookmark) return false;
    pendingBookmarkedNoteId = undefined;
    lastSelectedBookmarkId = bookmark.id;
    selectNote(bookmark);
    return true;
  }

  return {
    flushAutosave,
    renderStickies,
    receive: receiveNotes,
    openById(id) {
      const note = currentNotes.find((item) => item.id === id);
      if (note) selectNote(note);
    },
    expectBookmark(id) {
      if (id === lastSelectedBookmarkId) return;
      pendingBookmarkedNoteId = id;
      selectPendingBookmark();
    },
  };
})();
