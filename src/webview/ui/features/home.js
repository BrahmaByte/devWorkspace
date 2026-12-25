/* @part urls */
/* @part jira */
/* @part schedule */
/* @part pullRequests */

const renderHome = (state) => {
  renderUrlGroups(state.urlGroups || []);
  renderRecentJira(
    state.recentJiraIssues || [],
    state.recentJiraMessage,
    state.recentJiraSprints || [],
  );
  renderCalendarCards(state);
};

function clearRecentJira() {
  renderRecentJira([], "Connect Jira from Settings to load recent work.");
}
