const prEl = (id) =>
  typeof document.getElementById === "function"
    ? document.getElementById(id)
    : document.querySelector?.("#" + id) || null;
const prListEl = prEl("home-pr-list");
const prChecksEl = prEl("home-pr-checks");
const prTabReview = prEl("home-pr-tab-review");
const prTabAuthored = prEl("home-pr-tab-authored");
const prRefreshBtn = prEl("home-pr-refresh");
const prFilterToggle = prEl("home-pr-filter-toggle");
const prFilterBar = prEl("home-pr-filter-bar");
const prFilterAuthor = prEl("home-pr-filter-author");
const prFilterOrg = prEl("home-pr-filter-org");
const prFilterAge = prEl("home-pr-filter-age");
const prFilterStatus = prEl("home-pr-filter-status");
const prFilterReset = prEl("home-pr-filter-reset");
const prActiveFiltersEl = prEl("home-pr-active-filters");
const prAuthorsList = prEl("home-pr-authors");
const prOrgsList = prEl("home-pr-orgs");
const prDiffDialog = prEl("home-pr-diff-dialog");
const prDiffTitle = prEl("home-pr-diff-title");
const prDiffStats = prEl("home-pr-diff-stats");
const prDiffFiles = prEl("home-pr-diff-files");
const prDiffPatch = prEl("home-pr-diff-patch");
const prDiffApprove = prEl("home-pr-diff-approve");
const prDiffChanges = prEl("home-pr-diff-changes");
const prDiffOpen = prEl("home-pr-diff-open");
const prDiffClose = prEl("home-pr-diff-close");

let prState = {
  connected: false,
  reviewRequested: [],
  authored: [],
  message: "Connect GitHub in Settings to view pull requests.",
};
let prActiveTab = "review";
let prDiffContext = null;
let diffRequestId = 0;
const validPrOwner = (value) =>
  typeof value === "string" && /^[a-z0-9][a-z0-9_-]{0,38}$/i.test(value);
const validPrAge = (value) =>
  value === 0 || value === 7 || value === 14 || value === 30 || value === 90;
const validPrStatus = (value) =>
  ["all", "passing", "failing", "pending", "ready", "draft"].includes(value);
const defaultPrFilters = () => ({
  author: "",
  org: "",
  maxAgeDays: 30,
  status: "all",
});
let prFilters = (() => {
  const saved = typeof savedState === "object" ? savedState?.prFilters : null;
  if (!saved || typeof saved !== "object") return defaultPrFilters();
  return {
    author: validPrOwner(saved.author) ? saved.author : "",
    org: validPrOwner(saved.org) ? saved.org : "",
    maxAgeDays: validPrAge(saved.maxAgeDays) ? saved.maxAgeDays : 30,
    status: validPrStatus(saved.status) ? saved.status : "all",
  };
})();

function savePrFilters() {
  if (typeof savedState === "object" && savedState) {
    savedState.prFilters = { ...prFilters };
    vscode?.setState?.(savedState);
  }
}

function hostPrFilters() {
  return {
    author: prFilters.author,
    org: prFilters.org,
    maxAgeDays: prFilters.maxAgeDays,
  };
}

function syncPrFilterInputs() {
  if (prFilterAuthor) prFilterAuthor.value = prFilters.author;
  if (prFilterOrg) prFilterOrg.value = prFilters.org;
  if (prFilterAge) prFilterAge.value = String(prFilters.maxAgeDays);
  if (prFilterStatus) prFilterStatus.value = prFilters.status;
  const active =
    Boolean(prFilters.author) ||
    Boolean(prFilters.org) ||
    prFilters.maxAgeDays !== 30 ||
    prFilters.status !== "all";
  if (prFilterToggle) prFilterToggle.dataset.active = String(active);
  if (!prActiveFiltersEl) return;
  prActiveFiltersEl.replaceChildren();
  if (!active) {
    prActiveFiltersEl.hidden = true;
    return;
  }
  const chips = [];
  if (prFilters.author) chips.push(`author:${prFilters.author}`);
  if (prFilters.org) chips.push(`org:${prFilters.org}`);
  if (prFilters.maxAgeDays !== 30)
    chips.push(
      prFilters.maxAgeDays === 0 ? "All time" : `Last ${prFilters.maxAgeDays}d`,
    );
  if (prFilters.status !== "all") chips.push(`status:${prFilters.status}`);
  for (const label of chips) {
    const chip = document.createElement("span");
    chip.className = "pr-filter-chip";
    chip.textContent = label;
    prActiveFiltersEl.append(chip);
  }
  const clear = document.createElement("button");
  clear.type = "button";
  clear.className = "pr-filter-clear";
  clear.textContent = "Clear";
  clear.title = "Clear all pull request filters";
  clear.addEventListener("click", () => resetPrFilters());
  prActiveFiltersEl.append(clear);
  prActiveFiltersEl.hidden = false;
}

