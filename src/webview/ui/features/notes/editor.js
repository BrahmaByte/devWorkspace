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
