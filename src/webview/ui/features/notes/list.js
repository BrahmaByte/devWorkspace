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
