const homeRow = (icon, title, detail, action, label) => {
  const row = button("", action),
    svg = createIcon(icon),
    copy = document.createElement("span"),
    strong = document.createElement("strong"),
    small = document.createElement("small");
  row.className = "home-row";
  row.setAttribute("aria-label", label);
  row.title = label;
  copy.className = "home-row-copy";
  strong.textContent = title;
  small.textContent = detail;
  copy.append(strong, small);
  row.replaceChildren(svg, copy);
  return row;
};
const homeEmpty = (container, message) => {
  const empty = document.createElement("p");
  empty.className = "home-empty";
  empty.textContent = message;
  container.append(empty);
};
const ensureUrlGroupCard = () => {
  let card = document.querySelector("#url-groups-card");
  if (card) return card;
  card = document.createElement("article");
  card.id = "url-groups-card";
  card.className = "dashboard-card url-groups-card";
  const header = document.createElement("div"),
    heading = document.createElement("h2"),
    toggle = iconButton("plus", "Add URL group", () => {
      urlGroupEditingId = undefined;
      form.reset();
      form.hidden = false;
      name.focus();
    }),
    form = document.createElement("form"),
    name = document.createElement("input"),
    urls = document.createElement("textarea"),
    actions = document.createElement("div"),
    save = iconButton("check", "Save URL group", () => {}),
    list = document.createElement("div");
  header.className = "dashboard-card-header";
  heading.textContent = "URL groups";
  header.append(heading, toggle);
  form.id = "url-group-form";
  form.className = "url-group-form";
  form.hidden = true;
  name.id = "url-group-name";
  urls.id = "url-group-urls";
  urls.maxLength = 40020;
  name.maxLength = 100;
  name.required = true;
  name.placeholder = "Group name";
  name.setAttribute("aria-label", "URL group name");
  urls.required = true;
  urls.rows = 3;
  urls.placeholder = "One HTTPS URL per line";
  urls.setAttribute("aria-label", "URLs, one per line");
  actions.className = "url-group-form-actions";
  save.type = "submit";
  save.classList.add("primary-icon-button");
  actions.append(
    save,
    iconButton("close", "Cancel URL group edit", () => {
      form.reset();
      form.hidden = true;
      urlGroupEditingId = undefined;
    }),
  );
  form.append(name, urls, actions);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const values = urls.value
      .split(/\r?\n/u)
      .map((value) => value.trim())
      .filter(Boolean);
    vscode.postMessage(
      urlGroupEditingId
        ? {
            type: "urls.update",
            id: urlGroupEditingId,
            name: name.value,
            urls: values,
          }
        : { type: "urls.create", name: name.value, urls: values },
    );
  });
  list.id = "url-group-list";
  list.className = "url-group-list";
  card.append(header, form, list);
  document.querySelector("[data-view=home] .dashboard-grid").append(card);
  initializeCardLayouts();
  return card;
};
const renderUrlGroups = (groups) => {
  ensureUrlGroupCard();
  const list = document.querySelector("#url-group-list");
  list.replaceChildren();
  if (!groups.length) {
    homeEmpty(list, "No URL groups yet.");
    return;
  }
  groups.forEach((group) => {
    const item = document.createElement("article"),
      summary = document.createElement("div"),
      name = document.createElement("button"),
      nameCopy = document.createElement("span"),
      count = document.createElement("span"),
      detail = document.createElement("div"),
      detailInner = document.createElement("div"),
      detailHeader = document.createElement("div"),
      actions = document.createElement("div"),
      launch = iconButton("external", "Open all URLs in " + group.name, () =>
        vscode.postMessage({ type: "urls.openAll", id: group.id }),
      ),
      remove = iconButton("trash", "Delete " + group.name, () =>
        vscode.postMessage({ type: "urls.delete", id: group.id }),
      ),
      links = document.createElement("div");
    item.className = "url-group";
    summary.className = "url-group-summary";
    name.type = "button";
    name.className = "url-group-name";
    nameCopy.className = "url-group-name-copy";
    nameCopy.textContent = group.name;
    name.title = "Open all URLs in " + group.name;
    name.setAttribute("aria-label", "Open all URLs in " + group.name);
    name.addEventListener("click", () =>
      vscode.postMessage({ type: "urls.openAll", id: group.id }),
    );
    count.className = "url-group-count";
    count.textContent =
      group.urls.length + " " + (group.urls.length === 1 ? "URL" : "URLs");
    name.append(nameCopy);
    summary.append(name, count);
    detail.className = "url-group-detail";
    detailInner.className = "url-group-detail-inner";
    detailHeader.className = "url-group-detail-header";
    actions.className = "url-group-actions";
    actions.append(launch, remove);
    summary.append(
      iconButton("edit", "Edit " + group.name, () => editUrlGroup(group)),
    );
    detailHeader.append(actions);
    links.className = "url-group-links";
    group.urls.forEach((url, index) => {
      const link = document.createElement("button"),
        icon = createIcon("link"),
        copy = document.createElement("span"),
        host = document.createElement("strong"),
        address = document.createElement("small");
      link.type = "button";
      link.className = "url-group-link";
      link.title = "Open " + url;
      link.setAttribute("aria-label", "Open " + url);
      copy.className = "url-group-link-copy";
      try {
        host.textContent = new URL(url).hostname;
      } catch {
        host.textContent = "Saved URL";
      }
      address.textContent = url;
      copy.append(host, address);
      link.append(icon, copy);
      link.addEventListener("click", () =>
        vscode.postMessage({ type: "urls.open", id: group.id, index }),
      );
      links.append(link);
    });
    detailInner.append(detailHeader, links);
    detail.append(detailInner);
    item.append(summary, detail);
    list.append(item);
  });
};
const renderDeveloperApps = (applications) => {
  const list = document.querySelector("#developer-app-list");
  list.replaceChildren();
  if (!applications.length) {
    homeEmpty(list, "No developer applications added yet.");
    return;
  }
  applications.forEach((application) => {
    const item = document.createElement("article"),
      mark = document.createElement("span"),
      markIcon = createIcon("app"),
      copy = document.createElement("div"),
      name = document.createElement("strong"),
      state = document.createElement("small"),
      actions = document.createElement("div"),
      running = application.status === "running",
      toggle = iconButton(
        running ? "stop" : "play",
        (running ? "Close " : "Launch ") + application.name,
        () =>
          vscode.postMessage({
            type: running ? "apps.close" : "apps.launch",
            id: application.id,
          }),
      ),
      remove = iconButton(
        "trash",
        "Remove " + application.name + " from dashboard",
        () => vscode.postMessage({ type: "apps.delete", id: application.id }),
      );
    item.className = "developer-app";
    mark.className = "developer-app-mark";
    mark.append(markIcon);
    if (
      typeof application.iconDataUrl === "string" &&
      application.iconDataUrl.startsWith("data:image/png;base64,")
    ) {
      const image = document.createElement("img");
      image.src = application.iconDataUrl;
      image.alt = application.name + " icon";
      image.className = "developer-app-icon";
      image.addEventListener("error", () => {
        image.remove();
        markIcon.removeAttribute("hidden");
      });
      markIcon.setAttribute("hidden", "");
      mark.append(image);
    }
    copy.className = "developer-app-copy";
    name.textContent = application.name;
    state.className = "developer-app-status";
    state.dataset.state = application.status;
    state.textContent = running ? "Running" : "Stopped";
    if (application.lastLaunchedAt && !running)
      state.title =
        "Last opened " + new Date(application.lastLaunchedAt).toLocaleString();
    copy.append(name, state);
    actions.className = "developer-app-actions";
    toggle.classList.toggle("primary-icon-button", !running);
    remove.disabled = running;
    toggle.disabled = running && application.canClose === false;
    if (toggle.disabled) {
      toggle.title =
        "Already running before dashboard launch; close from the application";
      toggle.setAttribute("aria-label", toggle.title);
    }
    actions.append(toggle, remove);
    item.append(mark, copy, actions);
    list.append(item);
  });
};
const renderHome = (state) => {
  notesController.renderStickies(state.stickyNotes || []);
  renderUrlGroups(state.urlGroups || []);
  renderDeveloperApps(state.developerApplications || []);
  renderRecentJira(
    state.recentJiraIssues || [],
    state.recentJiraMessage,
    state.recentJiraSprints || [],
  );
  renderCalendarCards(state);
};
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

document
  .querySelector("#developer-app-add")
  .addEventListener("click", () => vscode.postMessage({ type: "apps.browse" }));
