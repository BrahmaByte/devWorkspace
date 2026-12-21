const jiraFilterFields = {
  openSprints: "Open sprints",
  project: "Project",
  parentKey: "Parent",
  assignee: "Assignee",
  status: "Status",
  issueType: "Work type",
  labels: "Labels",
};
let jiraBoardSearch = "",
  jiraBoardSelections = {},
  jiraActiveField;
const jiraQueryInput = document.querySelector("#jira-search-query");
let jiraFilterBase,
  jiraQueryDraft = false,
  jiraSubmittedQuery;
const jiraDefaultQuery = DEFAULT_JIRA_BOARD_JQL;
const jiraJqlFields = {
  project: "project",
  parentKey: "parent",
  assignee: "assignee",
  status: "status",
  issueType: "issuetype",
  labels: "labels",
};
const jiraOpenSprintClause = "sprint in openSprints()";
const quoteJiraValue = (value) =>
  '"' + value.replace(/[\r\n\0]/gu, " ").replace(/["\\]/gu, "\\$&") + '"';
function jiraRequiresOpenSprint(predicate) {
  const tokens =
    predicate.match(
      /"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[a-z][\w]*|[^\s]/giu,
    ) || [];
  const requiresOpenSprint = (part) => {
    let depth = 0,
      start = 0,
      wrapped = part[0] === "(";
    const conjuncts = [];
    for (const [index, token] of part.entries()) {
      if (token === "(") depth++;
      else if (token === ")") {
        depth--;
        if (depth === 0 && wrapped) {
          if (index === part.length - 1)
            return requiresOpenSprint(part.slice(1, -1));
          wrapped = false;
        }
      } else if (depth === 0 && token.toLowerCase() === "or") return false;
      else if (depth === 0 && token.toLowerCase() === "and") {
        conjuncts.push(part.slice(start, index));
        start = index + 1;
      }
    }
    if (!conjuncts.length)
      return /^(?:sprint|"sprint"|'sprint') in opensprints \( \)$/iu.test(
        part.join(" "),
      );
    return [...conjuncts, part.slice(start)].some(requiresOpenSprint);
  };
  return requiresOpenSprint(tokens);
}
function buildJiraFilterQuery(base, selections, issues) {
  const query = base.trim() || jiraDefaultQuery;
  const order = [
    ...query.matchAll(
      /"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|(\border\s+by\b)/giu,
    ),
  ].find((match) => match[1]);
  const predicate = (order ? query.slice(0, order.index) : query).trim();
  const clauses = [];
  for (const [field, values] of Object.entries(selections)) {
    if (!values.length) continue;
    if (field === "openSprints") {
      if (!jiraRequiresOpenSprint(predicate))
        clauses.push(jiraOpenSprintClause);
      continue;
    }
    if (!Object.hasOwn(jiraJqlFields, field)) continue;
    const jqlField = jiraJqlFields[field];
    const empty = field === "assignee" ? "Unassigned" : "Not set";
    const allowsEmpty =
      field !== "project" && field !== "status" && field !== "issueType";
    const selected = values.filter((value) => !allowsEmpty || value !== empty);
    const resolved =
      field === "assignee"
        ? selected.flatMap((name) => {
            const ids = issues
              .filter((issue) => issue.assignee === name)
              .map((issue) => issue.assigneeId)
              .filter(Boolean);
            return ids.length ? ids : [name];
          })
        : selected;
    const alternatives = [];
    if (resolved.length)
      alternatives.push(
        jqlField +
          " in (" +
          [...new Set(resolved)].map(quoteJiraValue).join(", ") +
          ")",
      );
    if (allowsEmpty && values.includes(empty))
      alternatives.push(jqlField + " IS EMPTY");
    if (alternatives.length)
      clauses.push(
        alternatives.length === 1
          ? alternatives[0]
          : "(" + alternatives.join(" OR ") + ")",
      );
  }
  if (!clauses.length) return selections.openSprints?.length ? query : base;
  return (
    [predicate ? "(" + predicate + ")" : "", ...clauses]
      .filter(Boolean)
      .join(" AND ") + (order ? " " + query.slice(order.index) : "")
  );
}
function updateJiraFilterQuery() {
  jiraFilterBase ??= jiraQueryInput.value;
  jiraQueryInput.value = buildJiraFilterQuery(
    jiraFilterBase,
    jiraBoardSelections,
    latestJiraState?.issues || [],
  );
  jiraQueryDraft = true;
  if (!Object.values(jiraBoardSelections).some((values) => values.length))
    jiraFilterBase = undefined;
}
function resetJiraFieldSelections() {
  jiraFilterBase = undefined;
  jiraBoardSelections = {};
  renderJiraFieldOptions();
  refreshJiraBoardFilters();
}
jiraQueryInput.addEventListener("input", () => {
  jiraQueryDraft = true;
  if (jiraFilterBase !== undefined) resetJiraFieldSelections();
});
function submitJiraQuery() {
  const query = jiraQueryInput.value.trim();
  if (query.length > jiraQueryInput.maxLength) {
    document.querySelector("#jira-message").textContent =
      "JQL is too long. Clear a filter or shorten the query, then apply again.";
    return;
  }
  jiraSubmittedQuery = query;
  vscode.postMessage({ type: "jira.search", query });
}
function receiveJiraQuery(state) {
  if (!state.connection) {
    jiraFilterBase = undefined;
    jiraQueryDraft = false;
    jiraSubmittedQuery = undefined;
  }
  if (typeof state.filter !== "string") return;
  if (jiraSubmittedQuery === state.filter) {
    jiraSubmittedQuery = undefined;
    if (jiraQueryInput.value.trim() === state.filter) jiraQueryDraft = false;
  }
  if (!jiraQueryDraft) jiraQueryInput.value = state.filter;
}
function jiraFieldValues(issue, field) {
  const value = issue[field];
  if (typeof value === "string" && value) return [value];
  if (Array.isArray(value) && value.length) return value;
  if (field === "assignee") return ["Unassigned"];
  return field === "parentKey" || field === "labels" ? ["Not set"] : [];
}
function jiraBoardMatches(issue, local = false) {
  if (
    jiraBoardSearch &&
    !((issue.key || "") + " " + issue.summary)
      .toLowerCase()
      .includes(jiraBoardSearch)
  )
    return false;
  return Object.entries(jiraBoardSelections).every(
    ([field, values]) =>
      field === "openSprints" ||
      !values.length ||
      ((!local || field === "status") &&
        values.some((value) => jiraFieldValues(issue, field).includes(value))),
  );
}
function jiraFilteredIssues(issues) {
  return issues.filter((issue) => jiraBoardMatches(issue));
}
function renderJiraFieldOptions() {
  const options = document.querySelector("#jira-filter-options"),
    field = jiraActiveField;
  options.replaceChildren();
  if (!field) {
    options.textContent = "Select a field to start creating a filter.";
    return;
  }
  const heading = document.createElement("h3");
  heading.textContent = jiraFilterFields[field];
  options.append(heading);
  const selectedValues = jiraBoardSelections[field] || [];
  const values =
    field === "openSprints"
      ? ["Open sprints"]
      : [
          ...new Set([
            ...(latestJiraState?.issues || []).flatMap((issue) =>
              jiraFieldValues(issue, field),
            ),
            ...selectedValues,
          ]),
        ].sort((a, b) => a.localeCompare(b));
  if (!values.length) {
    const empty = document.createElement("p");
    empty.textContent =
      "No values in the loaded board. Apply JQL or sync Jira first.";
    options.append(empty);
  }
  values.forEach((value) => {
    const label = document.createElement("label"),
      checkbox = document.createElement("input"),
      text = document.createElement("span");
    checkbox.type = "checkbox";
    checkbox.checked = selectedValues.includes(value);
    text.textContent = value;
    checkbox.addEventListener("change", () => {
      const selected = new Set(jiraBoardSelections[field] || []);
      if (checkbox.checked) selected.add(value);
      else selected.delete(value);
      jiraBoardSelections[field] = [...selected];
      refreshJiraBoardFilters();
      updateJiraFilterQuery();
    });
    label.append(checkbox, text);
    options.append(label);
  });
}
function refreshJiraBoardFilters() {
  highlightedJiraIssue = undefined;
  const count = Object.values(jiraBoardSelections).filter(
    (values) => values.length,
  ).length;
  document.querySelector("#jira-filter-count").textContent = count
    ? count + " active"
    : "";
  if (latestJiraState) renderJira(latestJiraState, true);
}
Object.entries(jiraFilterFields).forEach(([field, label]) => {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = label;
  button.title = "Filter by " + label.toLowerCase();
  button.setAttribute("aria-pressed", "false");
  button.addEventListener("click", () => {
    jiraActiveField = field;
    if (field === "openSprints" && !jiraBoardSelections.openSprints?.length) {
      jiraBoardSelections.openSprints = ["Open sprints"];
      updateJiraFilterQuery();
      refreshJiraBoardFilters();
    }
    document
      .querySelectorAll("#jira-filter-fields button")
      .forEach((item) =>
        item.setAttribute("aria-pressed", String(item === button)),
      );
    renderJiraFieldOptions();
  });
  document.querySelector("#jira-filter-fields").append(button);
});
document
  .querySelector("#jira-board-search")
  .addEventListener("input", (event) => {
    jiraBoardSearch = event.target.value.trim().toLowerCase();
    refreshJiraBoardFilters();
  });
document.querySelector("#jira-filter-clear").addEventListener("click", () => {
  jiraBoardSearch = "";
  jiraBoardSelections = {};
  document.querySelector("#jira-board-search").value = "";
  if (jiraFilterBase !== undefined) updateJiraFilterQuery();
  renderJiraFieldOptions();
  refreshJiraBoardFilters();
});
const jiraFilterMenu = document.querySelector("#jira-filter-menu");
jiraFilterMenu.addEventListener("toggle", () => {
  document
    .querySelector("#jira-filter-toggle")
    .setAttribute("aria-expanded", String(jiraFilterMenu.open));
  if (jiraFilterMenu.open) renderJiraFieldOptions();
});
document.addEventListener("click", (event) => {
  if (jiraFilterMenu.open && !jiraFilterMenu.contains(event.target))
    jiraFilterMenu.open = false;
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && jiraFilterMenu.open) {
    jiraFilterMenu.open = false;
    document.querySelector("#jira-filter-toggle").focus();
  }
});
function highlightJiraRow() {
  document.querySelectorAll("#jira-issues [data-issue-key]").forEach((row) => {
    const selected = row.dataset.issueKey === highlightedJiraIssue?.key;
    row.classList.toggle("jira-highlighted", selected);
    row.setAttribute("aria-pressed", String(selected));
  });
  if (
    highlightedJiraIssue &&
    !document.querySelector('[data-view="jira"]').hidden
  ) {
    const row = [
      ...document.querySelectorAll("#jira-issues [data-issue-key]"),
    ].find((item) => item.dataset.issueKey === highlightedJiraIssue.key);
    row?.scrollIntoView({ block: "nearest" });
    row?.focus({ preventScroll: true });
  }
}
