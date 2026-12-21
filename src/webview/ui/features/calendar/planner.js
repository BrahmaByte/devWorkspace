const render = () => {
  const sourceSelect = root.querySelector("#calendar-source-select"),
    sourceId = sourceSelect.value;
  sourceSelect.replaceChildren();
  const placeholder = document.createElement("option");
  placeholder.value = "";
  placeholder.textContent = "All sources";
  sourceSelect.append(placeholder);
  for (const source of state.sources || []) {
    const option = document.createElement("option");
    option.value = source.id;
    option.textContent =
      source.name +
      (source.error
        ? " · Needs refresh"
        : source.format === "json"
          ? " · JSON"
          : source.loadedYear
            ? " · " + source.loadedYear
            : " · Not loaded");
    sourceSelect.append(option);
  }
  if ((state.sources || []).some((source) => source.id === sourceId))
    sourceSelect.value = sourceId;
  sourceSelect.disabled = false;
  root.querySelector("#calendar-source-refresh").disabled =
    !sourceSelect.value || pending;

  const year = selected.getFullYear(),
    allEntries = [
      ...new Map(
        [...years.values()]
          .flatMap((value) => value.entries)
          .map((entry) => [entry.id, entry]),
      ).values(),
    ],
    entries = allEntries.filter(
      (entry) =>
        visibleTypes[entry.kind] && (!sourceId || entry.sourceId === sourceId),
    );
  body.replaceChildren();
  root.querySelector("#calendar-period").textContent =
    selected.toLocaleDateString(undefined, { month: "long", year: "numeric" });
  root
    .querySelectorAll("[data-calendar-view]")
    .forEach((button) =>
      button.setAttribute(
        "aria-pressed",
        String(button.dataset.calendarView === view),
      ),
    );
  if (view === "year")
    root.querySelector("#calendar-period").textContent = String(year);
  if (view === "year") renderYear(entries, year);
  else if (view === "month") renderMonth(entries, year);
  else {
    const start =
      view === "week"
        ? shift(selected, -((selected.getDay() + 6) % 7))
        : selected;
    renderTimeline(
      body,
      Array.from({ length: view === "week" ? 7 : 1 }, (_, index) =>
        shift(start, index),
      ),
      entries,
      view === "day",
    );
  }
  const totals = root.querySelector("#calendar-totals"),
    balanceMessage = root.querySelector("#calendar-balances-empty"),
    balanceState = years.get(year);
  totals.replaceChildren();
  root.querySelector("#calendar-totals-heading").textContent =
    "Leave balances · " + year;
  balanceMessage.hidden = !!balanceState?.leaveTypes.length;
  balanceMessage.textContent = balanceState
    ? "Add a leave type in Leave manager."
    : loading.has(year)
      ? "Loading leave balances…"
      : "Leave balances unavailable.";
  if (!balanceState) return;
  const usedByType = new Map();
  for (const entry of balanceState.entries) {
    if (entry.kind === "leave" && entry.startDate.slice(0, 4) === String(year))
      usedByType.set(
        entry.leaveTypeId,
        (usedByType.get(entry.leaveTypeId) || 0) + entry.quantity,
      );
  }
  for (const type of balanceState.leaveTypes) {
    const used = usedByType.get(type.id) || 0,
      row = document.createElement("tr"),
      remaining =
        type.count === null ? null : Number((type.count - used).toFixed(4)),
      values = [
        type.name + " (" + type.unit + ")",
        type.count === null ? "Not set" : String(type.count),
        String(Number(used.toFixed(4))),
        remaining === null
          ? "—"
          : remaining < 0
            ? "Overbooked by " + Math.abs(remaining)
            : String(remaining),
      ];
    paint(row, type.color);
    values.forEach((value, index) => {
      const cell = document.createElement("td");
      cell.textContent = value;
      if (index === 3 && remaining !== null && remaining < 0)
        cell.className = "calendar-overbooked";
      row.append(cell);
    });
    totals.append(row);
  }
};
