const renderMonth = (entries, year) => {
  const grid = document.createElement("div");
  grid.className = "calendar-month-board";
  ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].forEach((label) => {
    const heading = document.createElement("div");
    heading.className = "calendar-day-head";
    heading.textContent = label;
    grid.append(heading);
  });
  const first = new Date(year, selected.getMonth(), 1, 12),
    start = shift(first, -((first.getDay() + 6) % 7));
  for (let i = 0; i < 42; i++) {
    const date = shift(start, i),
      cell = document.createElement("div"),
      button = document.createElement("button");
    cell.className =
      "calendar-month-cell" +
      (date.getMonth() !== selected.getMonth() ? " outside" : "");
    button.type = "button";
    button.textContent = String(date.getDate());
    button.title = date.toLocaleDateString();
    button.setAttribute("aria-label", button.title);
    button.addEventListener("click", () => openEntry(date));
    cell.append(button);
    cell.addEventListener("click", (event) => {
      if (event.target === cell) openEntry(date);
    });
    entries
      .filter((entry) => overlaps(entry, dateKey(date)))
      .forEach((entry) => cell.append(entryButton(entry)));
    grid.append(cell);
    if (!years.has(date.getFullYear())) loadYear(date.getFullYear());
  }
  body.replaceChildren(grid);
};
