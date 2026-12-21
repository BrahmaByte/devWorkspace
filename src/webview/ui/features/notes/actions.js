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
