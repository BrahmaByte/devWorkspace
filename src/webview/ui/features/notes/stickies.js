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
