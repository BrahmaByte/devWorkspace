const tourSteps = [
  {
    page: "home",
    title: "Review today's work",
    text: "Work Deck opens when your VS Code window starts. Check the sprint deadline in Recent Jira tasks and look for overlaps in Today's schedule.",
  },
  {
    page: "settings",
    title: "Connect your services",
    text: "Expand How to get a token for Jira Data Center, Confluence Data Center or GitHub. Enter credentials in the VS Code prompts.",
  },
  {
    page: "jira",
    title: "Filter the work board",
    text: "In Filter, choose Open sprints to add the active-sprint condition, then select Apply to fetch matches. Select an issue for details and use the back arrow to return.",
  },
  {
    page: "calendar",
    title: "Plan your time and leave",
    text: "Select a date, time slot, or New entry to add a plan, holiday, or leave. Set allowances in Leave manager and check the selected year's remaining allowance in Leave balances.",
  },
  {
    page: "settings",
    title: "Import a JSON calendar",
    text: "In Local JSON calendars, choose Meetings and events or Yearly holidays and select a file. On Calendar, open Filters to choose a source or refresh it.",
  },
  {
    page: "workspace",
    title: "Open projects and repositories",
    text: "Add a folder in Project launcher and choose an IDE when opening it. In GitHub repositories, refresh, select an owner, and clone a repository into a local folder.",
  },
  {
    page: "notes",
    title: "Write a note",
    text: "Use the new-note icon and start typing. Notes save automatically. Select an existing note to edit it.",
  },
  {
    page: "knowledge",
    title: "Read and bookmark Confluence pages",
    text: "Search by text or enter a numeric page ID. Select a result to follow its links, open Focus Reader, or bookmark it in Notes.",
  },
  {
    page: "search",
    title: "Find saved work",
    text: "Use Search to find notes, projects, commands, and cached Jira or Confluence entries. Select the back arrow or press Escape to return to the previous page.",
  },
];
// Keep these highlights aligned with the published version's release notes.
const updateSteps = [
  {
    page: "knowledge",
    title: "Find a Confluence page by ID",
    text: "Enter a numeric page ID in Knowledge search. Select the matching page, then open its details dropdown for Focus Reader or Download.",
  },
  {
    page: "notes",
    title: "Open a saved Confluence page",
    text: "Select a Confluence bookmark and use the external-link button to open it in your browser. Work Deck preserves your site's installation path.",
  },
  {
    page: "settings",
    title: "Reconnect Confluence",
    text: "Use Connect Confluence in Settings to replace your token. Work Deck reloads open Confluence documents after the new connection succeeds.",
  },
];
