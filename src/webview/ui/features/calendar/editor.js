const kindChanged = () => {
  const plan = field("kind").value === "plan",
    leave = field("kind").value === "leave";
  root.querySelector("#calendar-times").hidden = !plan;
  root.querySelector("#calendar-end-date").hidden = plan;
  root.querySelector("#calendar-leave").hidden = !leave;
  field("startTime").required = plan;
  field("endTime").required = plan;
  field("endDate").required = !plan;
  field("leaveTypeId").required = leave;
  root.querySelector("#calendar-entry-color").hidden = leave;
  unitChanged();
};
const eligibleDays = () => {
  const start = field("startDate").value,
    end = field("endDate").value;
  if (!start || !end || end < start) return 0;
  let days = 0;
  for (
    const date = new Date(start + "T00:00:00Z");
    date.toISOString().slice(0, 10) <= end;
    date.setUTCDate(date.getUTCDate() + 1)
  ) {
    const key = date.toISOString().slice(0, 10);
    if (
      (!field("includeWeekends").checked &&
        [0, 6].includes(date.getUTCDay())) ||
      state.entries.some(
        (entry) => entry.kind === "holiday" && overlaps(entry, key),
      )
    )
      continue;
    days++;
  }
  return days;
};
const leaveQuantity = () =>
  state.leaveTypes.find((type) => type.id === field("leaveTypeId").value)
    ?.unit === "days"
    ? eligibleDays()
      ? field("leaveDuration").value === "half"
        ? 0.5
        : eligibleDays()
      : 0
    : Number(field("quantity").value);
const unitChanged = () => {
  const type = state.leaveTypes.find(
      (type) => type.id === field("leaveTypeId").value,
    ),
    days = type?.unit === "days",
    leave = field("kind").value === "leave";
  if (!days || !leave) field("leaveDuration").value = "full";
  root.querySelector("#calendar-leave-duration").hidden = !days;
  root.querySelector("#calendar-leave-quantity").hidden = !type || days;
  field("quantity").required = leave && !!type && !days;
  field("quantity").disabled = pending || !leave || !type || days;
  root.querySelector("#calendar-quantity-label").textContent =
    type?.unit || "Hours";
  const quantity = leaveQuantity();
  root.querySelector("#calendar-unit").textContent = type
    ? days
      ? Number.isFinite(quantity) && quantity > 0
        ? quantity +
          " days. Holidays excluded; weekends " +
          (field("includeWeekends").checked ? "included." : "excluded.")
        : "Choose a valid date range."
      : type.unit
    : "Create a leave type below first.";
};
field("includeWeekends").addEventListener("change", unitChanged);
const reset = () => {
  editing = "";
  form.reset();
  field("startDate").value = dateKey(selected);
  field("endDate").value = dateKey(selected);
  previousStart = field("startDate").value;
  field("leaveDuration").value = "full";
  root.querySelector("#calendar-delete").hidden = true;
  root.querySelector("#calendar-form-heading").textContent = "New entry";
  kindChanged();
};
field("startDate").addEventListener("change", () => {
  if (
    field("endDate").value === previousStart ||
    !field("endDate").value ||
    field("endDate").value < field("startDate").value ||
    field("leaveDuration").value === "half"
  )
    field("endDate").value = field("startDate").value;
  previousStart = field("startDate").value;
  unitChanged();
});
field("endDate").addEventListener("change", () => {
  if (field("endDate").value !== field("startDate").value)
    field("leaveDuration").value = "full";
  unitChanged();
});
field("leaveDuration").addEventListener("change", () => {
  if (field("leaveDuration").value === "half")
    field("endDate").value = field("startDate").value;
  unitChanged();
});
const edit = (entry) => {
  if (pending) return;
  editing = entry.id;
  for (const name of [
    "kind",
    "title",
    "startDate",
    "endDate",
    "startTime",
    "endTime",
    "agenda",
    "color",
    "leaveTypeId",
    "quantity",
  ])
    field(name).value =
      name === "color" ? colorHex(entry.color) : String(entry[name]);
  previousStart = entry.startDate;
  field("includeWeekends").checked = entry.includeWeekends !== false;
  field("leaveDuration").value = entry.quantity === 0.5 ? "half" : "full";
  root.querySelector("#calendar-delete").hidden = false;
  root.querySelector("#calendar-form-heading").textContent =
    "Edit " + entry.kind;
  kindChanged();
  if (!dialog.open) dialog.showModal();
  field("title").focus();
};
const openEntry = (date, time = "09:00") => {
  if (pending) return;
  choose(date);
  reset();
  field("startTime").value = time;
  const hour = Math.min(23, Number(time.slice(0, 2)) + 1);
  field("endTime").value =
    String(hour).padStart(2, "0") +
    ":" +
    (Number(time.slice(0, 2)) === 23 ? "59" : "00");
  message("");
  if (!dialog.open) dialog.showModal();
  field("title").focus();
};
const closeEntry = () => {
  if (pending) return;
  dialog.close();
  root.querySelector("#calendar-add").focus();
};
root
  .querySelector("#calendar-add")
  .addEventListener("click", () => openEntry(selected));
root
  .querySelector("#calendar-dialog-close")
  .addEventListener("click", closeEntry);
dialog.addEventListener("cancel", (event) => {
  if (pending) event.preventDefault();
});
