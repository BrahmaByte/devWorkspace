const walkthroughPanel = document.createElement("section"),
  walkthroughProgress = document.createElement("div"),
  walkthroughTitle = document.createElement("h2"),
  walkthroughText = document.createElement("p"),
  walkthroughActions = document.createElement("div");
walkthroughPanel.className = "walkthrough";
walkthroughPanel.hidden = true;
walkthroughPanel.tabIndex = -1;
walkthroughPanel.setAttribute("role", "region");
walkthroughPanel.setAttribute("aria-labelledby", "walkthrough-title");
walkthroughTitle.id = "walkthrough-title";
walkthroughProgress.className = "walkthrough-progress";
walkthroughProgress.setAttribute("aria-live", "polite");
walkthroughActions.className = "walkthrough-actions";
let walkthroughSteps = tourSteps,
  walkthroughIndex = 0,
  walkthroughVersion = "",
  walkthroughOriginalPage = "home",
  walkthroughKind = "tour";
const guideNavigate = (page) => {
  notesController.flushAutosave();
  selectPage(page);
  vscode.postMessage({ type: "navigation.select", page });
};
const clearGuideTarget = () =>
  document
    .querySelectorAll(".walkthrough-target")
    .forEach((element) => element.classList.remove("walkthrough-target"));
const closeWalkthrough = () => {
  walkthroughPanel.hidden = true;
  clearGuideTarget();
  guideNavigate(walkthroughOriginalPage);
  guideReplay.focus();
};
const showGuideStep = () => {
  const step = walkthroughSteps[walkthroughIndex];
  clearGuideTarget();
  guideNavigate(step.page);
  const target = document.querySelector('[data-page="' + step.page + '"]');
  target?.classList.add("walkthrough-target");
  walkthroughProgress.textContent =
    (walkthroughKind === "update" ? "What's new · " : "Starter guide · ") +
    walkthroughVersion +
    " · " +
    (walkthroughIndex + 1) +
    " of " +
    walkthroughSteps.length;
  walkthroughTitle.textContent = step.title;
  walkthroughText.textContent = step.text;
  guideBack.disabled = walkthroughIndex === 0;
  guideNext.textContent =
    walkthroughIndex === walkthroughSteps.length - 1 ? "Finish" : "Next";
  guideNext.title = guideNext.textContent;
  guideNext.setAttribute("aria-label", guideNext.textContent);
  walkthroughPanel.hidden = false;
  walkthroughPanel.focus();
};
const guideSkip = button("Skip", closeWalkthrough),
  guideBack = iconButton("back", "Previous guide step", () => {
    if (walkthroughIndex > 0) {
      walkthroughIndex--;
      showGuideStep();
    }
  }),
  guideNext = button("Next", () => {
    if (walkthroughIndex === walkthroughSteps.length - 1) closeWalkthrough();
    else {
      walkthroughIndex++;
      showGuideStep();
    }
  });
guideNext.className = "walkthrough-next";
walkthroughActions.append(guideSkip, guideBack, guideNext);
walkthroughPanel.append(
  walkthroughProgress,
  walkthroughTitle,
  walkthroughText,
  walkthroughActions,
);
document.body.append(walkthroughPanel);
const guideReplay = iconButton("help", "Show starter guide", () =>
  vscode.postMessage({ type: "walkthrough.open" }),
);
guideReplay.id = "walkthrough-replay";
document.querySelector(".header-tools").append(guideReplay);
document.addEventListener("keydown", (event) => {
  if (
    event.key === "Escape" &&
    !walkthroughPanel.hidden &&
    !document.querySelector("dialog[open]")
  ) {
    event.preventDefault();
    closeWalkthrough();
  }
});
window.addEventListener("message", (event) => {
  const message = event.data;
  if (
    message?.type !== "walkthrough.state" ||
    !["tour", "update"].includes(message.mode) ||
    typeof message.version !== "string" ||
    message.version.length > 50
  )
    return;
  if (walkthroughPanel.hidden)
    walkthroughOriginalPage =
      document.querySelector("[data-view]:not([hidden])")?.dataset.view ||
      "home";
  walkthroughSteps = message.mode === "update" ? updateSteps : tourSteps;
  walkthroughKind = message.mode;
  walkthroughVersion = message.version;
  walkthroughIndex = 0;
  showGuideStep();
});
