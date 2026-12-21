function renderJira(state, boardOnly = false) {
  if (!state.connection) highlightedJiraIssue = undefined;
  else if (highlightedJiraIssue)
    highlightedJiraIssue =
      state.issues.find((issue) => issue.key === highlightedJiraIssue.key) ||
      highlightedJiraIssue;
  latestJiraState = state;
  const boardIssues = jiraFilteredIssues(state.issues || []);
  if (
    highlightedJiraIssue &&
    !boardIssues.some((issue) => issue.key === highlightedJiraIssue.key)
  )
    boardIssues.push(highlightedJiraIssue);
  jiraDisplayName =
    state.connection && state.currentUser?.displayName
      ? state.currentUser.displayName
      : "";
  updateClock();
  const summary = document.querySelector("#jira-summary"),
    board = document.querySelector("#jira-issues"),
    message = document.querySelector("#jira-message"),
    url = document.querySelector("#jira-url"),
    sync = document.querySelector("#jira-sync"),
    wasSyncing = jiraSyncPending && !boardOnly;
  if (!boardOnly) {
    jiraSyncPending = false;
    sync.disabled = false;
    sync.classList.remove("is-syncing");
  }
  summary.replaceChildren();
  board.replaceChildren();
  if (!boardOnly)
    message.textContent =
      state.message ||
      (!state.connection
        ? "Configure Jira from Settings to load synchronized work."
        : wasSyncing
          ? "Jira synced just now."
          : "");
  if (state.connection) {
    url.value = state.connection.baseUrl;
    const user = document.createElement("span");
    user.textContent = state.currentUser
      ? "Connected as " + state.currentUser.displayName
      : state.status === "connected"
        ? "Connected"
        : state.status === "expired"
          ? "Credentials required"
          : "Connection unavailable";
    summary.append(user);
  } else {
    const empty = document.createElement("p");
    empty.textContent = "No Jira connection.";
    summary.append(empty);
  }
  const stages = [
      { id: "todo", label: "To Do" },
      { id: "in_progress", label: "In Progress" },
      { id: "done", label: "Done" },
    ],
    stageFor = (value) => {
      const normalized = (value || "").toLowerCase();
      return /done|closed|resolved/u.test(normalized)
        ? "done"
        : /progress|review|development/u.test(normalized)
          ? "in_progress"
          : "todo";
    };
  stages.forEach((stage) => {
    const column = document.createElement("section"),
      heading = document.createElement("h3"),
      issues = boardIssues.filter(
        (issue) => stageFor(issue.status) === stage.id,
      ),
      local = (state.localCards || []).filter(
        (card) =>
          card.status === stage.id &&
          jiraBoardMatches(
            { summary: card.summary, status: stage.label },
            true,
          ),
      );
    column.className = "jira-column";
    column.dataset.status = stage.id;
    heading.textContent = stage.label + " · " + (issues.length + local.length);
    column.append(heading);
    issues.forEach((issue) => {
      const row = document.createElement("button"),
        key = document.createElement("span"),
        title = document.createElement("span");
      row.type = "button";
      row.className = "jira-issue";
      row.dataset.issueKey = issue.key;
      row.classList.toggle(
        "jira-highlighted",
        issue.key === highlightedJiraIssue?.key,
      );
      row.setAttribute(
        "aria-pressed",
        String(issue.key === highlightedJiraIssue?.key),
      );
      row.title = "View " + issue.key;
      row.setAttribute("aria-label", "View " + issue.key);
      key.className = "jira-issue-key";
      key.textContent = issue.key;
      title.className = "jira-issue-title";
      title.textContent = issue.summary;
      row.append(key, title);
      if (
        !jiraFilteredIssues(state.issues || []).some(
          (item) => item.key === issue.key,
        )
      ) {
        const badge = document.createElement("small");
        badge.textContent = "Selected from Home · outside current filter";
        row.append(badge);
      }
      row.addEventListener("click", () => {
        highlightedJiraIssue = issue;
        highlightJiraRow();
        openJiraIssue(issue.key);
      });
      column.append(row);
    });
    local.forEach((card) => {
      const row = document.createElement("article"),
        badge = document.createElement("span"),
        title = document.createElement("strong"),
        actions = document.createElement("div"),
        select = document.createElement("select"),
        remove = iconButton("trash", "Delete local card", () =>
          vscode.postMessage({ type: "jira.local.delete", id: card.id }),
        );
      row.className = "jira-issue jira-local-card";
      badge.className = "local-badge";
      badge.textContent = "Local only";
      title.className = "jira-issue-title";
      title.textContent = card.summary;
      select.setAttribute("aria-label", "Move local card");
      stages.forEach((item) => {
        const option = document.createElement("option");
        option.value = item.id;
        option.textContent = item.label;
        select.append(option);
      });
      select.value = card.status;
      select.addEventListener("change", () =>
        vscode.postMessage({
          type: "jira.local.move",
          id: card.id,
          status: select.value,
        }),
      );
      actions.className = "local-actions";
      actions.append(select, remove);
      row.append(badge, title, actions);
      column.append(row);
    });
    board.append(column);
  });
  highlightJiraRow();
}
