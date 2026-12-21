const renderCalendarCards = (state) => {
  const next = document.querySelector("#home-next-meeting"),
    today = document.querySelector("#home-today");
  next.replaceChildren();
  const openCalendar = () => {
    selectPage("calendar");
    vscode.postMessage({ type: "navigation.select", page: "calendar" });
  };
  for (const entry of state.meetings || []) {
    const body = document.createElement("div"),
      time = document.createElement("div"),
      title = document.createElement("strong"),
      meta = document.createElement("dl");
    body.className = "meeting-card-body";
    time.className = "meeting-time";
    time.textContent =
      (entry.inProgress ? "In progress · " : "Up next · ") + entry.timeLabel;
    title.className = "meeting-title";
    title.textContent = entry.title;
    meta.className = "meeting-meta";
    [
      ["Organizer", entry.organizer || "Not provided"],
      [
        "Attendees",
        Array.isArray(entry.attendees) && entry.attendees.length
          ? entry.attendees.join(", ")
          : "Not provided",
      ],
    ].forEach(([label, value]) => {
      const row = document.createElement("div"),
        term = document.createElement("dt"),
        detail = document.createElement("dd");
      term.textContent = label;
      detail.textContent = value;
      row.append(term, detail);
      meta.append(row);
    });
    const action = button(
        "",
        entry.canJoin
          ? () =>
              vscode.postMessage({
                type: "calendar.json.open",
                id: entry.id,
                year: Number(entry.startDate.slice(0, 4)),
              })
          : openCalendar,
      ),
      actionIcon = createIcon(entry.canJoin ? "video" : "calendar"),
      actionText = document.createElement("span");
    action.className = "meeting-action";
    action.title = entry.canJoin
      ? "Join Teams or Zoom meeting"
      : "View meeting in Calendar";
    action.setAttribute("aria-label", action.title);
    actionText.textContent = entry.canJoin
      ? "Join meeting"
      : "View in Calendar";
    action.append(actionIcon, actionText);
    body.append(time, title, meta, action);
    next.append(body);
  }
  if (!state.meetings?.length) homeEmpty(next, "No more meetings today.");
  if (!state.todaySchedule) return;
  today.replaceChildren();
  const schedule = Array.isArray(state.todaySchedule)
    ? state.todaySchedule
    : [];
  if (!schedule.length) homeEmpty(today, "Nothing scheduled today.");
  else {
    const timeline = document.createElement("div");
    timeline.className = "schedule-timeline";
    schedule.forEach((entry) => {
      const row = button(
          "",
          entry.sourceId
            ? () =>
                vscode.postMessage({
                  type: "calendar.json.event",
                  id: entry.id,
                  year: Number(entry.startDate.slice(0, 4)),
                })
            : openCalendar,
        ),
        time = document.createElement("span"),
        track = document.createElement("span"),
        copy = document.createElement("span"),
        title = document.createElement("strong"),
        detail = document.createElement("small");
      row.className = "schedule-item";
      row.title =
        "View " + entry.title + (entry.sourceId ? " details" : " in Calendar");
      if (entry.conflict === true) {
        row.dataset.conflict = "true";
        row.title += " · Overlapping meeting";
      }
      row.setAttribute("aria-label", row.title);
      row.style.setProperty(
        "--schedule-color",
        entry.color?.startsWith("#") ? entry.color : "var(--accent)",
      );
      time.className = "schedule-time";
      time.textContent = entry.startTime || "All day";
      const duration = document.createElement("span");
      duration.textContent = entry.duration || "";
      time.append(duration);
      track.className = "schedule-track";
      copy.className = "schedule-copy";
      title.textContent = entry.title;
      detail.textContent = "Platform: " + (entry.platform || "Calendar");
      copy.append(title, detail);
      if (entry.conflict === true) {
        const badge = document.createElement("span");
        badge.className = "schedule-conflict";
        badge.textContent = "Overlapping meeting";
        copy.append(badge);
      }
      row.append(time, track, copy);
      timeline.append(row);
    });
    today.append(timeline);
  }
};
