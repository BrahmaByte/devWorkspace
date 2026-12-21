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
  void it("keeps global search, environment lookup and onboarding separate", () => {
    const { send, calls } = setup();
    for (const type of [
      "search.state",
      "environment.results",
      "search.note",
      "walkthrough.state",
    ])
      send({ type });
    assert.deepEqual(calls, [
      "search.state",
      "environment",
      "search.note",
      "guide",
    ]);
  });
});
