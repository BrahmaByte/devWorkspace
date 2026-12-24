const savedCardPixels = (value) =>
  typeof value === "string" && /^\d+(?:\.\d+)?px$/.test(value);

function syncHomeCardSpan(card, parent) {
  if (parent.dataset.layoutGroup !== "home") return;
  const height = card.getBoundingClientRect().height;
  if (height > 0) {
    // Matches 16px grid-auto-rows + 8px row-gap (24px per track) so shrunk cards free vertical space.
    card.style.gridRowEnd = `span ${Math.max(1, Math.ceil((height + 8) / 24))}`;
  }
  const savedWidth = savedCardPixels(card.style.width)
    ? parseFloat(card.style.width)
    : 0;
  const parentWidth = parent.getBoundingClientRect().width;
  if (savedWidth > 0 && parentWidth > 0) {
    const cols = Math.max(1, Math.floor(parentWidth / 360));
    const colWidth = parentWidth / cols;
    const span = Math.min(cols, Math.max(1, Math.round(savedWidth / colWidth)));
    card.style.gridColumnEnd = span > 1 ? `span ${span}` : "";
  } else {
    card.style.gridColumnEnd = "";
  }
}

function persistCardOrder(parent) {
  const order = [...parent.querySelectorAll(":scope > .layout-card")].map(
    (card) => card.dataset.layoutId,
  );
  savedState.cardOrder = {
    ...savedState.cardOrder,
    [parent.dataset.layoutGroup]: order,
  };
  vscode.setState(savedState);
}

function addCardGrip(card, parent) {
  const header = card.querySelector(
    ":scope > .dashboard-card-header, :scope > .settings-category-header, :scope > h2, .notes-browser-title",
  );
  if (!header) return;
  header.classList.add("layout-card-header");
  if (header.matches("h2") && !header.children.length) {
    const title = document.createElement("span");
    title.textContent = header.textContent;
    header.replaceChildren(title);
  }
  const hint = "Rearrange card by dragging or using the arrow keys";
  const grip = iconButton("grip", hint, () => {});
  grip.classList.add("layout-drag-handle");
  grip.draggable = true;
  grip.addEventListener("dragstart", (event) => {
    event.stopPropagation();
    card.classList.add("dragging");
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", card.dataset.layoutId);
  });
  grip.addEventListener("dragend", () => {
    card.classList.remove("dragging");
    persistCardOrder(parent);
  });
  grip.addEventListener("keydown", (event) => {
    const backward = event.key === "ArrowUp" || event.key === "ArrowLeft";
    const forward = event.key === "ArrowDown" || event.key === "ArrowRight";
    if (!backward && !forward) return;
    event.preventDefault();
    const sibling = backward ? card.previousElementSibling : card.nextElementSibling;
    if (!sibling?.classList.contains("layout-card")) return;
    parent.insertBefore(card, backward ? sibling : sibling.nextSibling);
    persistCardOrder(parent);
    grip.focus();
  });
  header.append(grip);
}

function enableCardReordering(parent) {
  parent.addEventListener("dragover", (event) => {
    const dragging = parent.querySelector(":scope > .layout-card.dragging");
    const target = event.target instanceof Element
      ? event.target.closest(".layout-card")
      : undefined;
    if (!dragging || !target || target === dragging || target.parentElement !== parent) return;
    event.preventDefault();
    const box = target.getBoundingClientRect();
    const sameRow = Math.abs(event.clientY - (box.top + box.height / 2)) <= box.height / 2;
    const after = sameRow
      ? event.clientX > box.left + box.width / 2
      : event.clientY > box.top + box.height / 2;
    parent.insertBefore(dragging, after ? target.nextSibling : target);
  });
  parent.addEventListener("drop", (event) => {
    if (!parent.querySelector(":scope > .layout-card.dragging")) return;
    event.preventDefault();
    persistCardOrder(parent);
  });
}

function rememberCardSize(card, key, home) {
  card.addEventListener("pointerdown", (event) => {
    const box = card.getBoundingClientRect();
    if (event.button !== 0 || event.clientX < box.right - 20 || event.clientY < box.bottom - 20) return;
    const { width, height } = card.style;
    window.addEventListener("pointerup", () => {
      const resizedWidth = card.style.width;
      const resizedHeight = card.style.height;
      if (width === resizedWidth && height === resizedHeight) return;
      if (home && savedCardPixels(resizedHeight)) {
        card.style.setProperty("--saved-card-height", resizedHeight);
        card.style.removeProperty("height");
      }
      if (home) syncHomeCardSpan(card, card.parentElement);
      savedState.cardLayouts = {
        ...savedState.cardLayouts,
        [key]: {
          width: resizedWidth,
          height: home ? card.style.getPropertyValue("--saved-card-height") : resizedHeight,
        },
      };
      vscode.setState(savedState);
    }, { once: true });
  });
}

function initializeCardLayouts() {
  for (const parent of document.querySelectorAll("[data-layout-group]")) {
    const cards = [...parent.querySelectorAll(":scope > :is([data-layout-id], article[id])")];
    const pending = cards.filter((card) => !card.classList.contains("layout-card"));
    if (!pending.length) continue;
    if (pending.length === cards.length) enableCardReordering(parent);
    for (const card of pending) {
      const key = card.dataset.layoutId || card.id;
      const home = parent.dataset.layoutGroup === "home";
      const layouts = savedState.cardLayouts;
      const saved = layouts?.[key] ?? layouts?.[card.dataset.legacyLayoutId];
      card.dataset.layoutId = key;
      card.classList.add("layout-card");
      if (savedCardPixels(saved?.width)) card.style.width = saved.width;
      if (savedCardPixels(saved?.height)) {
        if (home) card.style.setProperty("--saved-card-height", saved.height);
        else card.style.height = saved.height;
      }
      addCardGrip(card, parent);
      rememberCardSize(card, key, home);
      if (home) {
        syncHomeCardSpan(card, parent);
        if (typeof window.ResizeObserver === "function") {
          const observer = new window.ResizeObserver(() =>
            syncHomeCardSpan(card, parent),
          );
          observer.observe(card);
          observer.observe(parent);
        }
      }
    }
    const orders = savedState.cardOrder;
    const order = orders?.[parent.dataset.layoutGroup] ?? orders?.[parent.dataset.legacyLayoutGroup];
    if (!Array.isArray(order)) continue;
    // Older versions wrote DOM-position keys. Resolve those aliases before restoring order.
    const ordered = new Set();
    for (const key of order) {
      const card = cards.find((item) =>
        item.dataset.layoutId === key || item.dataset.legacyLayoutId === key,
      );
      if (card) {
        ordered.add(card);
        parent.append(card);
      }
    }
    for (const card of cards) if (!ordered.has(card)) parent.append(card);
  }
}
