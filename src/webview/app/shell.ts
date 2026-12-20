import {
  calendarHtml,
  calendarScript,
  calendarStyles,
  jsonCalendarScript,
} from "./calendarScript";
import { githubStyles, githubScript } from "./githubScript";
import { randomBytes } from "node:crypto";
import {
  dashboardInteractionsScript,
  dashboardInteractionsStyles,
} from "./dashboardInteractionsScript";
import { userEnvironmentScript } from "./userEnvironmentScript";
import { dashboardZoomScript } from "./dashboardZoomScript";
import { jiraReaderScript } from "./jiraReaderScript";
import {
  knowledgeReaderLinkStyles,
  knowledgeReaderScript,
} from "./knowledgeReaderScript";
import { walkthroughScript, walkthroughStyles } from "./walkthroughScript";

import { asset, template } from "./assets";

function tokenHelp(product: "Jira" | "Confluence" | "GitHub"): string {
  const menu = product === "Jira" ? "Profile" : "Settings";
  const steps =
    product === "GitHub"
      ? `<ol><li>On GitHub.com, open your avatar menu → <strong>Settings</strong> → <strong>Developer settings</strong> → <strong>Personal access tokens</strong>. See <button id="github-token-docs" type="button" class="credential-help-link" title="Open GitHub token documentation in your browser">GitHub’s token instructions</button>.</li><li>Create a <strong>fine-grained token</strong>. Select the repository owner and repositories. Grant read access to <strong>Metadata</strong> and <strong>Contents</strong> for private clones. Request organization approval if required. If using a classic token with an SSO organization, use <strong>Configure SSO</strong> to authorize it.</li><li>In <strong>Settings → GitHub</strong>, select <strong>Configure GitHub PAT</strong> (pencil) and paste the token into the masked VS Code prompt.</li><li>In <strong>Workspace → GitHub repositories</strong>, refresh the list and choose your account or organization.</li></ol>`
      : `<ol><li>In ${product}, open your avatar menu and select <strong>${menu}</strong> → <strong>Personal access tokens</strong>.</li><li>Select <strong>Create token</strong>, name it, and copy the generated token.</li><li>In Work Deck, select <strong>Connect ${product}</strong> (✓) and paste the token into the masked VS Code prompt.</li></ol>`;
  return `<details class="credential-help" id="${product.toLowerCase()}-credential-help"><summary>How to get a token</summary><p><strong>${product === "GitHub" ? "GitHub.com" : "Data Center / Enterprise"}</strong></p>${steps}</details>`;
}

export function createWebviewHtml(cspSource: string, logoUri = ""): string {
  const nonce = randomBytes(16).toString("base64");
  const styles = template("styles/main.css", {
    buttons: asset("components/buttons.css"),
    tokens: asset("styles/tokens.css"),
    walkthroughStyles,
    calendarStyles,
    githubStyles,
    knowledgeReaderLinkStyles,
    dashboardInteractionsStyles,
  });
  const script = template("main.js", {
    buttonsScript: asset("components/buttons.js"),
    knowledgeReaderScript,
    jiraReaderScript,
    dashboardInteractionsScript,
    calendarScript,
    jsonCalendarScript,
    githubScript,
    walkthroughScript,
    userEnvironmentScript,
    dashboardZoomScript,
  });
  return template("index.html", {
    nonce,
    cspSource,
    logoUri,
    icons: asset("components/icons.svg"),
    calendarHtml,
    styles,
    script,
    jiraStyles: asset("styles/jiraPaging.css"),
    jiraHelp: tokenHelp("Jira"),
    confluenceHelp: tokenHelp("Confluence"),
    githubHelp: tokenHelp("GitHub"),
  });
}
