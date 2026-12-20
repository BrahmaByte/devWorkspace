import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Script } from "node:vm";

import { createWebviewHtml } from "../../src/webview/app/shell";
import { dashboardInteractionsScript } from "../../src/webview/app/dashboardInteractionsScript";

void describe("Webview shell", () => {
  void it("uses matching inline token guides for Jira, Confluence and GitHub", () => {
    const html = createWebviewHtml("vscode-webview://test");
    assert.doesNotMatch(html, /id="(?:jira|confluence)-name"/u);
    for (const provider of ["jira", "confluence"]) {
      const form = html.match(
        new RegExp(`<form id="${provider}-form"[^>]*>(.*?)</form>`, "u"),
      )?.[1];
      assert.ok(form);
      assert.equal([...form.matchAll(/<input\b/gu)].length, 1);
      assert.match(
        form,
        new RegExp(
          `id="${provider}-refresh"[^>]*><svg[^>]*><use href="#i-refresh"`,
          "u",
        ),
      );
      assert.ok(
        form.includes(`aria-describedby="${provider}-credential-help"`),
      );
      assert.ok(
        form.includes(
          `<details class="credential-help" id="${provider}-credential-help"><summary>How to get a token</summary>`,
        ),
      );
      assert.match(form, /Data Center \/ Enterprise/u);
      assert.match(
        form,
        provider === "jira"
          ? /<strong>Profile<\/strong>/u
          : /<strong>Settings<\/strong>/u,
      );
      assert.match(
        form,
        /Personal access tokens.*Create token.*masked VS Code prompt/u,
      );
      assert.doesNotMatch(
        form,
        /Cloud|Atlassian API tokens|atlassian-token-link/iu,
      );
    }
    assert.doesNotMatch(
      html,
      /jira-connection-guide|jira-connection-help|atlassian\.tokenHelp/u,
    );
    assert.match(
      html,
      /<article id="github-settings"[^>]*>.*?<details class="credential-help" id="github-credential-help"><summary>How to get a token<\/summary>.*?id="github-token-docs".*?<strong>Configure GitHub PAT<\/strong>.*?<\/details>/u,
    );
    assert.doesNotMatch(html, /github-connection-guide|How to connect GitHub/u);
  });
  void it("keeps calendar import controls grouped on wide cards", () => {
    const html = createWebviewHtml("vscode-webview://test");
    assert.ok(
      html.includes(
        "grid-template-columns:minmax(0,15rem) auto auto;justify-content:start",
      ),
    );
    assert.ok(html.includes("@container json-import (max-width:26rem)"));
  });
  void it("shares the Choose file gradient across primary actions", () => {
    const html = createWebviewHtml("vscode-webview://test");
    const selector = html.match(
      /:is\(([^{}]*primary-icon-button[^{}]+)\)\s*\{\s*background: var\(--primary-gradient\)/u,
    )?.[1];
    assert.ok(selector);
    for (const action of [
      ".primary-icon-button",
      ".workspace-item-actions .icon-button",
      ".home-action",
      ".meeting-action",
      ".walkthrough-next",
      '.calendar-form button[type="submit"]',
      '.calendar-types button[type="submit"]',
    ])
      assert.ok(selector.includes(action), action);
    assert.match(
      html,
      /&:hover:not\(:disabled\)\s*\{\s*background: var\(--primary-hover-gradient\)/u,
    );
    assert.match(html, /&:disabled\s*\{\s*opacity:/u);
  });
  void it("gives each button in the dashboard markup a nonempty hover hint", () => {
    const html = createWebviewHtml("vscode-webview://test");
    const buttons = [...html.matchAll(/<button\b[^>]*>/gu)];
    assert.ok(buttons.length > 0);
    for (const [button] of buttons) {
      assert.match(button, /\btitle="[^"]+"/u, button);
    }
  });

  void it("runs saved-filter loading, text-only labels, selection, failure recovery and connection clearing", () => {
    const harness = String.raw`
      const controls=new Map(),messages=[],handlers={};
      const element=()=>({value:"",maxLength:500,textContent:"",children:[],disabled:false,listeners:{},addEventListener(name,fn){this.listeners[name]=fn},append(child){this.children.push(child)},replaceChildren(){this.children=[]}});
      const document={querySelector(id){if(!controls.has(id))controls.set(id,element());return controls.get(id)},createElement:element};
      const window={addEventListener(name,fn){handlers[name]=fn}},vscode={postMessage(message){messages.push(message)}};
      let jiraFilterBase,jiraBoardSelections,jiraQueryDraft,jiraSubmittedQuery,latestJiraState;
      const jiraQueryInput=document.querySelector("#jira-search-query");
      const refreshJiraBoardFilters=()=>{},renderJiraFieldOptions=()=>{};
    `;
    const source =
      dashboardInteractionsScript.slice(
        dashboardInteractionsScript.indexOf(
          "function resetJiraFieldSelections",
        ),
        dashboardInteractionsScript.indexOf("function receiveJiraQuery"),
      ) +
      dashboardInteractionsScript.slice(
        dashboardInteractionsScript.indexOf("const savedFilters ="),
      );
    new Script(
      harness +
        source +
        String.raw`
      loadFilters.listeners.click();assert.equal(loadFilters.disabled,true);assert.equal(messages[0].type,"jira.filters");
      handlers.message({data:{type:"jira.filters",filters:[{id:"42",name:"<img onerror=bad()>",jql:"project = DEV ORDER BY updated DESC"}]}});
      assert.equal(loadFilters.disabled,false);assert.equal(savedFilters.children[1].textContent,"<img onerror=bad()>");
      savedFilters.value="42";savedFilters.listeners.change();assert.equal(messages[1].query,"project = DEV ORDER BY updated DESC");
      savedFilters.value="42 OR true";savedFilters.listeners.change();assert.equal(messages.length,2);
      handlers.message({data:{type:"jira.filters",filters:[],message:"Denied"}});assert.equal(document.querySelector("#jira-message").textContent,"Denied");
      handlers.message({data:{type:"jira.state",state:{connection:{id:"other",baseUrl:"https://other.test"}}}});assert.equal(savedFilters.children.length,1);
    `,
    ).runInNewContext({ assert });
  });
  void it("renders saved filter labels as text and keeps both macro sanitizers aligned", () => {
    const html = createWebviewHtml("vscode-webview://test");
    assert.match(html, /id="jira-saved-filters"/u);
    assert.match(html, /option.textContent = filter.name/u);
    assert.match(html, /reader-macro-\(panel\|status\|code\)/u);
    assert.match(html, /"DETAILS","SUMMARY"/u);
  });
  void it("aligns board search and field filters without a preset dropdown or duplicate group heading", () => {
    const html = createWebviewHtml("vscode-webview://test");
    assert.match(html, /id="jira-board-search"[^>]+maxlength="200"/u);
    assert.match(
      html,
      /id="jira-filter-toggle"[^>]+aria-controls="jira-filter-popover"/u,
    );
    assert.match(html, /id="jira-filter-clear"/u);
    assert.match(html, /\.jira-board-toolbar\{[^}]+padding:\.8rem 1rem 0/u);
    assert.match(
      html,
      /grid-template-columns:minmax\(6rem,9rem\) minmax\(0,1fr\)/u,
    );
    assert.doesNotMatch(
      html,
      /jira-preset|jira-quick-filters|detailName\.textContent|detailHeader\.append\(detailTitle/u,
    );
  });
  void it("omits redundant page headings while keeping accessible navigation and compact group editing", () => {
    const html = createWebviewHtml("vscode-webview://test");
    assert.doesNotMatch(
      html,
      /<h1(?: id="notes-heading")?>(?:Home|Global search|Jira|Workspace|Notes|Knowledge|Settings)<\/h1>/u,
    );
    assert.doesNotMatch(html, /#notes-heading|home-heading/u);
    for (const name of [
      "Home",
      "Jira",
      "Workspace",
      "Notes",
      "Knowledge",
      "Settings",
      "Global search",
    ])
      assert.ok(html.includes(`<section role="region" aria-label="${name}"`));
    assert.match(
      html,
      /\.url-group-summary\{grid-template-columns:minmax\(0,1fr\) auto 2\.2rem\}/u,
    );
    assert.match(
      html,
      /\.url-group-summary>\.icon-button\{[^}]+width:2\.2rem/u,
    );
    assert.match(
      html,
      /summary\.append\(iconButton\("edit","Edit "\+group\.name/u,
    );
    assert.doesNotMatch(
      html,
      /actions\.append\(iconButton\("edit","Edit "\+group\.name/u,
    );
    assert.doesNotMatch(
      html,
      /\[aria-label="(?:Jira|Workspace|Notes|Knowledge)" data-page=/u,
    );
    assert.match(html, /<symbol id="i-help"/u);
  });
  void it("debounces full-text wiki suggestions and ignores obsolete results while progressively updating focus media", () => {
    const html = createWebviewHtml("vscode-webview://test");
    assert.match(html, /Search by text or page ID/u);
    assert.match(html, /setTimeout\(\(\)=>searchWiki\(\),350\)/u);
    assert.match(html, /clearTimeout\(wikiSearchTimer\);searchWiki\(true\)/u);
    assert.match(
      html,
      /state\.query!==document\.querySelector\("#confluence-query"\)\.value\.trim\(\)/u,
    );
    assert.match(html, /Loading image or diagram/u);
    assert.match(
      html,
      /readerPageId===documentData\.page\.id&&readerDialog\.open\)renderReader\(documentData\)/u,
    );
  });
  void it("accepts the slim Home payload and preserves the separate current Jira task", () => {
    const html = createWebviewHtml("vscode-webview://test");
    assert.ok(
      html.includes(
        "Array.isArray(message.state.stickyNotes)&&Array.isArray(message.state.urlGroups)&&Array.isArray(message.state.developerApplications)",
      ),
    );
    assert.doesNotMatch(
      html,
      /message\.state\.(favouriteProjects|recentResources|quickCommands|currentProject)/u,
    );
    assert.match(html, /Recent Jira tasks/u);
  });
  void it("offers extension-only network configuration without credential fields", () => {
    const html = createWebviewHtml("vscode-webview://test");
    assert.match(html, /Network proxy/u);
    assert.match(html, /Configure extension-only proxy/u);
    assert.match(html, /Jira, Confluence and GitHub/u);
    assert.match(html, /type:"network.configure"/u);
    assert.doesNotMatch(html, /id="proxy-password"/u);
  });
  void it("unlocks GitHub controls before validating an error response", () => {
    const html = createWebviewHtml("vscode-webview://test");
    assert.match(
      html,
      /incoming\?\.type!=='github\.state'\)return;lock\(false\);if\(!Array\.isArray/u,
    );
    assert.match(
      html,
      /GitHub response could not be displayed\. Retry when ready/u,
    );
    assert.match(html, /type:'github\.discoverMore'/u);
    assert.match(html, /discover\.hidden=!state\.hasMoreOrganizations/u);
  });
  void it("renders the extension logo from an authorized Webview URI", () => {
    const html = createWebviewHtml(
      "vscode-webview://test",
      "vscode-webview://test/assets/devdashboardv1-icon.png",
    );

    assert.match(
      html,
      /<img src="vscode-webview:\/\/test\/assets\/devdashboardv1-icon\.png" alt="Work Deck"/u,
    );
  });

  void it("emits syntactically valid inline scripts", () => {
    const html = createWebviewHtml("vscode-webview://test");
    const scripts = [...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/gu)];

    assert.ok(scripts.length > 0);
    for (const script of scripts) {
      assert.doesNotThrow(() => new Script(script[1] ?? ""));
    }
  });

  void it("renders the Work Deck placeholder", () => {
    const html = createWebviewHtml("vscode-webview://test");

    assert.match(html, /id="greeting" class="brand"><\/p>/);
    assert.match(html, /<header class="app-header">/);
    assert.match(html, /Sticky notes/);
    for (const area of [
      "Home",
      "Jira",
      "Workspace",
      "Notes",
      "Knowledge",
      "Settings",
    ]) {
      assert.match(html, new RegExp(`>${area}<`));
    }
  });

  void it("provides a persistent global theme toggle and live header clock", () => {
    const html = createWebviewHtml("vscode-webview://test");

    assert.match(html, /id="theme-toggle"/);
    assert.match(html, /id="clock"/);
    assert.match(
      html,
      /jiraDisplayName=state.connection&&state.currentUser\?\.displayName/u,
    );
    assert.match(html, /jiraDisplayName\?", "\+jiraDisplayName/u);
    assert.match(html, /\.clock\{font-size:var\(--type-heading\)/u);
    assert.match(html, /id="zoom-in"/u);
    assert.match(html, /id="zoom-out"/u);
    assert.match(html, /id="zoom-reset"/u);
    assert.match(html, /id="zoom-widget"/u);
    assert.match(html, /id="zoom-minimize"/u);
    assert.match(html, /position:fixed;right:1rem;z-index:50/u);
    assert.match(html, /border:2px dotted/u);
    assert.match(html, /\.sticky::before/u);
    assert.match(html, /dashboard-grid>\.dashboard-card\{height:20rem/u);
    assert.match(html, /className="settings-surface"/u);
    assert.match(html, /section\.id="settings-category-"\+tone/u);
    assert.match(
      html,
      /settingsGrid\.replaceChildren\(surface\);initializeCardLayouts\(\)/u,
    );
    assert.match(html, /card\.matches\("\.settings-grid \.jira-card"\)/u);
    assert.match(html, /settingsCategory\("Connections"/u);
    assert.match(html, /settingsCategory\("Development"/u);
    assert.match(html, /settingsCategory\("Network"/u);
    assert.match(html, /section\.dataset\.tone=tone/u);
    assert.match(html, /--settings-tone:#22a284/u);
    assert.match(html, /--settings-tone:#d8891f/u);
    assert.match(html, /grid-template-rows:3\.75rem/u);
    assert.match(html, /Toggle full-screen focus mode/u);
    assert.match(html, /type:"shell\.fullscreen"/u);
    assert.match(html, /id="i-video"/u);
    assert.match(html, /Join Teams or Zoom meeting/u);
    assert.match(html, /Join meeting/u);
    assert.ok(
      html.includes("const iconButton =") &&
        html.indexOf("const iconButton =") <
          html.indexOf("const fullscreenToggle=iconButton"),
      "header controls must initialize after the shared icon button helper",
    );
    assert.match(html, /--saved-card-height/u);
    assert.match(
      html,
      /height:auto;min-height:var\(--saved-card-height,20rem\)/u,
    );
    assert.match(html, /vscode\.getState\(\)/);
    assert.match(html, /vscode\.setState/);
    assert.match(html, /setInterval\(updateClock,1000\)/);
    assert.match(html, /grid-column:2/);
    assert.match(html, /grid-row:1\/-1/);
    assert.match(html, /linear-gradient/);
    assert.match(html, /radial-gradient/);
  });

  void it("keeps Home focused on requested dashboard cards", () => {
    const html = createWebviewHtml("vscode-webview://test");
    const homeMarkup =
      html.match(/data-view="home">([\s\S]*?)<\/section>/u)?.[1] ?? "";

    assert.match(homeMarkup, /class="dashboard-card sticky-widget"/);
    assert.match(homeMarkup, /Recent Jira tasks/);
    assert.match(homeMarkup, /Next meeting/);
    assert.match(homeMarkup, /Today's schedule/);
    assert.match(html, /calendar\.json\.open/);
    assert.match(html, /className='meeting-card-body'/u);
    assert.match(html, /className='schedule-timeline'/u);
    assert.match(html, /Organizer/u);
    assert.match(html, /Attendees/u);
    assert.match(html, /Platform: /u);
    assert.match(html, /\.layout-card:has\(#home-jira\)\{overflow:hidden\}/u);
    assert.match(
      html,
      /#home-jira \.home-row\{max-width:100%;min-width:0;overflow:hidden/u,
    );
    assert.match(html, /#home-jira \.home-row-copy\{flex:1;max-width:100%\}/u);
    assert.match(homeMarkup, /Developer apps/);
    assert.doesNotMatch(
      html,
      /Current project|Quick actions|Favourite projects|Recent resources/,
    );
    assert.doesNotMatch(homeMarkup, /id="global-search"/);
    assert.match(html, /message\?\.type==="home\.state"/);
    assert.match(html, /renderHome=/);
    assert.doesNotMatch(
      html,
      /Sukanto|Jira OK|Confluence OK|Security Month|GCP Dev|Personal Desk/,
    );
    assert.match(html, /class="notes-browser"/);
    assert.match(html, /class="note-editor"/);
  });
  void it("omits Confluence Team Calendar controls while retaining local JSON calendars", () => {
    const html = createWebviewHtml("vscode-webview://test");
    assert.doesNotMatch(
      html,
      /team-calendar-connect|Confluence Team Calendars|calendar\.source\.connect/u,
    );
    assert.match(html, /Local JSON calendars/u);
    assert.match(html, /Imported calendars/u);
    assert.match(html, /Choose file/u);
    assert.match(html, /@container json-import/u);
    assert.match(html, /json-source-actions/u);
  });

  void it("uses circular native color inputs and labelled sticky note swatches", () => {
    const html = createWebviewHtml("vscode-webview://test");
    assert.match(
      html,
      /input\[type="color"\]::-webkit-color-swatch\{[^}]*border-radius:50%/u,
    );
    assert.match(html, /#sticky-color input\{[^}]*border-radius:50%/u);
    for (const color of ["yellow", "blue", "green", "pink"]) {
      assert.ok(
        html.includes(
          `type="radio" name="stickyColor" value="${color}" aria-label=`,
        ),
      );
    }
  });

  void it("provides secure developer application lifecycle controls", () => {
    const html = createWebviewHtml("vscode-webview://test");

    assert.match(html, /id="developer-app-add"/);
    assert.match(html, /type:"apps\.browse"/);
    assert.match(html, /type:running\?"apps\.close":"apps\.launch"/);
    assert.match(html, /type:"apps\.delete"/);
    assert.match(html, /application\.status==="running"/);
    assert.match(html, /<symbol id="i-play"/);
    assert.match(html, /<symbol id="i-stop"/);
    assert.doesNotMatch(html, /application\.executablePath|application\.pid/);
  });

  void it("provides fixed sticky previews, URL groups, and persistent card layouts", () => {
    const html = createWebviewHtml("vscode-webview://test");
    assert.match(html, /height:8rem/);
    assert.match(html, /URL groups/);
    assert.match(html, /type:"urls\.openAll"/);
    assert.match(html, /type:"urls\.open"/);
    assert.match(html, /className="url-group-detail"/);
    assert.match(html, /className="url-group-count"/);
    assert.match(html, /detailHeader\.append\(actions\)/u);
    assert.match(html, /\.url-group:hover \.url-group-detail/);
    assert.match(html, /<symbol id="i-link"/);
    assert.match(html, /<symbol id="i-external"/);
    assert.match(html, /initializeCardLayouts/);
    assert.match(html, /card.addEventListener\("pointerdown"/);
    assert.match(html, /cardLayouts/);
    assert.match(
      html,
      /iconButton\("grip","Drag to rearrange card",\(\)=>\{\}\)/,
    );
    assert.match(html, /handle\.draggable=true/);
    assert.match(html, /event\.key==="ArrowUp"/);
    assert.match(html, /persistCardOrder/);
  });

  void it("uses nonce-restricted scripts and styles", () => {
    const html = createWebviewHtml("vscode-webview://test");

    assert.match(html, /default-src 'none'/);
    assert.match(html, /style-src vscode-webview:\/\/test 'nonce-[^']+'/);
    assert.match(html, /script-src 'nonce-[^']+'/);
    assert.match(html, /<script nonce="[^"]+">/);
    assert.doesNotMatch(html, /(?:src|href)="https?:\/\//);
    assert.doesNotMatch(html, /\bfetch\s*\(|XMLHttpRequest|WebSocket/);
  });

  void it("renders untrusted note content only as text", () => {
    const html = createWebviewHtml("vscode-webview://test");

    assert.match(html, /heading\.textContent=.*note\.title/);
    assert.match(html, /content\.textContent=note\.content/);
    assert.doesNotMatch(html, /innerHTML|insertAdjacentHTML|document\.write/);
  });

  void it("autosaves edits and opens sticky notes in a modal editor", () => {
    const html = createWebviewHtml("vscode-webview://test");

    assert.match(html, /id="sticky-dialog"/);
    assert.match(html, /stickyDialog\.showModal\(\)/);
    assert.match(
      html,
      /setTimeout\(\(\)=>\{autosaveTimer=undefined;noteId\.value\?saveExisting\(\):createDraft\(\)/,
    );
    assert.match(html, /const flushAutosave=/);
    assert.match(
      html,
      /noteContent\.addEventListener\("input",scheduleAutosave\)/,
    );
    assert.match(html, /const createDraft=/);
    assert.match(html, /message\?\.type==="notes\.created"/);
    assert.match(html, /type:"notes\.create",\.\.\.creatingSnapshot/);
    assert.match(html, /aria-label="Delete note" title="Delete note">/);
    assert.match(html, /<symbol id="i-trash"/);
    assert.match(html, /<use href="#i-trash"\/>/);
  });

  void it("uses platform-neutral SVG icons with hover hints", () => {
    const html = createWebviewHtml("vscode-webview://test");

    assert.match(html, /class="svg-sprite"/);
    assert.match(html, /<symbol id="i-repo-download"/);
    assert.match(
      html,
      /iconButton\('repo-download','Clone '\+repo\.owner\+'\/'\+repo\.name\+' and add to Project launcher'/,
    );
    assert.doesNotMatch(html, /iconButton\('folder','Clone '/);
    assert.match(html, /aria-label="New note" title="New note"/);
    assert.match(html, /data-page="home"[^>]*title="Home"/);
    assert.doesNotMatch(html, />[⌂⌖⌫☾☀✎✓×＋▣▤◇]</);
  });

  void it("provides icon-driven workspace management", () => {
    const html = createWebviewHtml("vscode-webview://test");

    for (const id of ["project-form", "command-form", "environment-search"])
      assert.match(html, new RegExp(`id="${id}"`));
    assert.match(html, /message\?\.type==="workspace\.state"/);
    assert.match(html, /type:"commands\.execute"/);
    assert.match(html, /aria-label="Save command" title="Save command"/);
    assert.match(
      html,
      /id="project-browse"[^>]*aria-label="Browse for project folder"/,
    );
    assert.match(html, /type:"projects\.browse"/);
    assert.match(
      html,
      /id="command-browse"[^>]*aria-label="Browse for terminal folder"/,
    );
    assert.match(html, /type:"commands\.browse"/);
    assert.match(html, /message\?\.type==="commands\.pathSelected"/);
    assert.match(html, /project\.gitBranch/);
    assert.match(html, /className="git-branch"/);
    assert.match(
      html,
      /iconButton\("external","Open "\+project\.name\+" in an IDE"/,
    );
    assert.match(html, /iconButton\("terminal","Open terminal"/);
    assert.match(html, /type:"projects\.open"/);
    assert.match(html, /type:"ide\.configure"/);
    assert.match(html, /message\?\.type!=="ide\.state"/);
    assert.doesNotMatch(html, /id="project-ide"|projects\.favourite/);
    assert.doesNotMatch(
      html,
      /id="command-project"|id="command-shell"|id="command-policy"|id="command-platform"/,
    );
    assert.doesNotMatch(html, /querySelector\("#command-project"\)/);
    assert.doesNotMatch(html, /fillProjectSelect/);
    assert.match(html, /class="icon-button primary-icon-button"/);
    assert.match(html, /workspace-item-copy strong\{display:inline-block\}/);
    assert.match(
      html,
      /workspace-item-copy small\{overflow-wrap:anywhere;white-space:pre-wrap\}/,
    );
    assert.match(html, /class="command-input"[^>]*spellcheck="false"/);
    assert.match(
      html,
      /workspace-grid\{gap:[^}]*grid-template-columns:minmax\(0,1fr\)/,
    );
    assert.match(html, /toolbar\.append\(owner,filter,discover,refresh\)/u);
    assert.doesNotMatch(html, /heading\.append\(refresh\)/u);
  });

  void it("keeps user environment search minimal and values confined to native prompts", () => {
    const html = createWebviewHtml("vscode-webview://test");
    const form = html.match(
      /<form id="environment-search"[^>]*>(.*?)<\/form>/u,
    )?.[1];
    assert.ok(form);
    assert.equal((form.match(/<input\b/gu) || []).length, 1);
    assert.match(form, /id="environment-query"/u);
    assert.match(form, /id="environment-add"/u);
    assert.doesNotMatch(
      html,
      /Saved profile references|id="environment-list"/u,
    );
    assert.doesNotMatch(
      html,
      /environment-project|environment-description|environment-name|environment-variables|environment-form|fillProjectSelect/u,
    );
    assert.match(html, /type:"environment.configure"/u);
  });

  void it("shows the theme action with the correct sun or moon icon", () => {
    const html = createWebviewHtml("vscode-webview://test");

    assert.match(html, /<symbol id="i-sun"/);
    assert.match(html, /<symbol id="i-moon"/);
    assert.match(html, /isLight\?"#i-moon":"#i-sun"/);
  });

  void it("keeps Jira credentials out of the Webview", () => {
    const html = createWebviewHtml("vscode-webview://test");

    assert.match(html, /id="jira-form"/);
    assert.match(html, /type:"jira\.connect"/);
    assert.match(html, /message\?\.type==="jira\.state"/);
    assert.match(html, /function renderJira/);
    assert.match(html, /data-view="settings"/);
    assert.match(html, /class="settings-nav"/);
    assert.doesNotMatch(html, /id="jira-(?:pat|token)"/);
    assert.doesNotMatch(html, /Authorization|Bearer/);
    assert.match(html, /id="jira-settings-message"/);
    assert.match(html, /message\?\.type==="integration\.error"/);
    assert.match(html, /Connecting…/);
  });

  void it("keeps Confluence configuration in Settings and provides a focus reader", () => {
    const html = createWebviewHtml("vscode-webview://test");
    assert.match(html, /id="confluence-form"/);
    assert.match(html, /id="confluence-search"/);
    assert.match(html, /type:"confluence\.connect"/);
    assert.match(html, /type:"confluence\.search"/);
    assert.match(html, /type:"confluence\.open"/);
    assert.match(html, /page\.title/);
    assert.doesNotMatch(html, /id="confluence-(?:pat|token)"/);
    assert.match(html, /id="confluence-settings-message"/);
    assert.match(html, /class="knowledge-app"/);
    assert.match(html, /id="confluence-detail"/);
    assert.match(html, /id="confluence-reader"/);
    assert.match(html, /type:"confluence\.reader"/);
    assert.match(html, /type:"confluence\.bookmark"/);
    assert.match(html, /new DOMParser\(\)/);
    assert.match(html, /safeReaderTags/);
    assert.match(html, /id="reader-toc"/);
    assert.match(html, /type:"confluence\.preview"/);
    assert.match(
      html,
      /selectedConfluencePage\?\.id!==documentData\.page\.id/u,
    );
    assert.match(html, /readerPageId!==documentData\.page\.id/u);
    assert.match(html, /data-reader-media/u);
    assert.match(html, /<symbol id="i-reader"/u);
    assert.match(
      html,
      /iconButton\("reader","Open "\+page\.title\+" in Focus Reader"/u,
    );
    assert.match(html, /fullscreenToggle=iconButton\("focus"/u);
    assert.match(html, /iconButton\("bookmark"/u);
    assert.match(html, /iconButton\("external","Open "\+page\.title/u);
    assert.match(html, /Created by|Updated by|Version|Page ID/u);
    assert.match(html, /\.reader-toc\{display:block\}/u);
  });

  void it("provides a Kanban board, ad-hoc sync, and refined issue details", () => {
    const html = createWebviewHtml("vscode-webview://test");

    assert.match(html, /id="jira-search"/);
    assert.match(html, /id="jira-reader" class="reader-dialog/u);
    assert.match(
      html,
      /id="jira-reader-back"[^>]+aria-label="Back to Work board"[^>]*><svg[^>]*><use href="#i-back"\/><\/svg><\/button><h2 id="jira-reader-title"/u,
    );
    assert.match(
      html,
      /querySelector\("#jira-reader-back"\).addEventListener\("click"/u,
    );
    assert.doesNotMatch(html, /id="jira-reader-close"/u);
    assert.match(html, /id="jira-comment-form"/u);
    assert.match(html, /type:"jira.comment.add"/u);
    assert.match(html, /jira-assignee/u);
    assert.match(html, /type:"jira.assign"/u);
    assert.match(html, /type:"jira.transition"/u);
    assert.match(html, /Confirm the status change in VS Code/u);
    assert.doesNotMatch(html, /new ResizeObserver/u);
    assert.match(html, /window.addEventListener\("pointerup",finish/u);
    assert.match(html, /max-width:100%;min-width:0!important/u);
    assert.match(html, /class="jira-board"/);
    assert.match(html, /className="jira-column"/);
    assert.match(html, /To Do|In Progress|Done/);
    assert.match(html, /Custom JQL filter/);
    assert.match(html, /id="jira-local-form"/);
    assert.match(html, /type:"jira\.local\.create"/);
    assert.match(html, /type:"jira\.search"/);
    assert.match(html, /id="jira-sync"/);
    assert.match(html, /aria-label="Sync Jira now"/);
    assert.match(html, /classList\.add\("is-syncing"\)/);
    assert.match(html, /type:"jira\.refresh"/);
    assert.match(html, /type:"jira\.open"/);
    assert.match(html, /jira-detail-metadata/);
    assert.doesNotMatch(html, /jira-detail-field|jira-detail-grid/);
    assert.match(html, /issue\.descriptionHtml/);
    assert.match(html, /renderRichContent/);
    assert.match(html, /jira-detail-description/);
    assert.match(html, /receiveJiraQuery\(message\.state\)/);
    assert.doesNotMatch(html, /type:"jira\.(?:associate|startWork)"/);
    assert.doesNotMatch(
      html,
      /Optional branch name|Associated local project|jira-work-form/,
    );
  });

  void it("removes linked context and renders Confluence bookmarks in notes", () => {
    const html = createWebviewHtml("vscode-webview://test");
    assert.doesNotMatch(html, /Linked context|id="knowledge-links"/);
    assert.doesNotMatch(html, /id="note-pin"|id="note-archive"/);
    assert.match(html, /id="note-bookmark"/);
    assert.match(html, /Confluence reference bookmark/);
    assert.match(
      html,
      /requestFocusReader\(details\.id,note\.title,note\.id\)/u,
    );
    assert.match(
      html,
      /type:"confluence.open",id:details\.id,noteId:note\.id/u,
    );
    assert.match(html, /readerNoteId\?\{noteId:readerNoteId\}/u);
    assert.match(html, /id="note-delete"/);
  });

  void it("provides a dedicated global search page with safe result rendering", () => {
    const html = createWebviewHtml("vscode-webview://test");
    assert.match(html, /data-view="search"/);
    assert.match(html, /aria-label="Global search"/);
    assert.match(
      html,
      /id="global-search-back"[^>]+aria-label="Back from search" title="Back from search"><svg[^>]*><use href="#i-back"\/><\/svg><\/button>/u,
    );
    assert.match(html, /type:"search\.query"/);
    assert.match(html, /type:"search\.open"/);
    assert.match(html, /item\.title/);
    assert.doesNotMatch(html, /results\.innerHTML/);
  });
});