function populatePrFilterSuggestions(reviewList, authoredList) {
  const all = [...reviewList, ...authoredList];
  if (prAuthorsList) {
    const authors = [...new Set(all.map((p) => p.author).filter(Boolean))].sort();
    prAuthorsList.replaceChildren(
      ...authors.map((a) => {
        const opt = document.createElement("option");
        opt.value = a;
        return opt;
      }),
    );
  }
  if (prOrgsList) {
    const orgs = [
      ...new Set(
        all
          .map((p) =>
            typeof p.repository === "string" ? p.repository.split("/")[0] : "",
          )
          .filter(Boolean),
      ),
    ].sort();
    prOrgsList.replaceChildren(
      ...orgs.map((o) => {
        const opt = document.createElement("option");
        opt.value = o;
        return opt;
      }),
    );
  }
}

function matchesPrFilters(pr, tab) {
  if (
    prFilters.org &&
    typeof pr.repository === "string" &&
    pr.repository.split("/")[0].toLowerCase() !== prFilters.org.toLowerCase()
  )
    return false;
  if (
    tab === "review" &&
    prFilters.author &&
    typeof pr.author === "string" &&
    pr.author.toLowerCase() !== prFilters.author.toLowerCase()
  )
    return false;
  if (prFilters.status === "passing") return pr.checkStatus === "passing";
  if (prFilters.status === "failing")
    return pr.checkStatus === "failing" || pr.mergeReadiness === "conflicts";
  if (prFilters.status === "pending")
    return (
      pr.checkStatus === "pending" ||
      pr.mergeReadiness === "changes_requested"
    );
  if (prFilters.status === "ready") return pr.mergeReadiness === "ready";
  if (prFilters.status === "draft") return pr.draft === true;
  return true;
}

function setPrFilterBarOpen(open) {
  if (prFilterBar) prFilterBar.hidden = !open;
  if (prFilterToggle) prFilterToggle.setAttribute("aria-expanded", String(open));
}

function resetPrFilters() {
  prFilters = defaultPrFilters();
  savePrFilters();
  syncPrFilterInputs();
  setPrFilterBarOpen(false);
  renderPullRequests();
  vscode.postMessage({
    type: "github.pullRequests.refresh",
    filters: hostPrFilters(),
  });
}

function prRowStatus(pr) {
  if (pr.checkStatus === "failing" || pr.mergeReadiness === "conflicts") {
    return "failing";
  }
  if (
    pr.checkStatus === "pending" ||
    pr.mergeReadiness === "changes_requested"
  ) {
    return "pending";
  }
  if (pr.checkStatus === "passing" || pr.mergeReadiness === "ready") {
    return "passing";
  }
  return pr.draft ? "draft" : "neutral";
}

function formatCheckLabel(status) {
  if (status === "passing") return "Passing";
  if (status === "failing") return "Failing";
  if (status === "pending") return "Pending";
  if (status === "skipped") return "Skipped";
  return "";
}

function renderChecksPanel(pr, row) {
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
  if (row && prListEl && row.parentNode === prListEl) {
    prListEl.insertBefore(prChecksEl, row.nextSibling);
  }
  prChecksEl.hidden = false;
}

