import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Script } from "node:vm";

import { asset } from "../../src/webview/app/assets";

function setup() {
  const calls: string[] = [];
  let dispatch: ((event: { data: unknown }) => void) | undefined;
  const status = { textContent: "", dataset: { error: "" } };
  new Script(asset("features/hostMessages.js")).runInNewContext({
    window: {
      addEventListener(
        type: string,
        handler: (event: { data: unknown }) => void,
      ) {
        assert.equal(type, "message");
        dispatch = handler;
      },
    },
    status,
    selectPage: (page: string) => page === "home" || page === "calendar",
    calendarController: { receive: () => calls.push("calendar") },
    jsonCalendarController: { receive: () => calls.push("sources") },
    settingsController: {
      receive: (message: { type: string }) =>
        calls.push("settings:" + message.type),
    },
    githubController: { receive: () => calls.push("github") },
    searchController: {
      receive: (message: { type: string }) => calls.push(message.type),
    },
    walkthroughController: { receive: () => calls.push("guide") },
    environmentController: { receive: () => calls.push("environment") },
    homeController: {
      render: () => calls.push("home"),
      clearRecentJira: () => calls.push("clear-jira"),
      renderCalendarCards: () => calls.push("meetings"),
      finishUrlGroupEdit: () => calls.push("urls"),
    },
    workspaceController: {
      render: () => calls.push("workspace"),
      selectCommandPath: () => calls.push("command"),
      selectProjectPath: () => calls.push("project"),
    },
    knowledgeController: {
      receive: (message: { type: string }) => calls.push(message.type),
    },
    jiraBoardController: {
      receive: (message: { type: string }) => calls.push(message.type),
    },
    jiraReaderController: {
      receive: (message: { type: string }) => calls.push(message.type),
    },
    notesController: {
      receive: (message: { type: string }) => calls.push(message.type),
      renderStickies: () => calls.push("stickies"),
      expectBookmark: (id: string) => calls.push("bookmark:" + id),
    },
    showError: () => calls.push("error"),
  });
  assert.ok(dispatch);
  const handler = dispatch;
  return { calls, status, send: (data: unknown) => handler({ data }) };
}

