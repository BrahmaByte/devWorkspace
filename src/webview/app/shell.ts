import {
  calendarHtml,
  calendarScript,
  calendarStyles,
  jsonCalendarScript,
} from "./calendarScript";
import { githubStyles, githubScript, pullRequestStyles } from "./githubScript";
import { randomBytes } from "node:crypto";
import {
  jiraBoardScript,
  dashboardInteractionsScript,
  dashboardInteractionsStyles,
} from "./dashboardInteractionsScript";
import { dashboardZoomScript } from "./dashboardZoomScript";
import { jiraReaderScript } from "./jiraReaderScript";
import {
  knowledgeReaderLinkStyles,
  knowledgeReaderScript,
} from "./knowledgeReaderScript";
import { walkthroughScript, walkthroughStyles } from "./walkthroughScript";

import { asset, template } from "./assets";

import { tokenHelp } from "../ui/components/tokenHelp";

let cachedStyles: string | undefined;
let cachedScript: string | undefined;

export function createWebviewHtml(cspSource: string, logoUri = ""): string {
  const nonce = randomBytes(16).toString("base64");
  const styles = (cachedStyles ??= template("styles/main.css", {
    buttons: asset("components/buttons.css"),
    tokens: asset("styles/tokens.css"),
    walkthroughStyles,
    calendarStyles,
    githubStyles,
    pullRequestStyles,
    knowledgeReaderLinkStyles,
    dashboardInteractionsStyles,
  }));
  const script = (cachedScript ??= template("main.js", {
    requestIdScript: asset("features/requestId.js"),
    hostMessagesScript: asset("features/hostMessages.js"),
    cardLayoutsScript: asset("features/cardLayouts.js"),
    homeScript: asset("features/home.js"),
    workspaceScript: asset("features/workspace.js"),
    notesScript: asset("features/notes.js"),
    jiraBoardScript,
    jiraDetailScript: asset("features/jiraDetail.js"),
    navigationScript: asset("features/navigation.js"),
    searchScript: asset("features/search.js"),
    settingsScript: asset("features/settings.js"),
    buttonsScript: asset("components/buttons.js"),
    knowledgeReaderScript,
    jiraReaderScript,
    dashboardInteractionsScript,
    calendarScript,
    jsonCalendarScript,
    githubScript,
    walkthroughScript,
    dashboardZoomScript,
  }));
  return template("index.html", {
    nonce,
    cspSource,
    logoUri,
    homeView: asset("views/home.html"),
    workspaceView: asset("views/workspace.html"),
    notesView: asset("views/notes.html"),
    jiraView: asset("views/jira.html"),
    knowledgeView: asset("views/knowledge.html"),
    searchView: asset("views/search.html"),
    icons: asset("components/icons.svg"),
    calendarHtml,
    styles,
    script,
    jiraStyles: asset("styles/jiraPaging.css"),
    settingsView: template("views/settings.html", {
      jiraHelp: tokenHelp("Jira"),
      confluenceHelp: tokenHelp("Confluence"),
      githubHelp: tokenHelp("GitHub"),
    }),
  });
}
