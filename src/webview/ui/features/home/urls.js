let urlGroupEditingId;
function editUrlGroup(group) {
  const form = document.querySelector("#url-group-form");
  urlGroupEditingId = group.id;
  document.querySelector("#url-group-name").value = group.name;
  document.querySelector("#url-group-urls").value = group.urls.join(
    String.fromCharCode(10),
  );
  form.hidden = false;
  form.scrollIntoView({ block: "nearest" });
  document.querySelector("#url-group-name").focus();
}

function finishUrlGroupEdit() {
  const form = document.querySelector("#url-group-form");
  if (form) {
    form.reset();
    form.hidden = true;
  }
  urlGroupEditingId = undefined;
}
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
