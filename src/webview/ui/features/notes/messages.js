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
