const renderYear = (entries, year) => {
  const grid = document.createElement("div");
  grid.className = "calendar-year";
  for (let month = 0; month < 12; month++) {
    const article = document.createElement("section"),
      heading = document.createElement("h3"),
      days = document.createElement("div");
    article.className = "calendar-month";
    article.classList.toggle(
      "calendar-current-month",
      month === selected.getMonth(),
    );
    heading.textContent = new Date(year, month, 1).toLocaleDateString(
      undefined,
      { month: "long" },
    );
    days.className = "calendar-month-grid";
    ["M", "T", "W", "T", "F", "S", "S"].forEach((label) => {
      const span = document.createElement("span");
      span.textContent = label;
      days.append(span);
    });
    const offset = (new Date(year, month, 1).getDay() + 6) % 7;
    for (let n = 0; n < offset; n++)
      days.append(document.createElement("span"));
    for (let day = 1; day <= new Date(year, month + 1, 0).getDate(); day++) {
      const date = new Date(year, month, day, 12),
        dayKey = dateKey(date),
        items = entries.filter((entry) => overlaps(entry, dayKey)),
        button = document.createElement("button");
      button.type = "button";
      button.textContent = String(day);
      button.title =
        date.toLocaleDateString() +
        (items.length
          ? " · " + items.slice(0, 5).map(entryLabel).join("; ")
          : "");
      button.setAttribute("aria-label", button.title);
      if (items.length) {
        const colors = [
          ...new Set(items.map((entry) => colorHex(entryColor(entry)))),
        ];
        paint(button, colors[0]);
        button.classList.toggle("has-entry", true);
        button.dataset.holiday = String(
          items.some((entry) => entry.kind === "holiday"),
        );
        if (colors.length > 1)
          button.style.background =
            "linear-gradient(135deg," +
            colors
              .map(
                (color) => "color-mix(in srgb," + color + " 35%,var(--panel))",
              )
              .map(
                (color, index) =>
                  color +
                  " " +
                  (index * 100) / colors.length +
                  "%," +
                  color +
                  " " +
                  ((index + 1) * 100) / colors.length +
                  "%",
              )
              .join(",") +
            ")";
      }
      button.classList.toggle("today", dayKey === dateKey(new Date()));
      button.addEventListener("click", () => openEntry(date));
      days.append(button);
    }
    const monthEntries = entries.filter(
        (entry) =>
          entry.startDate <= dateKey(new Date(year, month + 1, 0, 12)) &&
          entry.endDate >= dateKey(new Date(year, month, 1, 12)),
      ),
      agenda = document.createElement("div");
    agenda.className = "calendar-year-agenda";
    monthEntries
      .slice(0, 3)
      .forEach((entry) => agenda.append(entryButton(entry)));
    if (monthEntries.length > 3) {
      const more = document.createElement("button");
      more.type = "button";
      more.textContent = "View " + (monthEntries.length - 3) + " more";
      more.title = "Show all entries for " + heading.textContent;
      more.addEventListener("click", () => {
        view = "month";
        savedState.calendarView = view;
        vscode.setState(savedState);
        choose(new Date(year, month, 1, 12));
      });
      agenda.append(more);
    }
    article.append(heading, days, agenda);
    grid.append(article);
  }
  body.replaceChildren(grid);
};
