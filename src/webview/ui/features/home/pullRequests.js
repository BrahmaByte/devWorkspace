const prListEl = document.getElementById("home-pr-list");
const prChecksEl = document.getElementById("home-pr-checks");
const prTabReview = document.getElementById("home-pr-tab-review");
const prTabAuthored = document.getElementById("home-pr-tab-authored");
const prRefreshBtn = document.getElementById("home-pr-refresh");
const prDiffDialog = document.getElementById("home-pr-diff-dialog");
const prDiffTitle = document.getElementById("home-pr-diff-title");
const prDiffStats = document.getElementById("home-pr-diff-stats");
const prDiffFiles = document.getElementById("home-pr-diff-files");
const prDiffPatch = document.getElementById("home-pr-diff-patch");
const prDiffApprove = document.getElementById("home-pr-diff-approve");
const prDiffChanges = document.getElementById("home-pr-diff-changes");
const prDiffOpen = document.getElementById("home-pr-diff-open");
const prDiffClose = document.getElementById("home-pr-diff-close");

let prState = {
  connected: false,
  reviewRequested: [],
  authored: [],
  message: "Connect GitHub in Settings to view pull requests.",
};
let prActiveTab = "review";
let prDiffContext = null;
let pendingDiffPrId = "";

function formatCheckLabel(status) {
  if (status === "passing") return "Passing";
  if (status === "failing") return "Failing";
  if (status === "pending") return "Pending";
  if (status === "skipped") return "Skipped";
  return "";
}

function renderChecksPanel(pr) {
  if (!prChecksEl) return;
  if (!pr || !Array.isArray(pr.checks) || !pr.checks.length) {
    prChecksEl.hidden = true;
    prChecksEl.replaceChildren();
    return;
  }
  const passed = pr.checks.filter((c) => c.status === "passing").length;
  const header = document.createElement("div");
  header.className = "pr-checks-header";
  const title = document.createElement("strong");
  title.textContent = `CI/CD checks · ${pr.repository} #${pr.number}`;
  const summary = document.createElement("span");
  summary.className = "muted";
  summary.textContent = `${passed}/${pr.checks.length} passing`;
  header.append(title, summary);

  const list = document.createElement("ul");
  list.className = "pr-checks-list";
  for (const check of pr.checks) {
    const item = document.createElement("li");
    item.className = `pr-check-item pr-status-${check.status}`;
    const name = document.createElement("span");
    name.className = "pr-check-name";
    name.textContent = check.name;
    const state = document.createElement("span");
    state.className = "pr-check-state";
    state.textContent = formatCheckLabel(check.status);
    item.append(name, state);
    list.append(item);
  }
  prChecksEl.replaceChildren(header, list);
  prChecksEl.hidden = false;
}

function renderPullRequests(state) {
  if (state) prState = state;
  if (!prListEl) return;
  if (prTabReview) {
    prTabReview.setAttribute("aria-selected", String(prActiveTab === "review"));
    prTabReview.textContent = `Review requested (${prState.reviewRequested.length})`;
  }
  if (prTabAuthored) {
    prTabAuthored.setAttribute(
      "aria-selected",
      String(prActiveTab === "authored"),
    );
    prTabAuthored.textContent = `Authored (${prState.authored.length})`;
  }
  if (prChecksEl) prChecksEl.hidden = true;
  prListEl.replaceChildren();

  if (!prState.connected || prState.message) {
    const empty = document.createElement("p");
    empty.className = "muted";
    empty.textContent =
      prState.message || "Connect GitHub in Settings to view pull requests.";
    prListEl.append(empty);
    return;
  }

  const items =
    prActiveTab === "review" ? prState.reviewRequested : prState.authored;
  if (!items.length) {
    const empty = document.createElement("p");
    empty.className = "muted";
    empty.textContent =
      prActiveTab === "review"
        ? "No open pull requests awaiting your review."
        : "No open pull requests authored by you.";
    prListEl.append(empty);
    return;
  }

  for (const pr of items) {
    const row = document.createElement("div");
    row.className = "pr-row";
    row.tabIndex = 0;
    row.addEventListener("mouseenter", () => renderChecksPanel(pr));
    row.addEventListener("focusin", () => renderChecksPanel(pr));

    const main = document.createElement("div");
    main.className = "pr-row-main";

    const top = document.createElement("div");
    top.className = "pr-row-top";
    const openBtn = document.createElement("button");
    openBtn.type = "button";
    openBtn.className = "pr-title-btn";
    openBtn.textContent = pr.title;
    openBtn.title = `Open ${pr.repository} #${pr.number} on GitHub`;
    openBtn.addEventListener("click", () =>
      vscode.postMessage({ type: "github.pullRequests.open", id: pr.id }),
    );
    top.append(openBtn);

    if (pr.draft) {
      const draft = document.createElement("span");
      draft.className = "pr-badge";
      draft.textContent = "Draft";
      top.append(draft);
    }
    if (pr.checkStatus && pr.checkStatus !== "none") {
      const badge = document.createElement("span");
      badge.className = `pr-badge pr-status-${pr.checkStatus}`;
      badge.textContent = formatCheckLabel(pr.checkStatus);
      top.append(badge);
    }

    const meta = document.createElement("div");
    meta.className = "pr-row-meta muted";
    meta.textContent = `${pr.repository} #${pr.number} · ${pr.author}${pr.team ? ` · team:${pr.team}` : ""}`;
    main.append(top, meta);

    const actions = document.createElement("div");
    actions.className = "pr-row-actions";
    const openExternalBtn = iconButton(
      "external",
      "Open pull request in browser",
      () =>
        vscode.postMessage({ type: "github.pullRequests.open", id: pr.id }),
    );
    const diffBtn = iconButton("diff", "View changed files and diff", () => {
      pendingDiffPrId = pr.id;
      vscode.postMessage({ type: "github.pullRequests.diff", id: pr.id });
    });
    actions.append(openExternalBtn, diffBtn);

    if (prActiveTab === "review") {
      const approveBtn = iconButton("check", "Approve pull request", () =>
        vscode.postMessage({
          type: "github.pullRequests.review",
          id: pr.id,
          decision: "approve",
        }),
      );
      approveBtn.classList.add("pr-action-approve");
      const changesBtn = iconButton("close", "Request changes", () =>
        vscode.postMessage({
          type: "github.pullRequests.review",
          id: pr.id,
          decision: "request_changes",
        }),
      );
      changesBtn.classList.add("pr-action-changes");
      actions.append(approveBtn, changesBtn);
    }

    row.append(main, actions);
    prListEl.append(row);
  }
}

