const workdayNotice = root.querySelector("#calendar-next-workday");
const showWorkdayNotice = (notice) => {
  workdayNotice.replaceChildren();
  workdayNotice.hidden = !notice;
  if (!notice) return;
  const heading = document.createElement("strong");
  heading.textContent =
    "Next business day · " +
    fromKey(notice.date).toLocaleDateString(undefined, {
      weekday: "long",
      month: "short",
      day: "numeric",
    });
  workdayNotice.append(heading);
  for (const item of notice.items) {
    const detail = document.createElement("span");
    detail.textContent = item;
    workdayNotice.append(detail);
  }
};
