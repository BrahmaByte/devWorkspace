const calendarController = (() => {
  const root = document.querySelector('[data-view="calendar"]'),
    body = root.querySelector("#calendar-body"),
    form = root.querySelector("#calendar-form"),
    typeForm = root.querySelector("#calendar-type-form"),
    status = root.querySelector("#calendar-status"),
    dialog = root.querySelector("#calendar-entry-dialog");
  const dateKey = (date) =>
    String(date.getFullYear()).padStart(4, "0") +
    "-" +
    String(date.getMonth() + 1).padStart(2, "0") +
    "-" +
    String(date.getDate()).padStart(2, "0");
  const fromKey = (key) => new Date(key + "T12:00:00");
  const shift = (date, days) => {
    const next = new Date(date);
    next.setDate(next.getDate() + days);
    return next;
  };
  const field = (name) => form.elements.namedItem(name),
    typeField = (name) => typeForm.elements.namedItem(name);
  let selected = new Date(),
    view = ["day", "week", "month", "year"].includes(savedState.calendarView)
      ? savedState.calendarView
      : "week",
    state = { year: 0, entries: [], leaveTypes: [] },
    editing = "",
    editingType = "",
    pending = false,
    pendingDate = "",
    pendingAction = "",
    pendingRequestId,
    previousStart = "";
  const years = new Map(),
    loading = new Set();
  const message = (text, error = false) => {
    for (const target of [
      status,
      root.querySelector("#calendar-page-status"),
    ]) {
      target.textContent = text;
      target.dataset.error = String(error);
    }
  };
  const lock = (value) => {
    pending = value;
    root
      .querySelectorAll("form button,form input,form select,form textarea")
      .forEach((control) => (control.disabled = value));
    if (!value) unitChanged();
  };
  const request = (request) => {
    if (pending) return;
    pendingAction = request.type;
    lock(true);
    message(
      request.type.endsWith(".refresh") ? "Refreshing calendar…" : "Saving…",
    );
    pendingRequestId = createRequestId();
    vscode.postMessage({ ...request, requestId: pendingRequestId });
  };
  const overlaps = (entry, key) =>
    entry.startDate <= key && entry.endDate >= key;
  const entryLabel = (entry) =>
    entry.sourceId
      ? entry.title +
        " · " +
        (entry.startTime ? entry.startTime + "–" + entry.endTime : "All day")
      : entry.kind === "plan"
        ? entry.title + " · " + entry.startTime + "–" + entry.endTime
        : entry.title;
  const legacyColors = {
    blue: "#3378e6",
    teal: "#159d89",
    amber: "#d58a16",
    pink: "#d65b79",
  };
  const colorHex = (color) =>
    Object.hasOwn(legacyColors, color)
      ? legacyColors[color]
      : /^#[a-f0-9]{6}$/i.test(color)
        ? color
        : "#3378e6";
  const paint = (element, color) => {
    element.dataset.color = color;
    element.style.setProperty("--event-color", colorHex(color));
  };
  const entryButton = (
    entry,
    startTime = entry.startTime,
    endTime = entry.endTime,
  ) => {
    const element = document.createElement("button");
    element.type = "button";
    element.className = "calendar-event";
    paint(element, entryColor(entry));
    element.dataset.kind = entry.kind;
    element.textContent = entryLabel({ ...entry, startTime, endTime });
    element.title =
      entry.sourceId && entry.kind === "holiday"
        ? "View or remove holiday · " + entry.title
        : entryLabel(entry);
    element.setAttribute(
      "aria-label",
      entry.sourceId && entry.kind === "holiday"
        ? element.title
        : (entry.sourceId ? "View read-only " : "Edit ") + entryLabel(entry),
    );
    element.addEventListener("click", () =>
      entry.sourceId
        ? vscode.postMessage({
            type: "calendar.json.event",
            year: Number(entry.startDate.slice(0, 4)),
            id: entry.id,
          })
        : edit(entry),
    );
    return element;
  };
  const entryColor = (entry) =>
    entry.kind === "leave"
      ? state.leaveTypes.find((type) => type.id === entry.leaveTypeId)?.color ||
        entry.color
      : entry.color;
  /* @part editor */
  /* @part notice */
  const loadYear = (year) => {
    if (year < 1900 || year > 2100 || loading.has(year)) return;
    loading.add(year);
    vscode.postMessage({ type: "calendar.refresh", year });
  };
  const refresh = () => {
    const year = selected.getFullYear(),
      cached = years.get(year);
    if (cached && state !== cached) {
      state = cached;
      renderTypes();
    }
    if (!cached) {
      message("Loading calendar…");
      loadYear(year);
    } else message("");
    render();
  };
  const choose = (date) => {
    if (date.getFullYear() < 1900 || date.getFullYear() > 2100) return;
    selected = date;
    refresh();
    if (!editing && !pending) {
      field("startDate").value = field("endDate").value = dateKey(selected);
      previousStart = field("startDate").value;
      unitChanged();
    }
  };
  /* @part year */
  /* @part timeline */
  /* @part month */
  /* @part planner */
  /* @part forms */
  /* @part navigation */
  function receive(incoming) {
    if (
      incoming?.type === "calendar.invalidated" ||
      (incoming?.type === "shell.state" && incoming.page === "calendar")
    ) {
      years.clear();
      showWorkdayNotice();
      refresh();
      return;
    }
    const matchesPending =
      pending &&
      incoming.correlation?.requestId === pendingRequestId &&
      incoming.correlation?.requestType === pendingAction;
    if (
      incoming?.type === "calendar.error" ||
      (incoming?.type === "protocol.error" && pending)
    ) {
      if (incoming.correlation && !matchesPending) return;
      if (pending && !matchesPending) {
        // A failed background read may be retried without releasing the editor.
        if (incoming.type === "calendar.error") loading.clear();
        return;
      }
      pendingRequestId = undefined;
      loading.clear();
      lock(false);
      pendingDate = "";
      pendingAction = "";
      message(
        incoming.message || "Calendar request failed. Your draft is retained.",
        true,
      );
      render();
      return;
    }
    if (!["calendar.state", "calendar.saved"].includes(incoming?.type)) return;
    if (
      incoming.type === "calendar.saved" &&
      incoming.correlation &&
      !matchesPending
    )
      return;
    showWorkdayNotice(incoming.state.nextWorkday);
    loading.delete(incoming.state.year);
    if (incoming.type === "calendar.saved") years.clear();
    if (incoming.type === "calendar.saved" && matchesPending) {
      pendingRequestId = undefined;
      if (pendingDate) selected = fromKey(pendingDate);
      pendingDate = "";
      lock(false);
      if (
        pendingAction === "calendar.save" ||
        pendingAction === "calendar.delete"
      ) {
        reset();
        dialog.close();
      }
      if (pendingAction === "calendar.type.save") {
        editingType = "";
        typeForm.reset();
      }
      message(
        pendingAction.startsWith("calendar.json.")
          ? "Calendar updated."
          : "Saved locally.",
      );
      pendingAction = "";
    } else if (!pending && incoming.state.year === selected.getFullYear())
      message("");
    years.delete(incoming.state.year);
    years.set(incoming.state.year, incoming.state);
    if (years.size > 3) {
      const oldestOtherYear = [...years.keys()].find(
        (year) => year !== selected.getFullYear(),
      );
      years.delete(oldestOtherYear);
    }
    if (incoming.state.year === selected.getFullYear()) {
      state = incoming.state;
      renderTypes();
    } else if (incoming.type === "calendar.saved")
      loadYear(selected.getFullYear());
    render();
  }
  reset();
  return { receive };
})();