void describe("Host message routing", () => {
  void it("accepts slim Home and complete Workspace payloads only", () => {
    const { calls, send } = setup();
    const home = { stickyNotes: [], urlGroups: [], developerApplications: [] };
    send({ type: "home.state", state: { ...home, urlGroups: null } });
    send({ type: "workspace.state", projects: [], commands: [] });
    assert.deepEqual(calls, []);
    send({ type: "home.state", state: home });
    send({
      type: "workspace.state",
      projects: [],
      commands: [],
      environmentProfiles: [],
    });
    send({ type: "commands.pathSelected", localPath: "/terminal" });
    send({
      type: "projects.pathSelected",
      localPath: "/project",
      name: "Demo",
    });
    assert.deepEqual(calls, [
      "stickies",
      "home",
      "workspace",
      "command",
      "project",
    ]);
  });

  void it("keeps partial meeting refreshes and URL save acknowledgements independent", () => {
    const { calls, send } = setup();
    send({ type: "home.meetings" });
    send({ type: "home.meetings", state: { meetings: [] } });
    send({ type: "error", message: "Save failed" });
    assert.deepEqual(calls, ["meetings"]);
    send({ type: "urls.saved" });
    assert.deepEqual(calls, ["meetings", "urls"]);
  });

  void it("ignores unknown events and invalid navigation without clearing status", () => {
    const { calls, status, send } = setup();
    send({ type: "shell.state", page: "home", platform: "Test" });
    send({ type: "shell.state", page: "unknown", platform: "Other" });
    send(null);
    send({ type: "notes.unknown" });
    send({ type: "constructor" });
    assert.equal(status.textContent, "Ready · Test");
    assert.deepEqual(calls, []);
  });

  void it("routes note acknowledgements and leaves pending creates alone on unrelated protocol errors", () => {
    const { calls, send } = setup();
    const types = [
      "notes.created",
      "notes.createFailed",
      "notes.state",
      "notes.saved",
      "notes.saveFailed",
    ];
    for (const type of types) send({ type });
    send({ type: "protocol.error" });
    assert.deepEqual(calls, [...types, "error"]);
    calls.length = 0;
    send({
      type: "protocol.error",
      correlation: { requestType: "jira.more", requestId: "a".repeat(32) },
    });
    assert.deepEqual(calls, ["protocol.error", "error"]);
    calls.length = 0;
    send({
      type: "protocol.error",
      correlation: { requestType: "calendar.save", requestId: "b".repeat(32) },
    });
    assert.deepEqual(calls, ["calendar", "error"]);
  });
  void it("routes Confluence reader events and ignores unrelated messages", () => {
    const { calls, send } = setup();
    const types = [
      "confluence.state",
      "confluence.reloadDocuments",
      "confluence.preview",
      "confluence.reader",
      "confluence.readError",
    ];
    for (const type of types) send({ type });
    send({ type: "confluence.unknown" });
    send({ type: "confluence.bookmarked", noteId: "book" });
    send({ type: "confluence.bookmarked", noteId: "" });
    assert.deepEqual(calls, [
      "settings:confluence.state",
      ...types,
      "bookmark:book",
    ]);
  });
  void it("routes Jira reader events and ignores unrelated messages", () => {
    const { calls, send } = setup();
    const types = [
      "jira.issue",
      "jira.actions",
      "jira.action.result",
      "jira.comments",
      "jira.comment.result",
      "jira.viewer.error",
    ];
    for (const type of types) send({ type });
    send({ type: "jira.unknown" });
    assert.deepEqual(calls, types);
  });
  void it("routes calendar activation, shared state, and source-only updates", () => {
    const { send, calls } = setup();
    send({ type: "shell.state", page: "calendar" });
    send({ type: "calendar.sources", sources: [] });
    send({ type: "calendar.saved" });
    assert.deepEqual(calls, ["calendar", "sources"]);
    calls.length = 0;
    send({ type: "calendar.state", state: {} });
    send({ type: "calendar.saved", state: {} });
    send({ type: "calendar.invalidated" });
    send({ type: "calendar.error" });
    assert.deepEqual(calls, [
      "calendar",
      "sources",
      "calendar",
      "sources",
      "calendar",
      "calendar",
    ]);
  });
  void it("shares connection state with Settings without forwarding board-only events", () => {
    const { send, calls } = setup();
    for (const type of [
      "jira.state",
      "jira.local.state",
      "jira.filters",
      "integration.error",
      "ide.state",
      "github.state",
    ])
      send({ type });
    assert.deepEqual(calls, [
      "settings:jira.state",
      "jira.state",
      "jira.local.state",
      "jira.filters",
      "settings:integration.error",
      "settings:ide.state",
      "github",
    ]);
  });
  void it("keeps global search and onboarding separate while ignoring retired environment results", () => {
    const { send, calls } = setup();
    for (const type of [
      "search.state",
      "environment.results",
      "search.note",
      "walkthrough.state",
    ])
      send({ type });
    assert.deepEqual(calls, ["search.state", "search.note", "guide"]);
  });

  void it("updates the fixed status bar, preserves counts on transient errors, and flushes notes on click", () => {
    const elements = new Map<
      string,
      {
        textContent: string;
        title: string;
        dataset: Record<string, string>;
        attrs: Map<string, string>;
        listeners: Map<string, (event: unknown) => void>;
        setAttribute(name: string, value: string): void;
        addEventListener(type: string, handler: (event: unknown) => void): void;
      }
    >();
    const makeEl = () => ({
      textContent: "",
      title: "",
      dataset: {} as Record<string, string>,
      attrs: new Map<string, string>(),
      listeners: new Map<string, (event: unknown) => void>(),
      setAttribute(name: string, value: string) {
        this.attrs.set(name, value);
      },
      addEventListener(type: string, handler: (event: unknown) => void) {
        this.listeners.set(type, handler);
      },
    });
    for (const id of [
      "app-status-bar",
      "sb-prs",
      "sb-prs-label",
      "sb-jira-tasks",
      "sb-jira-tasks-label",
      "sb-leaves",
      "sb-leaves-label",
      "sb-meeting",
      "sb-meeting-label",
      "sb-jira",
      "sb-confluence",
      "sb-github",
    ])
      elements.set("#" + id, makeEl());

    let dispatch: ((event: { data: unknown }) => void) | undefined;
    const posted: unknown[] = [];
    let flushes = 0;
    new Script(asset("features/hostMessages.js")).runInNewContext({
      document: { querySelector: (sel: string) => elements.get(sel) ?? null },
      window: {
        addEventListener(
          _type: string,
          handler: (event: { data: unknown }) => void,
        ) {
          dispatch = handler;
        },
      },
      vscode: { postMessage: (msg: unknown) => posted.push(msg) },
      status: { textContent: "", dataset: { error: "" } },
      selectPage: () => {
        throw new Error("status-conn clicks must wait for host shell.state");
      },
      calendarController: { receive: () => {} },
      jsonCalendarController: { receive: () => {} },
      settingsController: { receive: () => {} },
      githubController: { receive: () => {} },
      searchController: { receive: () => {} },
      walkthroughController: { receive: () => {} },
      homeController: {
        render: () => {},
        clearRecentJira: () => {},
        renderCalendarCards: () => {},
        finishUrlGroupEdit: () => {},
        renderPullRequests: () => {},
      },
      workspaceController: {
        render: () => {},
        selectCommandPath: () => {},
        selectProjectPath: () => {},
      },
      knowledgeController: { receive: () => {} },
      jiraBoardController: { receive: () => {} },
      jiraReaderController: { receive: () => {} },
      notesController: {
        receive: () => {},
        renderStickies: () => {},
        expectBookmark: () => {},
        flushAutosave: () => {
          flushes++;
        },
      },
      showError: () => {},
    });
    assert.ok(dispatch);
    const send = (data: unknown) => dispatch!({ data });

    // PR counts survive transient refresh errors and reset on disconnect.
    send({
      type: "github.pullRequests.state",
      state: {
        connected: true,
        reviewRequested: [{ id: "1" }, { id: "2" }],
        authored: [{ id: "3" }],
      },
    });
    assert.equal(elements.get("#sb-prs-label")?.textContent, "3 open PRs");
    send({
      type: "github.pullRequests.state",
      state: {
        connected: true,
        reviewRequested: [],
        authored: [],
        message: "Rate limited",
      },
    });
    assert.equal(elements.get("#sb-prs-label")?.textContent, "3 open PRs");
    send({
      type: "github.state",
      state: { connected: false },
    });
    assert.equal(elements.get("#sb-prs-label")?.textContent, "PRs —");
    assert.equal(elements.get("#sb-github")?.dataset.state, "disconnected");

    // Jira tasks count comes from home.state.recentJiraIssues, not filtered board issues.
    send({
      type: "home.state",
      state: {
        stickyNotes: [],
        urlGroups: [],
        developerApplications: [],
        recentJiraIssues: [
          { key: "A-1", statusCategory: "todo" },
          { key: "A-2", statusCategory: "done" },
        ],
        meetings: [
          {
            id: "m1",
            title: "Standup",
            startTime: "10:00",
            inProgress: true,
            timeLabel: "10:00 – 10:15",
          },
        ],
        upcomingLeaves: [
          {
            id: "l1",
            title: "Annual leave",
            startDate: "2099-01-12",
            endDate: "2099-01-14",
          },
        ],
      },
    });
    assert.equal(
      elements.get("#sb-jira-tasks-label")?.textContent,
      "1 Jira task",
    );
    assert.equal(
      elements.get("#sb-meeting-label")?.textContent,
      "In meeting: Standup",
    );
    assert.match(
      elements.get("#sb-leaves-label")?.textContent ?? "",
      /^Leave:/u,
    );

    // Filtered Jira board state must not hijack the status bar count.
    send({
      type: "jira.state",
      state: {
        connection: { baseUrl: "https://jira.example.com" },
        issues: Array.from({ length: 12 }, (_, i) => ({
          key: `T-${i}`,
          statusCategory: "todo",
        })),
      },
    });
    assert.equal(
      elements.get("#sb-jira-tasks-label")?.textContent,
      "1 Jira task",
    );
    assert.equal(elements.get("#sb-jira")?.dataset.state, "connected");

    // Browsing a past year on Calendar must not wipe upcoming leaves.
    send({
      type: "calendar.state",
      state: { entries: [] },
    });
    assert.match(
      elements.get("#sb-leaves-label")?.textContent ?? "",
      /^Leave:/u,
    );

    // Clicking a connectivity button flushes note autosave and posts navigation.select.
    const jiraBtn = elements.get("#sb-jira")!;
    elements.get("#app-status-bar")?.listeners.get("click")?.({
      target: { closest: () => jiraBtn },
    });
    assert.equal(flushes, 1);
    assert.deepEqual(
      { ...(posted.at(-1) as Record<string, unknown>) },
      {
        type: "navigation.select",
        page: "jira",
      },
    );
  });
});
