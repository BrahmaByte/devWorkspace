root.querySelectorAll("[data-calendar-view]").forEach((button) =>
  button.addEventListener("click", () => {
    view = button.dataset.calendarView;
    savedState.calendarView = view;
    vscode.setState(savedState);
    render();
  }),
);
root
  .querySelector("#calendar-prev")
  .addEventListener("click", () =>
    choose(
      view === "year"
        ? new Date(selected.getFullYear() - 1, selected.getMonth(), 1, 12)
        : view === "month"
          ? new Date(selected.getFullYear(), selected.getMonth() - 1, 1, 12)
          : shift(selected, view === "week" ? -7 : -1),
    ),
  );
root
  .querySelector("#calendar-next")
  .addEventListener("click", () =>
    choose(
      view === "year"
        ? new Date(selected.getFullYear() + 1, selected.getMonth(), 1, 12)
        : view === "month"
          ? new Date(selected.getFullYear(), selected.getMonth() + 1, 1, 12)
          : shift(selected, view === "week" ? 7 : 1),
    ),
  );
root
  .querySelector("#calendar-today")
  .addEventListener("click", () => choose(new Date()));
const visibleTypes = { plan: true, event: true, holiday: true, leave: true },
  filters = document.createElement("div");
filters.className = "calendar-type-filters";
for (const [kind, label] of [
  ["plan", "Plans"],
  ["event", "Meetings"],
  ["holiday", "Holidays"],
  ["leave", "Leave"],
]) {
  const wrapper = document.createElement("label"),
    check = document.createElement("input"),
    copy = document.createElement("span");
  check.type = "checkbox";
  check.checked = true;
  check.setAttribute("aria-label", "Show " + label);
  check.addEventListener("change", () => {
    visibleTypes[kind] = check.checked;
    render();
  });
  copy.textContent = label;
  wrapper.append(check, copy);
  filters.append(wrapper);
}
root.querySelector("#calendar-filter-panel").append(filters);
const filterMenu = root.querySelector("#calendar-filter-menu");
window.addEventListener("click", (event) => {
  if (filterMenu.open && !filterMenu.contains(event.target))
    filterMenu.open = false;
});
filterMenu.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && filterMenu.open) {
    event.preventDefault();
    filterMenu.open = false;
    filterMenu.querySelector("summary").focus();
  }
});
root.querySelector("#calendar-source-select").addEventListener("change", () => {
  root.querySelector("#calendar-source-refresh").disabled =
    !root.querySelector("#calendar-source-select").value || pending;
  render();
});
root.querySelector("#calendar-source-refresh").addEventListener("click", () => {
  const id = root.querySelector("#calendar-source-select").value;
  if (!id) {
    message("Choose a calendar source first.", true);
    return;
  }
  request({ type: "calendar.json.refresh", id, year: selected.getFullYear() });
});
