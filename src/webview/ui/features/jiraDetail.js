function renderJiraIssue(issue) {
  const detail = document.querySelector("#jira-detail"),
    header = document.createElement("div"),
    heading = document.createElement("div"),
    keyButton = iconButton(
      "external",
      "Open " + issue.key + " in default browser",
      () => vscode.postMessage({ type: "jira.open", issueKey: issue.key }),
    ),
    statusText = document.createElement("span"),
    summary = document.createElement("h3"),
    metadata = document.createElement("dl"),
    descriptionSection = document.createElement("section"),
    descriptionHeading = document.createElement("h4"),
    description = document.createElement("div"),
    field = (label, value) => {
      const item = document.createElement("div"),
        name = document.createElement("dt"),
        content = document.createElement("dd");
      item.className = "jira-detail-property";
      name.textContent = label;
      content.textContent = value || "Not set";
      item.append(name, content);
      return item;
    };
  header.className = "jira-detail-header";
  heading.className = "jira-detail-heading";
  keyButton.classList.add("jira-detail-link");
  keyButton.prepend(document.createTextNode(issue.key));
  statusText.className = "jira-detail-status";
  statusText.textContent = issue.status;
  const normalizedStatus = (issue.status || "").toLowerCase();
  statusText.dataset.state = /done|closed|resolved/u.test(normalizedStatus)
    ? "done"
    : /progress|review|development/u.test(normalizedStatus)
      ? "progress"
      : "todo";
  summary.className = "jira-detail-summary";
  summary.textContent = issue.summary;
  heading.append(keyButton, summary);
  header.append(heading, statusText);
  metadata.className = "jira-detail-metadata";
  metadata.append(
    field("Type", issue.issueType),
    field("Priority", issue.priority),
    field("Assignee", issue.assignee),
    field("Reporter", issue.reporter),
    field("Parent", issue.parentKey),
    field(
      "Created",
      issue.createdAt ? new Date(issue.createdAt).toLocaleString() : undefined,
    ),
    field(
      "Updated",
      issue.updatedAt ? new Date(issue.updatedAt).toLocaleString() : undefined,
    ),
    field("Labels", issue.labels?.join(", ")),
  );
  descriptionSection.className = "jira-detail-description";
  descriptionHeading.textContent = "Description";
  description.className = "reader-article jira-rich-description";
  if (issue.descriptionHtml)
    renderRichContent(description, { html: issue.descriptionHtml });
  else {
    const plain = document.createElement("p");
    plain.className = "rich-plain";
    plain.textContent = issue.description || "No description provided.";
    description.append(plain);
  }
  descriptionSection.append(descriptionHeading, description);
  detail.replaceChildren(header, metadata, descriptionSection);
}
