function createSettingsCard(title, description) {
  const card = document.createElement("article");
  const heading = document.createElement("h2");
  const summary = document.createElement("p");
  card.className = "jira-card";
  heading.textContent = title;
  summary.className = "jira-summary";
  summary.textContent = description;
  card.append(heading, summary);
  return card;
}

function buildSettings() {
  const settingsGrid = document.querySelector(".settings-grid");
  const connectionCards = [...settingsGrid.children];
  const networkCard = createSettingsCard(
    "Network proxy",
    "Use VS Code's system proxy route by default, or configure an extension-only proxy for Jira, Confluence and GitHub. Credentials are entered securely in VS Code.",
  );
  const networkControls = document.createElement("div");
  networkControls.className = "jira-controls jira-summary";
  networkControls.append(
    iconButton("edit", "Configure extension-only proxy", () =>
      vscode.postMessage({ type: "network.configure" }),
    ),
  );
  networkCard.append(networkControls);

  const ideCard = createSettingsCard(
    "Project IDEs",
    "Add the IDEs you use. Opening a project asks which configured IDE to use.",
  );
  const ideList = document.createElement("div");
  ideList.className = "ide-settings-list";
  ideList.setAttribute("aria-live", "polite");
  const ideActions = document.createElement("div");
  ideActions.className = "ide-settings-actions";
  ideActions.append(
    iconButton("plus", "Add an IDE", () =>
      vscode.postMessage({ type: "ide.configure" }),
    ),
  );
  ideCard.append(ideList, ideActions);

  const settingsCategory = (title, description, tone, cards) => {
    const section = document.createElement("section"),
      header = document.createElement("header"),
      heading = document.createElement("h2"),
      copy = document.createElement("p"),
      body = document.createElement("div");
    section.className = "settings-category";
    section.id = "settings-category-" + tone;
    section.dataset.tone = tone;
    header.className = "settings-category-header";
    body.className = "settings-category-body";
    heading.textContent = title;
    copy.textContent = description;
    header.append(heading, copy);
    cards.forEach((card) => {
      card
        .querySelectorAll(".layout-drag-handle")
        .forEach((handle) => handle.remove());
      card.classList.remove("layout-card");
      card.style.removeProperty("width");
      card.style.removeProperty("height");
      body.append(card);
    });
    section.append(header, body);
    return section;
  };
  const surface = document.createElement("div");
  surface.className = "settings-surface";
  surface.append(
    settingsCategory(
      "Connections",
      "Jira, Confluence, calendars and source control.",
      "connections",
      connectionCards,
    ),
    settingsCategory(
      "Development",
      "Editors used to open local projects.",
      "development",
      [ideCard],
    ),
    settingsCategory(
      "Network",
      "Connection behavior for enterprise networks.",
      "network",
      [networkCard],
    ),
  );
  settingsGrid.replaceChildren(surface);
  initializeCardLayouts();
  function setIntegrationMessage(provider, text) {
    document.querySelector("#" + provider + "-settings-message").textContent =
      text;
  }
  for (const provider of ["jira", "confluence"]) {
    document
      .querySelector("#" + provider + "-form")
      .addEventListener(
        "submit",
        () => setIntegrationMessage(provider, "Connecting…"),
        { capture: true },
      );
  }

  function receive(message) {
    if (message.type === "integration.error") {
      if (
        (message.provider === "jira" || message.provider === "confluence") &&
        typeof message.message === "string"
      )
        setIntegrationMessage(message.provider, message.message);
      return;
    }
    if (message.type === "jira.state" || message.type === "confluence.state") {
      const provider = message.type === "jira.state" ? "jira" : "confluence";
      setIntegrationMessage(provider, message.state?.message || "");
      return;
    }
    if (message?.type !== "ide.state" || !Array.isArray(message.ides)) return;
    ideList.replaceChildren();
    message.ides.forEach((ide) => {
      if (typeof ide.id !== "string" || typeof ide.name !== "string") return;
      const actions =
        ide.id === "vscode"
          ? []
          : [
              iconButton("trash", "Remove " + ide.name, () =>
                vscode.postMessage({ type: "ide.remove", id: ide.id }),
              ),
            ];
      ideList.append(
        workspaceItem(
          ide.name,
          ide.id === "vscode" ? "Built in" : "Configured locally",
          actions,
        ),
      );
    });
  }
  return { receive };
}
const settingsController = buildSettings();