function renderPullRequests(state) {
  if (state) {
    if (!state.connected) {
      diffRequestId++;
      prDiffDialog?.close();
      prDiffContext = null;
    }
    prState = state.connected && state.message && prState.connected
      ? { ...prState, message: state.message } : state;
  }
  if (!prListEl) return;
  const reviewList = Array.isArray(prState.reviewRequested)
    ? prState.reviewRequested
    : [];
  const authoredList = Array.isArray(prState.authored) ? prState.authored : [];
  populatePrFilterSuggestions(reviewList, authoredList);
  syncPrFilterInputs();
  const visibleReview = reviewList.filter((pr) =>
    matchesPrFilters(pr, "review"),
  );
  const visibleAuthored = authoredList.filter((pr) =>
    matchesPrFilters(pr, "authored"),
  );
  if (prTabReview) {
    prTabReview.setAttribute("aria-selected", String(prActiveTab === "review"));
    prTabReview.textContent = `Review requested (${visibleReview.length}${prState.moreReviews ? "+" : ""})`;
  }
  if (prTabAuthored) {
    prTabAuthored.setAttribute(
      "aria-selected",
      String(prActiveTab === "authored"),
    );
    prTabAuthored.textContent = `Authored (${visibleAuthored.length}${prState.moreAuthored ? "+" : ""})`;
  }
  if (prChecksEl) prChecksEl.hidden = true;
  prListEl.replaceChildren();

  if (!prState.connected || prState.message) {
    const empty = document.createElement("p");
    empty.className = "muted";
    empty.textContent =
      prState.message || "Connect GitHub in Settings to view pull requests.";
    prListEl.append(empty);
    if (!prState.connected) return;
  }

  const items = prActiveTab === "review" ? visibleReview : visibleAuthored;
  if (!items.length) {
    if (prState.message) return;
    const hasFilter =
      Boolean(prFilters.author) ||
      Boolean(prFilters.org) ||
      prFilters.maxAgeDays !== 30 ||
      prFilters.status !== "all";
    const empty = document.createElement("p");
    empty.className = "muted";
    empty.textContent = hasFilter
      ? "No open pull requests match the current filters."
      : prActiveTab === "review"
        ? "No open pull requests awaiting your review."
        : "No open pull requests authored by you.";
    prListEl.append(empty);
    return;
  }

  for (const pr of items) {
    const row = document.createElement("div");
    row.className = "pr-row";
    row.dataset.status = prRowStatus(pr);
    row.tabIndex = 0;
    row.addEventListener("mouseenter", () => renderChecksPanel(pr, row));
    row.addEventListener("focusin", () => renderChecksPanel(pr, row));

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
      draft.className = "pr-badge pr-badge-draft";
      draft.textContent = "Draft";
      top.append(draft);
    }
    if (pr.checkStatus && pr.checkStatus !== "none") {
      const badge = document.createElement("span");
      badge.className = `pr-badge pr-status-${pr.checkStatus}`;
      badge.textContent = formatCheckLabel(pr.checkStatus);
      top.append(badge);
    }
    if (pr.mergeReadiness && pr.mergeReadiness !== "none") {
      const ready = document.createElement("span");
      const tone =
        pr.mergeReadiness === "ready"
          ? "passing"
          : pr.mergeReadiness === "conflicts"
            ? "failing"
            : "pending";
      ready.className = `pr-badge pr-status-${tone}`;
      ready.textContent =
        pr.mergeReadiness === "ready"
          ? "Ready"
          : pr.mergeReadiness === "conflicts"
            ? "Conflicts"
            : "Changes requested";
      top.append(ready);
    }

    const meta = document.createElement("div");
    meta.className = "pr-row-meta";
    const repoChip = document.createElement("span");
    repoChip.className = "pr-meta-repo";
    repoChip.textContent = `${pr.repository} #${pr.number}`;
    const authorChip = document.createElement("span");
    authorChip.className = "pr-meta-author";
    authorChip.textContent =
      pr.authorName && pr.authorName !== pr.author
        ? `${pr.authorName} (@${pr.author})`
        : pr.author;
    meta.append(repoChip, authorChip);
    if (pr.team) {
      const teamChip = document.createElement("span");
      teamChip.className = "pr-meta-team";
      teamChip.textContent = `team:${pr.team}`;
      meta.append(teamChip);
    }
    main.append(top, meta);

    const actions = document.createElement("div");
    actions.className = "pr-row-actions";
    const diffBtn = iconButton("diff", "View changed files and diff", () => {
      const requestId = ++diffRequestId;
      openPullRequestDiffLoading(pr);
      vscode.postMessage({ type: "github.pullRequests.diff", id: pr.id, requestId });
    });
    actions.append(diffBtn);

    if (prActiveTab === "review") {
      const approveBtn = iconButton("check", "Approve pull request", () =>
        vscode.postMessage({
          type: "github.pullRequests.review",
          id: pr.id,
          headSha: pr.headSha,
          decision: "approve",
        }),
      );
      approveBtn.classList.add("pr-action-approve");
      const changesBtn = iconButton("close", "Request changes", () =>
        vscode.postMessage({
          type: "github.pullRequests.review",
          id: pr.id,
          headSha: pr.headSha,
          decision: "request_changes",
        }),
      );
      changesBtn.classList.add("pr-action-changes");
      actions.append(approveBtn, changesBtn);
    }

    row.append(main, actions);
    prListEl.append(row);
  }
  if (prActiveTab === "review" ? prState.moreReviews : prState.moreAuthored) {
    const more = document.createElement("button");
    more.type = "button";
    more.textContent = "View all on GitHub";
    more.title = "Open full pull request list on GitHub";
    more.addEventListener("click", () =>
      vscode.postMessage({ type: "github.pullRequests.more", tab: prActiveTab }),
    );
    prListEl.append(more);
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
    note.textContent = "… diff incomplete or unavailable. Open the PR on GitHub for full diff.";
    prDiffPatch.append(note);
  }
}

