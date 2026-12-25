const renderDeveloperApps = (applications) => {
  const list = document.querySelector("#developer-app-list");
  if (!list) return;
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
document
  .querySelector("#developer-app-add")
  ?.addEventListener("click", () => vscode.postMessage({ type: "apps.browse" }));
