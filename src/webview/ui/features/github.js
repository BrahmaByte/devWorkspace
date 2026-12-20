(() => {
  document
    .querySelector("#github-token-docs")
    .addEventListener("click", () =>
      vscode.postMessage({ type: "github.tokenHelp" }),
    );

  const make = (tag, className, text) => {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text) element.textContent = text;
    return element;
  };
  const card = make("article", "workspace-panel github-card"),
    heading = make("h2", "github-heading", "GitHub repositories"),
    toolbar = make("div", "github-toolbar"),
    owner = make("select"),
    filter = make("input"),
    list = make("div", "github-list"),
    message = make("p", "github-message"),
    more = createButton({
      label: "Load more GitHub repositories",
      text: "Load more",
      action: () =>
        request({
          type: "github.repositories",
          owner: state.owner,
          more: true,
        }),
    });
  card.id = "github-repositories";
  owner.setAttribute("aria-label", "Repository owner");
  owner.title = "Select your account or an organization";
  filter.placeholder = "Search loaded repositories";
  filter.setAttribute("aria-label", "Search loaded repositories");
  message.setAttribute("role", "status");
  message.setAttribute("aria-live", "polite");
  more.className = "icon-button github-more";
  more.hidden = true;
  let state = {
      connected: false,
      login: "",
      organizations: [],
      owner: "",
      repositories: [],
      hasMore: false,
      hasMoreOrganizations: false,
      message: "",
    },
    pending = false;
  const lock = (value) => {
    pending = value;
    [
      ...card.querySelectorAll("button,select"),
      ...settings.querySelectorAll("button"),
    ].forEach((control) => (control.disabled = value));
  };
  const request = (action) => {
    if (pending) return;
    lock(true);
    message.textContent =
      action.type === "github.clone"
        ? "Cloning repository…"
        : "Loading GitHub…";
    vscode.postMessage(action);
  };
  const refresh = iconButton(
      "refresh",
      "Refresh GitHub organizations and repositories",
      () => request({ type: "github.refresh" }),
    ),
    discover = iconButton("plus", "Load more GitHub organizations", () =>
      request({ type: "github.discoverMore" }),
    );
  discover.hidden = true;
  toolbar.append(owner, filter, discover, refresh);
  card.append(heading, toolbar, message, list, more);
  document.querySelector(".workspace-grid").append(card);
  const settings = document.querySelector("#github-settings"),
    settingsStatus = settings.querySelector(".jira-summary"),
    actions = settings.querySelector(".github-settings-actions");
  actions.append(
    iconButton("edit", "Configure GitHub PAT", () =>
      request({ type: "github.configure" }),
    ),
    iconButton("trash", "Disconnect GitHub", () =>
      request({ type: "github.disconnect" }),
    ),
  );
  initializeCardLayouts();
  const renderList = () => {
    list.replaceChildren();
    const query = filter.value.toLowerCase();
    state.repositories
      .filter((repo) =>
        (repo.owner + "/" + repo.name + " " + repo.description)
          .toLowerCase()
          .includes(query),
      )
      .forEach((repo) => {
        const row = make("div", "github-row"),
          copy = make("div", "github-row-copy"),
          title = make("strong", null, repo.owner + "/" + repo.name),
          detail = make(
            "small",
            null,
            (repo.private ? "Private" : "Public") +
              (repo.archived ? " · Archived" : "") +
              (repo.description ? " · " + repo.description : ""),
          );
        copy.append(title, detail);
        row.append(
          copy,
          iconButton(
            "repo-download",
            "Clone " +
              repo.owner +
              "/" +
              repo.name +
              " and add to Project launcher",
            () => request({ type: "github.clone", id: repo.id }),
          ),
        );
        list.append(row);
      });
    if (state.connected && !state.repositories.length)
      list.append(
        make(
          "p",
          "github-empty",
          state.owner
            ? "No accessible repositories for this owner."
            : "Select an account or organization to browse repositories.",
        ),
      );
    if (state.repositories.length && !list.children.length)
      list.append(
        make("p", "github-empty", "No repositories match your search."),
      );
    more.hidden = !state.hasMore;
    filter.disabled = !state.connected;
  };
  owner.addEventListener("change", () => {
    filter.value = "";
    request({ type: "github.repositories", owner: owner.value, more: false });
  });
  filter.addEventListener("input", renderList);
  window.addEventListener("message", (event) => {
    const incoming = event.data;
    if (incoming?.type !== "github.state") return;
    lock(false);
    if (
      !Array.isArray(incoming.state?.repositories) ||
      !Array.isArray(incoming.state?.organizations)
    ) {
      message.textContent =
        "GitHub response could not be displayed. Retry when ready.";
      return;
    }
    state = incoming.state;
    owner.replaceChildren();
    const placeholder = make(
      "option",
      null,
      state.login ? "Select repository owner" : "Refresh to load organizations",
    );
    placeholder.value = "";
    owner.append(placeholder);
    [state.login, ...state.organizations].filter(Boolean).forEach((name) => {
      const option = make(
        "option",
        null,
        name === state.login ? "My repositories (" + name + ")" : name,
      );
      option.value = name;
      owner.append(option);
    });
    owner.value = state.owner;
    owner.disabled = !state.login;
    discover.hidden = !state.hasMoreOrganizations;
    refresh.disabled = !state.connected;
    settingsStatus.textContent = state.connected
      ? "GitHub PAT saved" +
        (state.login ? " · " + state.login : "") +
        ". Update it here to change access."
      : "Connect GitHub.com to browse repositories. Your PAT is entered securely in VS Code.";
    message.textContent =
      state.message ||
      (state.connected
        ? ""
        : "Connect GitHub in Settings to browse and clone repositories.");
    renderList();
  });
  vscode.postMessage({ type: "github.status" });
})();
