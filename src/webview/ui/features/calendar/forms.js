const renderTypes = () => {
  const select = field("leaveTypeId"),
    value = select.value;
  select.replaceChildren();
  state.leaveTypes.forEach((type) => {
    const option = document.createElement("option");
    option.value = type.id;
    option.textContent = type.name + " (" + type.unit + ")";
    select.append(option);
  });
  if (state.leaveTypes.some((type) => type.id === value)) select.value = value;
  unitChanged();
  const list = root.querySelector("#calendar-type-list");
  list.replaceChildren();
  state.leaveTypes.forEach((type) => {
    const row = document.createElement("div"),
      label = document.createElement("span"),
      name = document.createElement("strong"),
      detail = document.createElement("small");
    row.className = "calendar-type-row";
    label.className = "calendar-type-copy";
    paint(label, type.color);
    name.textContent = type.name;
    detail.textContent =
      type.unit +
      " · " +
      (type.count === null ? "No allowance" : type.count + " per year");
    label.append(name, detail);
    row.append(
      label,
      iconButton("edit", "Edit leave type", () => {
        if (pending) return;
        editingType = type.id;
        typeField("name").value = type.name;
        typeField("unit").value = type.unit;
        root.querySelector("#calendar-type-unit").textContent =
          "Unit: " + type.unit + ". Saved units are preserved.";
        typeField("count").step = type.unit === "days" ? "0.5" : "any";
        typeField("count").value =
          type.count === null ? "" : String(type.count);
        typeField("color").value = colorHex(type.color);
        typeField("name").focus();
      }),
      iconButton("trash", "Delete leave type", () =>
        request({
          type: "calendar.type.delete",
          year: selected.getFullYear(),
          id: type.id,
        }),
      ),
    );
    list.append(row);
  });
};
field("kind").addEventListener("change", () => {
  if (!editing)
    field("color").value =
      field("kind").value === "holiday" ? "#e29b30" : "#3378e6";
  kindChanged();
});
field("leaveTypeId").addEventListener("change", unitChanged);
root.querySelector("#calendar-cancel").addEventListener("click", closeEntry);
root
  .querySelector("#calendar-delete")
  .addEventListener("click", () =>
    request({
      type: "calendar.delete",
      year: selected.getFullYear(),
      id: editing,
    }),
  );
root.querySelector("#calendar-type-cancel").addEventListener("click", () => {
  editingType = "";
  typeForm.reset();
  root.querySelector("#calendar-type-unit").textContent =
    "Days, including half days. Leave allowance blank for no limit.";
});
form.addEventListener("submit", (event) => {
  event.preventDefault();
  if (pending) return;
  const kind = field("kind").value,
    startDate = field("startDate").value,
    entry = {
      kind,
      title: field("title").value,
      startDate,
      endDate: kind === "plan" ? startDate : field("endDate").value,
      startTime: kind === "plan" ? field("startTime").value : "",
      endTime: kind === "plan" ? field("endTime").value : "",
      agenda: field("agenda").value,
      color: field("color").value,
      leaveTypeId: kind === "leave" ? field("leaveTypeId").value : "",
      quantity: kind === "leave" ? leaveQuantity() : 0,
    };
  if (kind === "leave") {
    entry.includeWeekends = field("includeWeekends").checked;
    if (
      state.leaveTypes.find((type) => type.id === entry.leaveTypeId)?.unit ===
        "days" &&
      entry.quantity <= 0
    ) {
      message(
        "No leave days remain after excluding holidays and selected weekends.",
        true,
      );
      return;
    }
  }
  if (editing) entry.id = editing;
  if (
    entry.endDate < startDate ||
    (kind === "plan" && entry.endTime <= entry.startTime) ||
    (kind === "leave" && startDate.slice(0, 4) !== entry.endDate.slice(0, 4))
  ) {
    message(
      "Check the date range and end time. Split leave across calendar years.",
      true,
    );
    return;
  }
  pendingDate = startDate;
  request({
    type: "calendar.save",
    year: Number(startDate.slice(0, 4)),
    entry,
  });
});
typeForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const leaveType = {
    name: typeField("name").value,
    unit: typeField("unit").value,
    count:
      typeField("count").value === "" ? null : Number(typeField("count").value),
    color: typeField("color").value,
  };
  if (editingType) leaveType.id = editingType;
  request({
    type: "calendar.type.save",
    year: selected.getFullYear(),
    leaveType,
  });
});
