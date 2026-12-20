let workspaceState = { projects: [], commands: [], environmentProfiles: [] };
const upstreamLabels = new Map();
document
  .querySelector("#project-fetch")
  .addEventListener("click", () =>
    vscode.postMessage({ type: "workspace.refresh" }),
  );
const updateUpstream = (message) => {
  if (message.revision !== workspaceState.revision) return;
  const label = upstreamLabels.get(message.id);
  if (!label) return;
  const count = message.status;
  label.dataset.state =
    typeof count === "number" && count > 0 ? "incoming" : String(count);
  label.textContent =
    count === "restricted"
      ? "Open as a trusted workspace folder to fetch"
      : count === "failed"
        ? "Fetch failed"
        : count === "untracked"
          ? "No upstream"
          : count === 0
            ? "Up to date"
            : "↓ " + count + " incoming commit" + (count === 1 ? "" : "s");
};
const workspaceItem = (title, detail, actions, badge) => {
  const row = document.createElement("div"),
    copy = document.createElement("div"),
    strong = document.createElement("strong"),
    small = document.createElement("small"),
    buttons = document.createElement("div");
  row.className = "workspace-item";
  copy.className = "workspace-item-copy";
  buttons.className = "workspace-item-actions";
  strong.textContent = title;
  small.textContent = detail;
  copy.append(strong);
  if (badge) {
    const badgeElement = document.createElement("span");
    badgeElement.className = "git-branch";
    badgeElement.dataset.state = badge.available ? "available" : "unavailable";
    badgeElement.textContent = badge.available
      ? "Git · " + badge.label
      : "Git unavailable";
    copy.append(badgeElement);
    if (badge.available && workspaceState.checkUpstream) {
      const label = document.createElement("span");
      label.className = "upstream";
      label.setAttribute("role", "status");
      label.textContent = "Checking upstream…";
      upstreamLabels.set(badge.id, label);
      copy.append(label);
    }
  }
  copy.append(small);
  buttons.append(...actions);
  row.append(copy, buttons);
  return row;
};
const renderWorkspace = (state) => {
  workspaceState = state;
  upstreamLabels.clear();
  const fetchButton = document.querySelector("#project-fetch");
  fetchButton.disabled = !state.checkUpstream;
  fetchButton.title = state.checkUpstream
    ? "Fetch upstream changes for trusted workspace folders"
    : "Git fetch requires a trusted workspace";
  const projects = document.querySelector("#project-list"),
    commands = document.querySelector("#command-list");
  projects.replaceChildren();
  commands.replaceChildren();
  state.projects.forEach((project) =>
    projects.append(
      workspaceItem(
        project.name,
        project.localPath,
        [
          iconButton("external", "Open " + project.name + " in an IDE", () =>
            vscode.postMessage({ type: "projects.open", id: project.id }),
          ),
          iconButton("terminal", "Open terminal", () =>
            vscode.postMessage({ type: "projects.terminal", id: project.id }),
          ),
          iconButton("edit", "Edit project", () => {
            document.querySelector("#project-id").value = project.id;
            document.querySelector("#project-name").value = project.name;
            document.querySelector("#project-path").value = project.localPath;
          }),
          iconButton("trash", "Delete project", () =>
            vscode.postMessage({ type: "projects.delete", id: project.id }),
          ),
        ],
        {
          id: project.id,
          available: Boolean(project.gitBranch),
          label: project.gitBranch || "",
        },
      ),
    ),
  );
  state.commands.forEach((command) =>
    commands.append(
      workspaceItem(
        command.name,
        command.command +
          (command.workingDirectory ? " · " + command.workingDirectory : ""),
        [
          iconButton("check", "Run command", () =>
            vscode.postMessage({ type: "commands.execute", id: command.id }),
          ),
          iconButton("trash", "Delete command", () =>
            vscode.postMessage({ type: "commands.delete", id: command.id }),
          ),
        ],
      ),
    ),
  );
};

document
  .querySelector("#project-browse")
  .addEventListener("click", () =>
    vscode.postMessage({ type: "projects.browse" }),
  );
document
  .querySelector("#command-browse")
  .addEventListener("click", () =>
    vscode.postMessage({ type: "commands.browse" }),
  );
document.querySelector("#project-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const id = document.querySelector("#project-id").value,
    name = document.querySelector("#project-name").value,
    localPath = document.querySelector("#project-path").value;
  vscode.postMessage(
    id
      ? { type: "projects.update", id, name, localPath }
      : { type: "projects.create", name, localPath },
  );
  event.currentTarget.reset();
  document.querySelector("#project-id").value = "";
});
document.querySelector("#command-form").addEventListener("submit", (event) => {
  event.preventDefault();
  vscode.postMessage({
    type: "commands.create",
    name: document.querySelector("#command-name").value,
    command: document.querySelector("#command-value").value,
    workingDirectory:
      document.querySelector("#command-directory").value || undefined,
  });
  event.currentTarget.reset();
});
