function wikiMetadata(documentData) {
  const dl = document.createElement("dl"),
    meta = documentData.metadata || {},
    page = documentData.page;
  const add = (label, value) => {
    if (value === undefined || value === "") return;
    const group = document.createElement("div"),
      dt = document.createElement("dt"),
      dd = document.createElement("dd");
    dt.textContent = label;
    dd.textContent = String(value);
    group.append(dt, dd);
    dl.append(group);
  };
  dl.className = "wiki-metadata";
  add("Page ID", page.id);
  add(
    "Space",
    meta.spaceKey
      ? (page.spaceName || "") + " (" + meta.spaceKey + ")"
      : page.spaceName || "",
  );
  add("Version", meta.version);
  add("Status", meta.status);
  add("Created by", meta.createdBy);
  add("Updated by", meta.updatedBy);
  add(
    "Created",
    meta.createdAt ? new Date(meta.createdAt).toLocaleString() : undefined,
  );
  add(
    "Updated",
    page.updatedAt ? new Date(page.updatedAt).toLocaleString() : undefined,
  );
  add("Labels", meta.labels?.join(", "));
  return dl;
}
