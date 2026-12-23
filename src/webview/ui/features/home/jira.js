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
function recentJiraStatus(issue) {
  if (issue.statusCategory === "done") return "done";
  if (issue.statusCategory === "indeterminate") return "in_progress";
  if (issue.statusCategory === "new") return "todo";
  const status = issue.status.trim().toLowerCase();
  if (/^(done|closed|resolved|complete|completed)$/u.test(status))
    return "done";
  return /progress|review|development/u.test(status) ? "in_progress" : "todo";
}
function homeJiraLegend(label, attribute, entries) {
  const legend = document.createElement("ul");
  legend.className = "home-jira-legend";
  legend.setAttribute("aria-label", label);
  for (const [key, text] of entries) {
    const item = document.createElement("li");
    item.dataset[attribute] = key;
    item.textContent = text;
    legend.append(item);
  }
  return legend;
}
// Map local calendar time onto a five-day week. UTC arithmetic on the local
// fields keeps daylight-saving changes from adding or removing work hours.
function sprintWorkClock(timestamp) {
  const date = new Date(timestamp);
  const day = 86400000;
  const localDay = Date.UTC(
    date.getFullYear(),
    date.getMonth(),
    date.getDate(),
  );
  const weeks = Math.floor((localDay - Date.UTC(1970, 0, 5)) / (7 * day)); // Monday baseline
  const weekday = (date.getDay() + 6) % 7;
  const time =
    ((date.getHours() * 60 + date.getMinutes()) * 60 + date.getSeconds()) *
      1000 +
    date.getMilliseconds();
  return weeks * 5 * day + Math.min(weekday * day + time, 5 * day);
}
function renderHomeSprint(sprints) {
  if (!sprints.length) return;
  const byEnd = (a, b) =>
    (Date.parse(a.endDate) || Infinity) - (Date.parse(b.endDate) || Infinity);
  const sprint = [...sprints].sort(byEnd)[0];
  const section = document.createElement("section"),
    heading = document.createElement("div"),
    name = document.createElement("strong"),
    ending = document.createElement("time"),
    metrics = document.createElement("div");
  section.className = "home-sprint";
  heading.className = "home-sprint-heading";
  name.textContent = sprint.name;
  const now = Date.now(),
    start = Date.parse(sprint.startDate),
    end = Date.parse(sprint.endDate);
  if (Number.isFinite(end)) ending.dateTime = new Date(end).toISOString();
  ending.textContent = Number.isFinite(end)
    ? "Ends " +
      new Date(end).toLocaleString(undefined, {
        month: "short",
        day: "numeric",
        year: "numeric",
        hour: "numeric",
        minute: "2-digit",
      })
    : "End date unavailable";
  heading.append(name, ending);
  metrics.className = "home-sprint-metrics";
  const metric = (label, detail, value, max, tone) => {
    const wrapper = document.createElement("div"),
      caption = document.createElement("div"),
      name = document.createElement("strong"),
      reading = document.createElement("span"),
      bar = document.createElement("progress");
    wrapper.className = "home-sprint-metric";
    caption.className = "home-sprint-label";
    name.textContent = label;
    reading.textContent = detail;
    caption.append(name, reading);
    wrapper.append(caption);
    if (Number.isFinite(value) && max > 0) {
      bar.max = max;
      bar.value = Math.max(0, Math.min(value, max));
      bar.dataset.tone = tone;
      if (bar.value > 0) bar.dataset.pulse = "";
      bar.setAttribute("aria-label", label + " · " + detail);
      wrapper.append(bar);
    }
    metrics.append(wrapper);
  };
  const workStart = sprintWorkClock(start),
    workNow = sprintWorkClock(now),
    workEnd = sprintWorkClock(end);
  const total = workEnd - workStart,
    used = workNow - workStart;
  const daysLeft = Math.floor((workEnd - workNow) / 86400000);
  const timeLeft = !Number.isFinite(end)
    ? "Unavailable"
    : now >= end
      ? "Ended"
      : workEnd === workNow
        ? "0 work days left"
        : daysLeft === 0
          ? "Under 1 work day left"
          : daysLeft === 1
            ? "1 work day left"
            : daysLeft + " work days left";
  const elapsed = used / total;
  metric(
    "Sprint time",
    timeLeft,
    used,
    total,
    elapsed >= 0.85 ? "late" : elapsed >= 0.6 ? "soon" : "time",
  );
  const remaining = sprint.total - sprint.done;
  metric(
    sprint.partial ? "Sprint tasks" : "Assigned tasks",
    remaining + " of " + sprint.total + " left",
    sprint.done,
    sprint.total,
    "tasks",
  );
  section.append(heading, metrics);
  return section;
}
function renderRecentJira(issues, message, sprints = []) {
  const home = document.querySelector("#home-jira");
  home.replaceChildren();
  if (message) homeEmpty(home, message);
  if (!issues.length) {
    if (!message)
      homeEmpty(
        home,
        "No recent assigned Jira issues. Connect or sync Jira from Settings.",
      );
    return;
  }
  const sprint = renderHomeSprint(sprints);
  if (sprint) home.append(sprint);
  const recent = issues
    .slice(0, 5)
    .map((issue) => ({ issue, status: recentJiraStatus(issue) }));
  recent.sort(
    (a, b) => Number(a.status === "done") - Number(b.status === "done"),
  );
  home.append(
    homeJiraLegend("Issue status colors", "status", [
      ["todo", "To do"],
      ["in_progress", "In progress"],
      ["done", "Done"],
    ]),
  );
  recent.forEach(({ issue, status }) => {
    const row = homeRow(
      "task",
      issue.summary,
      issue.key +
        " · " +
        issue.status +
        " · Updated " +
        new Date(issue.updatedAt).toLocaleString(),
      () => openRecentIssue(issue),
      "Show and highlight " +
        issue.key +
        " on the Jira board: " +
        issue.summary +
        " (" +
        issue.status +
        ")",
    );
    row.dataset.status = status;
    home.append(row);
  });
}
