import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createContext, runInContext } from "node:vm";
import { dashboardInteractionsScript } from "../../src/webview/app/dashboardInteractionsScript";
import { createWebviewHtml } from "../../src/webview/app/shell";

class Element {
  public children: Element[] = [];
  public dataset: Record<string, string> = {};
  public attributes: Record<string, string> = {};
  public classes = new Set<string>();
  public classList = {
    toggle: (name: string, enabled: boolean) =>
      enabled ? this.classes.add(name) : this.classes.delete(name),
    remove: (name: string) => this.classes.delete(name),
  };
  public listeners: Record<string, (event?: unknown) => void> = {};
  public value = "";
  public maxLength = 500;
  public checked = false;
  public hidden = false;
  public textContent = "";
  public append(...children: Element[]) {
    this.children.push(...children);
  }
  public replaceChildren() {
    this.children = [];
  }
  public setAttribute(name: string, value: string) {
    this.attributes[name] = value;
  }
  public addEventListener(name: string, callback: (event?: unknown) => void) {
    this.listeners[name] = callback;
  }
  public scrollIntoView() {}
  public focus() {}
  public reset() {
    this.value = "";
  }
}

void describe("dashboard interactions", () => {
  void it("navigates from recent work, highlights an out-of-filter issue and keeps the saved filter", () => {
    const nodes = new Map<string, Element>();
    const querySelector = (selector: string) => {
      if (!nodes.has(selector)) nodes.set(selector, new Element());
      return nodes.get(selector)!;
    };
    const flatten = (element: Element): Element[] => [
      element,
      ...element.children.flatMap(flatten),
    ];
    const messages: unknown[] = [];
    const opened: string[] = [];
    const listeners: Array<(event: unknown) => void> = [];
    const context = createContext({
      document: {
        querySelector,
        addEventListener: () => {},
        querySelectorAll: (selector: string) =>
          selector === "#jira-filter-fields button"
            ? querySelector("#jira-filter-fields").children
            : flatten(querySelector("#jira-issues")).filter(
                (row) => row.dataset.issueKey,
              ),
        createElement: () => new Element(),
      },
      window: {
        addEventListener: (_: string, handler: (event: unknown) => void) =>
          listeners.push(handler),
      },
      vscode: { postMessage: (message: unknown) => messages.push(message) },
      homeEmpty: (node: Element, text: string) => {
        const row = new Element();
        row.textContent = text;
        node.append(row);
      },
      homeRow: (
        _icon: string,
        title: string,
        _summary: string,
        click: () => void,
      ) => {
        const row = new Element();
        row.textContent = title;
        row.addEventListener("click", click);
        return row;
      },
      selectPage: () => {
        querySelector('[data-view="jira"]').hidden = false;
      },
      updateClock: () => {},
      openJiraIssue: (key: string) => opened.push(key),
      jiraSyncPending: false,
      jiraDisplayName: "",
      iconButton: () => new Element(),
    });
    runInContext(dashboardInteractionsScript, context);
    runInContext(
      `
      const issues=[
        {key:"DEV-1",summary:"Alpha",assignee:"Ada",status:"To Do",issueType:"Task",parentKey:"DEV-9",labels:["api","urgent"],project:"Developer tools"},
        {key:"DEV-2",summary:"Beta",status:"Done",issueType:"Story",labels:[],project:"Developer tools"}
      ];
      jiraBoardSelections={assignee:["Ada"],labels:["api","urgent"]};
    `,
      context,
    );
    assert.equal(runInContext("jiraFilteredIssues(issues).length", context), 1);
    runInContext('jiraBoardSelections.status=["Done"]', context);
    assert.equal(runInContext("jiraFilteredIssues(issues).length", context), 0);
    runInContext('jiraBoardSelections={assignee:["Unassigned"]}', context);
    assert.equal(
      runInContext("jiraFilteredIssues(issues)[0].key", context),
      "DEV-2",
    );
    assert.equal(
      runInContext(
        'jiraBoardMatches({summary:"Local",status:"Done"},true)',
        context,
      ),
      false,
    );
    runInContext('jiraBoardSelections={};jiraBoardSearch="beta"', context);
    assert.equal(
      runInContext("jiraFilteredIssues(issues)[0].key", context),
      "DEV-2",
    );
    runInContext('jiraBoardSearch=""', context);
    assert.equal(
      runInContext(
        'jiraBoardSelections={project:["Developer tools"],openSprints:["Open sprints"],status:["To Do"]};jiraFilteredIssues(issues)[0].key',
        context,
      ),
      "DEV-1",
    );
    assert.equal(runInContext("jiraFilteredIssues(issues).length", context), 1);
    assert.equal(
      runInContext(
        `buildJiraFilterQuery('summary ~ "order by" OR project = DEV ORDER BY Rank ASC',jiraBoardSelections,issues)`,
        context,
      ),
      '(summary ~ "order by" OR project = DEV) AND project in ("Developer tools") AND sprint in openSprints() AND status in ("To Do") ORDER BY Rank ASC',
    );
    assert.equal(
      runInContext(
        `buildJiraFilterQuery("",{assignee:["Ada","Unassigned"],status:['Needs "review"']},[{assignee:"Ada",assigneeId:"account-1"}])`,
        context,
      ),
      '(assignee = currentUser() AND sprint in openSprints()) AND (assignee in ("account-1") OR assignee IS EMPTY) AND status in ("Needs \\"review\\"") ORDER BY updated DESC',
    );
    const longPrefix =
      'project = DEV AND sprint in openSprints() AND summary ~ "';
    const longQuery = longPrefix + "x".repeat(479 - longPrefix.length) + '"';
    for (const query of [
      longQuery,
      "((project = DEV AND Sprint IN openSprints())) ORDER BY Rank ASC",
      "(project = DEV AND sprint in openSprints()) AND status = Open",
      'project = DEV AND "Sprint" in openSprints()',
    ]) {
      assert.equal(
        runInContext(
          `buildJiraFilterQuery(${JSON.stringify(query)},{openSprints:["Open sprints"]},[])`,
          context,
        ),
        query,
      );
    }
    for (const query of [
      "project = DEV OR sprint in openSprints()",
      "project = DEV AND (sprint in openSprints() OR status = Open)",
      'summary ~ "sprint in openSprints()"',
      "NOT (sprint in openSprints())",
    ]) {
      assert.equal(
        runInContext(
          `buildJiraFilterQuery(${JSON.stringify(query)},{openSprints:["Open sprints"]},[])`,
          context,
        ),
        `(${query}) AND sprint in openSprints()`,
      );
    }
    assert.equal(
      runInContext(
        `(() => {
          const originalNow = Date.now;
          Date.now = () => Date.parse("2026-12-15T17:00:00Z");
          try {
            return JSON.stringify([
              "2026-12-23T18:00:00Z",
              "2026-12-16T17:00:00Z",
              "2026-12-16T16:59:00Z",
              "2026-12-15T17:00:00Z",
            ].map(endDate => renderHomeSprint([{
              name: "Sprint", startDate: "2026-12-12T17:00:00Z", endDate, total: 1, done: 0,
            }]).children[1].children[0].children[0].children[1].textContent));
          } finally {
            Date.now = originalNow;
          }
        })()`,
        context,
      ),
      JSON.stringify([
        "6 work days left",
        "1 work day left",
        "Under 1 work day left",
        "Ended",
      ]),
    );
    assert.equal(
      runInContext(
        `(() => {
      const originalNow = Date.now;
      try {
        return JSON.stringify([0,59,60,84,85,100].map(percent => {
          Date.now = () => percent * 1000;
          const metrics = renderHomeSprint([{name:"Sprint",startDate:"1970-01-01T00:00:00Z",endDate:"1970-01-01T00:01:40Z",total:4,done:2}]).children[1];
          return metrics.children.map(metric => metric.children[1].dataset.tone);
        }));
      } finally {Date.now = originalNow}
    })()`,
        context,
      ),
      JSON.stringify(
        ["time", "time", "soon", "soon", "late", "late"].map((tone) => [
          tone,
          "tasks",
        ]),
      ),
    );
    // Local times span the US daylight-saving weekend in March.
    assert.equal(
      runInContext(
        `(() => {
      const originalNow = Date.now;
      try {
        const sprint={name:"Weekdays",startDate:"2026-03-04T00:00",endDate:"2026-03-11T00:00",total:4,done:2};
        return JSON.stringify(["06T00:00","07T00:00","08T18:00","09T00:00","10T12:00"].map(time=>{
          Date.now=()=>Date.parse("2026-03-"+time);
          const [clock,tasks]=renderHomeSprint([sprint]).children[1].children;
          const bar=clock.children[1];
          return [clock.children[0].children[1].textContent,bar.value/bar.max,bar.dataset.tone,tasks.children[1].dataset.tone];
        }));
      } finally { Date.now=originalNow }
    })()`,
        context,
      ),
      JSON.stringify([
        ["3 work days left", 0.4, "time", "tasks"],
        ["2 work days left", 0.6, "soon", "tasks"],
        ["2 work days left", 0.6, "soon", "tasks"],
        ["2 work days left", 0.6, "soon", "tasks"],
        ["Under 1 work day left", 0.9, "late", "tasks"],
      ]),
    );
    const partialSprint = runInContext(
      'renderHomeSprint([{name:"Sprint",total:8,done:8,partial:true}])',
      context,
    ) as Element;
    assert.ok(
      flatten(partialSprint).some(
        (element) =>
          element.attributes["aria-label"] === "Sprint tasks · 0 of 8 left",
      ),
    );
    assert.equal(
      partialSprint.children.length,
      2,
      "No sprint percentage legend",
    );
    runInContext("jiraBoardSelections={}", context);
    const renderLine = createWebviewHtml("vscode-webview://test")
      .split("\n")
      .find((line) => line.startsWith("function renderJira("))!;
    runInContext(renderLine, context);
    runInContext(
      `const state={connection:{displayName:"Jira",baseUrl:"https://jira.example.test"},issues:[],localCards:[],filter:"project = OTHER"};
      renderJira(state);
      renderRecentJira([
        {key:"DEV-6",summary:"Shipped",status:"Shipped",statusCategory:"done",updatedAt:"2026-10-09T00:00:00Z"},
        {key:"DEV-7",summary:"Recent",status:"Reopened",statusCategory:"new",updatedAt:"2026-10-08T00:00:00Z"},
        {key:"DEV-8",summary:"Reviewing",status:"QA",statusCategory:"indeterminate",updatedAt:"2026-10-07T00:00:00Z"},
        {key:"DEV-9",summary:"Resolved",status:"Resolved",updatedAt:"2026-10-06T00:00:00Z"}
      ]);`,
      context,
    );
    const openSprints = querySelector("#jira-filter-fields").children.find(
      (field) => field.textContent === "Open sprints",
    )!;
    const sprintQuery = querySelector("#jira-search-query");
    runInContext("receiveJiraQuery(state)", context);
    assert.equal(sprintQuery.value, "project = OTHER");
    openSprints.listeners.click!();
    const sprintOption = querySelector("#jira-filter-options").children[1]!;
    assert.equal(sprintOption.children[1]!.textContent, "Open sprints");
    assert.equal(sprintOption.children[0]!.checked, true);
    assert.equal(
      sprintQuery.value,
      "(project = OTHER) AND sprint in openSprints()",
    );
    assert.equal(runInContext("jiraFilteredIssues(issues).length", context), 2);
    runInContext("submitJiraQuery()", context);
    assert.equal(
      JSON.stringify(messages.at(-1)),
      JSON.stringify({ type: "jira.search", query: sprintQuery.value }),
    );
    sprintOption.children[0]!.checked = false;
    sprintOption.children[0]!.listeners.change!();
    assert.equal(sprintQuery.value, "project = OTHER");
    sprintQuery.value = "";
    openSprints.listeners.click!();
    assert.equal(
      sprintQuery.value,
      "assignee = currentUser() AND sprint in openSprints() ORDER BY updated DESC",
    );
    querySelector("#jira-filter-clear").listeners.click!();
    assert.equal(sprintQuery.value, "");
    const [statusLegend, ...recentRows] = querySelector("#home-jira").children;
    assert.deepEqual(
      statusLegend?.children.map((item) => [
        item.dataset.status,
        item.textContent,
      ]),
      [
        ["todo", "To do"],
        ["in_progress", "In progress"],
        ["done", "Done"],
      ],
    );
    assert.deepEqual(
      recentRows.map((row) => [row.textContent, row.dataset.status]),
      [
        ["Recent", "todo"],
        ["Reviewing", "in_progress"],
        ["Shipped", "done"],
        ["Resolved", "done"],
      ],
    );
    recentRows[0]!.listeners.click!();
    assert.equal(
      JSON.stringify(messages.at(-1)),
      JSON.stringify({ type: "navigation.select", page: "jira" }),
    );
    const selected = flatten(querySelector("#jira-issues")).find(
      (row) => row.dataset.issueKey === "DEV-7",
    )!;
    assert.equal(selected.classes.has("jira-highlighted"), true);
    assert.equal(selected.attributes["aria-pressed"], "true");
    assert.ok(
      selected.children.some((child) =>
        child.textContent.includes("outside current filter"),
      ),
    );
    assert.equal(
      runInContext("latestJiraState.filter", context),
      "project = OTHER",
    );
    assert.equal(querySelector("#jira-filter-fields").children.length, 7);
    selected.listeners.click!();
    assert.deepEqual(opened, ["DEV-7"]);
    runInContext("renderJira(state)", context);
    assert.ok(
      flatten(querySelector("#jira-issues")).some((row) =>
        row.classes.has("jira-highlighted"),
      ),
    );
    runInContext(
      'renderJira({issues:[],localCards:[],filter:"project = OTHER"})',
      context,
    );
    assert.equal(
      flatten(querySelector("#jira-issues")).some(
        (row) => row.dataset.issueKey,
      ),
      false,
    );
    runInContext(
      'editUrlGroup({id:"group",name:"Tools",urls:["https://one.test","https://two.test"]})',
      context,
    );
    assert.equal(querySelector("#url-group-name").value, "Tools");
    assert.equal(
      querySelector("#url-group-urls").value,
      "https://one.test\nhttps://two.test",
    );
    listeners.forEach((listener) =>
      listener({ data: { type: "error", message: "Save failed" } }),
    );
    assert.equal(querySelector("#url-group-form").hidden, false);
    listeners.forEach((listener) => listener({ data: { type: "urls.saved" } }));
    assert.equal(querySelector("#url-group-form").hidden, true);
    runInContext(
      "latestJiraState={...state,issues};renderJira(latestJiraState)",
      context,
    );
    querySelector("#jira-filter-fields").children.find(
      (field) => field.textContent === "Assignee",
    )!.listeners.click!();
    const assignee = querySelector("#jira-filter-options").children[1]!;
    assert.equal(assignee.children[1]!.textContent, "Ada");
    const queryInput = querySelector("#jira-search-query");
    queryInput.value = "project = OTHER";
    assignee.children[0]!.checked = true;
    assignee.children[0]!.listeners.change!();
    assert.equal(queryInput.value, '(project = OTHER) AND assignee in ("Ada")');
    runInContext("receiveJiraQuery(state)", context);
    assert.equal(queryInput.value, '(project = OTHER) AND assignee in ("Ada")');
    runInContext("submitJiraQuery()", context);
    assert.equal(
      JSON.stringify(messages.at(-1)),
      JSON.stringify({ type: "jira.search", query: queryInput.value }),
    );
    assert.equal(runInContext("jiraFilteredIssues(issues).length", context), 1);
    assert.equal(querySelector("#jira-filter-count").textContent, "1 active");
    assert.equal(
      runInContext("latestJiraState.filter", context),
      "project = OTHER",
    );
    runInContext("jiraSyncPending=true;refreshJiraBoardFilters()", context);
    assert.equal(runInContext("jiraSyncPending", context), true);
    querySelector("#jira-filter-clear").listeners.click!();
    assert.equal(queryInput.value, "project = OTHER");
    assert.equal(runInContext("jiraFilteredIssues(issues).length", context), 2);
    assert.equal(querySelector("#jira-filter-count").textContent, "");
    assert.equal(
      messages.some(
        (message) => (message as { type: string }).type === "jira.preset",
      ),
      false,
    );
  });
});
