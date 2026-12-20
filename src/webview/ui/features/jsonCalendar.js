(() => {
  const card = createSettingsCard(
    "Local JSON calendars",
    "Import a read-only calendar from a local JSON file. Refresh it to load changes.",
  );
  card.id = "json-calendar-card";
  const controls = document.createElement("div"),
    kindLabel = document.createElement("label"),
    kind = document.createElement("select"),
    colorLabel = document.createElement("label"),
    color = document.createElement("input"),
    list = document.createElement("div"),
    status = document.createElement("p");
  controls.className = "json-calendar-controls";
  kindLabel.textContent = "Import type";
  for (const [value, text] of [
    ["events", "Meetings and events"],
    ["holidays", "Yearly holidays"],
  ]) {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = text;
    kind.append(option);
  }
  kindLabel.append(kind);
  colorLabel.textContent = "Color";
  color.type = "color";
  color.value = "#3378e6";
  color.title = "Choose calendar color";
  colorLabel.append(color);
  const add = createButton({
    icon: "plus",
    label: "Choose JSON calendar file",
    text: "Choose file",
    primary: true,
    action: () =>
      vscode.postMessage({
        type: "calendar.json.add",
        year: new Date().getFullYear(),
        holidays: kind.value === "holidays",
        color: color.value,
      }),
  });
  add.classList.add("json-add");
  controls.append(kindLabel, colorLabel, add);
  status.className = "settings-error";
  status.setAttribute("role", "status");
  list.className = "json-source-list";
  card.append(controls, status, list);
  document.querySelector('[data-view="settings"] .settings-grid').append(card);
  const render = (sources) => {
    const files = sources.filter((source) => source.format === "json");
    const title = document.createElement("h3"),
      count = document.createElement("span");
    count.textContent = String(files.length);
    title.append("Imported calendars", count);
    list.replaceChildren(title);
    for (const source of files) {
      const row = document.createElement("div"),
        copy = document.createElement("div"),
        name = document.createElement("strong"),
        detail = document.createElement("small"),
        dot = document.createElement("span"),
        actions = document.createElement("div");
      row.className = "json-source-row";
      row.dataset.error = String(Boolean(source.error));
      dot.className = "json-source-dot";
      dot.style.backgroundColor = source.color;
      name.textContent = source.name;
      detail.textContent =
        (source.holidays ? "Yearly holidays" : "Meetings and events") +
        " · " +
        (source.error || "Loaded");
      copy.append(name, detail);
      actions.className = "json-source-actions";
      actions.append(
        iconButton("refresh", "Refresh " + source.name, () =>
          vscode.postMessage({
            type: "calendar.json.refresh",
            id: source.id,
            year: new Date().getFullYear(),
          }),
        ),
        iconButton("trash", "Remove " + source.name, () =>
          vscode.postMessage({
            type: "calendar.json.remove",
            id: source.id,
            year: new Date().getFullYear(),
          }),
        ),
      );
      row.append(dot, copy, actions);
      list.append(row);
    }
    if (!files.length) {
      const empty = document.createElement("p");
      empty.className = "json-source-empty";
      empty.textContent = "No JSON calendars added.";
      list.append(empty);
    }
  };
  window.addEventListener("message", (event) => {
    const incoming = event.data;
    if (incoming?.type === "calendar.sources") {
      render(incoming.sources || []);
      status.dataset.error = String(Boolean(incoming.error));
      status.textContent = incoming.message || "";
    } else if (["calendar.state", "calendar.saved"].includes(incoming?.type))
      render(incoming.state.sources || []);
  });
})();
