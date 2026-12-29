(()=>{const vscode=acquireVsCodeApi(),savedState=vscode.getState()||{},status=document.querySelector(".status");let jiraDisplayName="";
/* @slot requestIdScript */
/* @slot jiraDetailScript */
/* @slot knowledgeReaderScript */
/* @slot jiraReaderScript */
/* @slot searchScript */
const setTheme=theme=>{const safeTheme=theme==="dark"?"dark":"light";document.documentElement.dataset.theme=safeTheme;const toggle=document.querySelector("#theme-toggle"),isLight=safeTheme==="light",label=isLight?"Switch to dark mode":"Switch to light mode";toggle.setAttribute("aria-label",label);toggle.title=label;toggle.setAttribute("aria-pressed",String(isLight));toggle.querySelector("use").setAttribute("href",isLight?"#i-moon":"#i-sun");savedState.theme=safeTheme;vscode.setState(savedState)};const updateClock=()=>{const now=new Date(),hour=now.getHours();document.querySelector("#greeting").textContent=(hour<12?"Good morning":hour<18?"Good afternoon":"Good evening")+(jiraDisplayName?", "+jiraDisplayName:"");document.querySelector("#clock").textContent=new Intl.DateTimeFormat(undefined,{weekday:"short",month:"short",day:"2-digit",hour:"numeric",minute:"2-digit"}).format(now)};
/* @slot buttonsScript */
/* @slot workspaceScript */
/* @slot dashboardInteractionsScript */
function openRecentIssue(issue) {
  jiraBoardController.highlight(issue);
  selectPage("jira");
  vscode.postMessage({ type: "navigation.select", page: "jira" });
}
function openConfluenceBookmark(id, title, noteId) {
  knowledgeController.requestFocusReader(id, title, noteId);
}
const homeController = (() => {
  /* @slot homeScript */
  return {
    render: renderHome,
    renderCalendarCards,
    finishUrlGroupEdit,
    clearRecentJira,
    renderPullRequests,
    getPullRequestFilters: hostPrFilters,
    renderPullRequestDiff,
    renderPullRequestDiffError,
  };
})();
/* @slot cardLayoutsScript */
initializeCardLayouts();
const jiraBoardController = (() => {
  /* @slot jiraBoardScript */
  return { receive, highlight };
})();
/* @slot notesScript */
const showError = () => {
  status.textContent = "Work Deck encountered an error.";
  status.dataset.error = "true";
};
/* @slot navigationScript */
const selectPage = createNavigation({
  document,
  flushAutosave: notesController.flushAutosave,
  send: (message) => vscode.postMessage(message),
});

/* @slot calendarScript */
/* @slot jsonCalendarScript */
/* @slot githubScript */
/* @slot walkthroughScript */
/* @slot dashboardZoomScript */
setTheme(savedState.theme);updateClock();window.setInterval(updateClock,1000);document.querySelector("#theme-toggle").addEventListener("click",()=>setTheme(document.documentElement.dataset.theme==="dark"?"light":"dark"));window.addEventListener("error",showError);window.addEventListener("unhandledrejection",showError);
/* @slot settingsScript */
/* @slot hostMessagesScript */
vscode.postMessage({ type: "github.status" });
vscode.postMessage({type:"shell.ready"})})();
