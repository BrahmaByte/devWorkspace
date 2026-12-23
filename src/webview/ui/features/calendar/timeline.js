const renderTimeline = (target, dates, entries, day) => {
  const scroll = document.createElement("div"),
    grid = document.createElement("div");
  scroll.className = "calendar-scroll";
  grid.className = "calendar-days" + (day ? " day" : "");
  const blank = document.createElement("div");
  blank.className = "calendar-day-head";
  grid.append(blank);
  dates.forEach((date) => {
    const heading = document.createElement("button");
    heading.type = "button";
    heading.className = "calendar-day-head";
    heading.textContent = date.toLocaleDateString(undefined, {
      weekday: "short",
      day: "numeric",
    });
    heading.title = "Show day";
    heading.addEventListener("click", () => {
      view = "day";
      savedState.calendarView = view;
      vscode.setState(savedState);
      choose(date);
    });
    grid.append(heading);
  });
  const allLabel = document.createElement("div");
  allLabel.className = "calendar-all-day";
  allLabel.textContent = "All day";
  grid.append(allLabel);
  dates.forEach((date) => {
    const row = document.createElement("div");
    row.className = "calendar-all-day";
    row.addEventListener("click", (event) => {
      if (event.target === row) openEntry(date);
    });
    const add = iconButton(
      "plus",
      "Add entry on " + date.toLocaleDateString(),
      () => openEntry(date),
    );
    add.className = "calendar-all-day-add";
    row.append(add);
    entries
      .filter((entry) => !entry.startTime && overlaps(entry, dateKey(date)))
      .forEach((entry) => row.append(entryButton(entry)));
    grid.append(row);
  });
  const hours = document.createElement("div");
  hours.className = "calendar-hours";
  for (let hour = 0; hour < 24; hour++) {
    const label = document.createElement("span");
    label.style.top = hour * 48 + "px";
    label.textContent = String(hour).padStart(2, "0") + ":00";
    hours.append(label);
  }
  grid.append(hours);
  dates.forEach((date) => {
    const column = document.createElement("div");
    column.className = "calendar-timeline";
    for (let hour = 0; hour < 24; hour++) {
      const slot = document.createElement("button"),
        time = String(hour).padStart(2, "0") + ":00";
      slot.type = "button";
      slot.className = "calendar-slot";
      slot.style.top = hour * 48 + "px";
      slot.title = "Add entry · " + date.toLocaleDateString() + " " + time;
      slot.setAttribute("aria-label", slot.title);
      slot.addEventListener("click", () => openEntry(date, time));
      column.append(slot);
    }
    if (dateKey(date) === dateKey(new Date())) {
      column.classList.toggle("calendar-today-column", true);
      const now = document.createElement("div");
      now.className = "calendar-now";
      const clock = new Date();
      now.style.top = (clock.getHours() * 60 + clock.getMinutes()) * 0.8 + "px";
      column.append(now);
    }
    const minutes = (time) =>
        Number(time.slice(0, 2)) * 60 + Number(time.slice(3)),
      key = dateKey(date),
      items = entries
        .filter((entry) => !!entry.startTime && overlaps(entry, key))
        .map((entry) => ({
          entry,
          startTime: entry.startDate === key ? entry.startTime : "00:00",
          endTime: entry.endDate === key ? entry.endTime : "24:00",
        }))
        .sort((a, b) => a.startTime.localeCompare(b.startTime));
    const clusters = [];
    let cluster = [],
      until = 0;
    items.forEach((entry) => {
      if (cluster.length && minutes(entry.startTime) >= until) {
        clusters.push(cluster);
        cluster = [];
        until = 0;
      }
      cluster.push(entry);
      until = Math.max(
        until,
        minutes(entry.endTime),
        minutes(entry.startTime) + 25,
      );
    });
    if (cluster.length) clusters.push(cluster);
    clusters.forEach((group) => {
      const ends = [],
        lanes = group.map((entry) => {
          let lane = ends.findIndex((end) => end <= minutes(entry.startTime));
          if (lane < 0) lane = ends.length;
          ends[lane] = Math.max(
            minutes(entry.endTime),
            minutes(entry.startTime) + 25,
          );
          return lane;
        });
      group.forEach(({ entry, startTime, endTime }, index) => {
        const button = entryButton(entry, startTime, endTime);
        button.style.top = minutes(startTime) * 0.8 + "px";
        button.style.height =
          Math.min(
            1440 - minutes(startTime),
            Math.max(25, minutes(endTime) - minutes(startTime)),
          ) *
            0.8 +
          "px";
        button.style.left = (lanes[index] * 100) / ends.length + "%";
        button.style.width = 100 / ends.length + "%";
        column.append(button);
      });
    });
    grid.append(column);
  });
  scroll.append(grid);
  target.replaceChildren(scroll);
  scroll.scrollTop = 8 * 48;
  dates.forEach((date) => {
    if (!years.has(date.getFullYear())) loadYear(date.getFullYear());
  });
};