function renderDiffFile(index) {
  if (!prDiffContext || !prDiffFiles || !prDiffPatch) return;
  const { files } = prDiffContext;
  prDiffFiles.replaceChildren();
  files.forEach((file, idx) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = idx === index ? "pr-diff-file active" : "pr-diff-file";
    btn.title = file.filename;
    const name = document.createElement("span");
    name.textContent = file.filename;
    const counts = document.createElement("span");
    counts.className = "pr-diff-counts";
    counts.textContent = `+${file.additions} -${file.deletions}`;
    btn.append(name, counts);
    btn.addEventListener("click", () => renderDiffFile(idx));
    prDiffFiles.append(btn);
  });

  prDiffPatch.replaceChildren();
  const active = files[index];
  if (!active || !active.patch) {
    prDiffPatch.textContent = active
      ? "No text patch available (binary or large file). Open on GitHub to view."
      : "No changed files.";
    return;
  }
  for (const line of active.patch.split("\n")) {
    const div = document.createElement("div");
    if (line.startsWith("+")) div.className = "pr-diff-add";
    else if (line.startsWith("-")) div.className = "pr-diff-del";
    else if (line.startsWith("@@")) div.className = "pr-diff-hunk";
    div.textContent = line;
    prDiffPatch.append(div);
  }
  if (active.truncated) {
    const note = document.createElement("div");
    note.className = "pr-diff-hunk";
    note.textContent = "… diff truncated. Open the PR on GitHub for full diff.";
    prDiffPatch.append(note);
  }
}

function renderPullRequestDiff(message) {
  if (!prDiffDialog || !message?.pr) return;
  if (pendingDiffPrId && message.pr.id !== pendingDiffPrId) return;
  prDiffContext = { pr: message.pr, files: message.files || [] };
  if (prDiffTitle)
    prDiffTitle.textContent = `${message.pr.repository} #${message.pr.number} · ${message.pr.title}`;
  if (prDiffStats) {
    const add = prDiffContext.files.reduce((s, f) => s + f.additions, 0);
    const del = prDiffContext.files.reduce((s, f) => s + f.deletions, 0);
    prDiffStats.textContent = `${prDiffContext.files.length} file${prDiffContext.files.length === 1 ? "" : "s"} changed (+${add} -${del})`;
  }
  const isReview = prState.reviewRequested.some(
    (item) => item.id === message.pr.id,
  );
  if (prDiffApprove) prDiffApprove.hidden = !isReview;
  if (prDiffChanges) prDiffChanges.hidden = !isReview;
  renderDiffFile(0);
  if (!prDiffDialog.open && typeof prDiffDialog.showModal === "function")
    prDiffDialog.showModal();
}

function renderPullRequestDiffError(message) {
  if (prDiffDialog && prDiffDialog.open) prDiffDialog.close();
  status.textContent = message || "Pull request diff could not be loaded.";
  status.dataset.error = "true";
}

if (prListEl) {
  prListEl.addEventListener("mouseleave", () => {
    if (prChecksEl) prChecksEl.hidden = true;
  });
}
if (prTabReview)
  prTabReview.addEventListener("click", () => {
    prActiveTab = "review";
    renderPullRequests();
  });
if (prTabAuthored)
  prTabAuthored.addEventListener("click", () => {
    prActiveTab = "authored";
    renderPullRequests();
  });
if (prRefreshBtn)
  prRefreshBtn.addEventListener("click", () =>
    vscode.postMessage({ type: "github.pullRequests.refresh" }),
  );
if (prDiffOpen)
  prDiffOpen.addEventListener("click", () => {
    if (!prDiffContext) return;
    vscode.postMessage({
      type: "github.pullRequests.open",
      id: prDiffContext.pr.id,
    });
  });
if (prDiffClose)
  prDiffClose.addEventListener("click", () => prDiffDialog?.close());
if (prDiffApprove)
  prDiffApprove.addEventListener("click", () => {
    if (!prDiffContext) return;
    prDiffDialog?.close();
    vscode.postMessage({
      type: "github.pullRequests.review",
      id: prDiffContext.pr.id,
      decision: "approve",
    });
  });
if (prDiffChanges)
  prDiffChanges.addEventListener("click", () => {
    if (!prDiffContext) return;
    prDiffDialog?.close();
    vscode.postMessage({
      type: "github.pullRequests.review",
      id: prDiffContext.pr.id,
      decision: "request_changes",
    });
  });