function openPullRequestDiffLoading(pr) {
  if (!prDiffDialog || !pr) return;
  prDiffContext = { pr, files: [] };
  if (prDiffTitle)
    prDiffTitle.textContent = `${pr.repository} #${pr.number} · ${pr.title}`;
  if (prDiffStats) prDiffStats.textContent = "Loading changed files…";
  if (prDiffFiles) prDiffFiles.replaceChildren();
  if (prDiffPatch) prDiffPatch.textContent = "Loading diff from GitHub…";
  if (prDiffApprove) prDiffApprove.hidden = true;
  if (prDiffChanges) prDiffChanges.hidden = true;
  if (!prDiffDialog.open && typeof prDiffDialog.showModal === "function")
    prDiffDialog.showModal();
}

function renderPullRequestDiff(message) {
  if (!prDiffDialog || !message?.pr) return;
  if (message.requestId !== diffRequestId) return;
  prDiffContext = { pr: message.pr, files: message.files || [] };
  if (prDiffTitle)
    prDiffTitle.textContent = `${message.pr.repository} #${message.pr.number} · ${message.pr.title}`;
  if (prDiffStats) {
    const add = prDiffContext.files.reduce((s, f) => s + f.additions, 0);
    const del = prDiffContext.files.reduce((s, f) => s + f.deletions, 0);
    const shown = prDiffContext.files.length;
    prDiffStats.textContent = shown !== message.pr.changedFiles
      ? `Partial diff · Showing ${shown} of ${message.pr.changedFiles} files. Open GitHub for the full diff.`
      : `${prDiffContext.files.length} file${prDiffContext.files.length === 1 ? "" : "s"} changed (+${add} -${del})`;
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

function renderPullRequestDiffError({ message, requestId }) {
  if (requestId !== diffRequestId) return;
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
    vscode.postMessage({
      type: "github.pullRequests.refresh",
      filters: hostPrFilters(),
    }),
  );
if (prFilterToggle && prFilterBar)
  prFilterToggle.addEventListener("click", () => {
    setPrFilterBarOpen(prFilterBar.hidden);
  });
if (prFilterBar)
  prFilterBar.addEventListener("submit", (event) => {
    event.preventDefault();
    const author = (prFilterAuthor?.value || "").trim();
    const org = (prFilterOrg?.value || "").trim();
    if (author && !validPrOwner(author)) {
      prFilterAuthor?.setCustomValidity?.(
        "Use a valid GitHub login (letters, numbers, - or _).",
      );
      prFilterAuthor?.reportValidity?.();
      return;
    }
    prFilterAuthor?.setCustomValidity?.("");
    if (org && !validPrOwner(org)) {
      prFilterOrg?.setCustomValidity?.(
        "Use a valid GitHub organization or owner name.",
      );
      prFilterOrg?.reportValidity?.();
      return;
    }
    prFilterOrg?.setCustomValidity?.("");
    const ageNum = Number(prFilterAge?.value ?? 30);
    const statusVal = prFilterStatus?.value || "all";
    prFilters = {
      author,
      org,
      maxAgeDays: validPrAge(ageNum) ? ageNum : 30,
      status: validPrStatus(statusVal) ? statusVal : "all",
    };
    savePrFilters();
    syncPrFilterInputs();
    setPrFilterBarOpen(false);
    renderPullRequests();
    vscode.postMessage({
      type: "github.pullRequests.refresh",
      filters: hostPrFilters(),
    });
  });
if (prFilterStatus)
  prFilterStatus.addEventListener("change", () => {
    const statusVal = prFilterStatus.value || "all";
    prFilters = {
      ...prFilters,
      status: validPrStatus(statusVal) ? statusVal : "all",
    };
    savePrFilters();
    syncPrFilterInputs();
    renderPullRequests();
  });
if (prFilterReset) prFilterReset.addEventListener("click", resetPrFilters);
syncPrFilterInputs();
if (prDiffOpen)
  prDiffOpen.addEventListener("click", () => {
    if (!prDiffContext) return;
    vscode.postMessage({
      type: "github.pullRequests.open",
      id: prDiffContext.pr.id,
    });
  });
if (prDiffDialog)
  prDiffDialog.addEventListener("close", () => {
    diffRequestId++;
    prDiffContext = null;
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
      headSha: prDiffContext.pr.headSha,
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
      headSha: prDiffContext.pr.headSha,
      decision: "request_changes",
    });
  });
