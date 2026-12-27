import { AsyncLocalStorage } from "node:async_hooks";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { it } from "node:test";
import { constants, runInNewContext } from "node:vm";

import type { handleCalendarRequest } from "../../src/extension/requests/calendar";
import type { createGitHubRequestHandler } from "../../src/extension/requests/github";
import type { handleNotesRequest } from "../../src/extension/requests/notes";
import type { createWorkspaceRequestHandler } from "../../src/extension/requests/workspace";
import type { createJiraRequestHandler } from "../../src/extension/requests/jira";
import type { createConfluenceRequestHandler } from "../../src/extension/requests/confluence";
import type { ExtensionResponse } from "../../src/webview/protocol/messages";

function loadHandler(
  file: "calendar" | "notes" | "github" | "workspace" | "jira" | "confluence",
  window: object = {},
  api: object = {},
) {
  const exports: Record<string, unknown> = {};
  const filename = resolve(`dist/src/extension/requests/${file}.js`);
  const load = createRequire(filename);
  runInNewContext(
    readFileSync(filename, "utf8"),
    {
      exports,
      Error,
      require: (name: string): unknown =>
        name === "vscode" ? { window, ...api } : load(name),
    },
    {
      filename,
      importModuleDynamically: constants.USE_MAIN_CONTEXT_DEFAULT_LOADER,
    },
  );
  return exports;
}

void it("keeps the calendar request ID on cancellation and successful retry", async () => {
  const choices = [undefined, "Delete"];
  const { handleCalendarRequest: handle } = loadHandler("calendar", {
    showWarningMessage: () => Promise.resolve(choices.shift()),
  }) as { handleCalendarRequest: typeof handleCalendarRequest };
  const replies: ExtensionResponse[] = [];
  const deleted: string[] = [];
  const services: Parameters<typeof handle>[2] = {
    calendarService: {
      save: () => Promise.reject(Error("Unexpected save")),
      saveType: () => Promise.reject(Error("Unexpected type save")),
      deleteType: () => Promise.reject(Error("Unexpected type deletion")),
      delete: (id) => {
        deleted.push(id);
        return Promise.resolve();
      },
      getPlannerState: (year) => ({ year, entries: [], leaveTypes: [] }),
    },
    jsonCalendars: {} as Parameters<typeof handle>[2]["jsonCalendars"],
    post: (reply) => {
      replies.push(reply);
      return Promise.resolve(true);
    },
    sendHome: () => Promise.resolve(true),
    sendCalendarCards: () => Promise.resolve(),
  };
  const request = { type: "calendar.delete", id: "entry", year: 2026 } as const;
  const first = { requestType: "calendar.delete", requestId: "first" } as const;
  await handle(request, first, services);
  assert.deepEqual(deleted, []);
  const cancelled = replies.at(-1);
  assert.equal(cancelled?.type, "calendar.error");
  assert.equal(cancelled.correlation, first);

  const second = { ...first, requestId: "second" };
  await handle(request, second, services);
  assert.deepEqual(deleted, ["entry"]);
  const saved = replies.at(-1);
  assert.equal(saved?.type, "calendar.saved");
  assert.equal(saved.correlation, second);
});

void it("acknowledges note creation before refreshing and keeps failed drafts correlated", async () => {
  const { handleNotesRequest: handle } = loadHandler("notes") as {
    handleNotesRequest: typeof handleNotesRequest;
  };
  const calls: Array<ExtensionResponse | string> = [];
  let fail = false;
  const services: Parameters<typeof handle>[1] = {
    noteService: {
      createNote: () =>
        fail
          ? Promise.reject(Error("Storage unavailable"))
          : Promise.resolve("saved"),
      updateNote: () => Promise.reject(Error("Unexpected update")),
      deleteNote: () => Promise.reject(Error("Unexpected deletion")),
      createStickyNote: () =>
        Promise.reject(Error("Unexpected sticky creation")),
      updateStickyNote: () => Promise.reject(Error("Unexpected sticky update")),
      deleteStickyNote: () =>
        Promise.reject(Error("Unexpected sticky deletion")),
    },
    getUpdatedAt: () => "2026-01-01T00:00:00Z",
    post: (reply) => {
      calls.push(reply);
      return Promise.resolve(true);
    },
    sendNotes: () => {
      calls.push("notes");
      return Promise.resolve(true);
    },
    sendHome: () => {
      calls.push("home");
      return Promise.resolve(true);
    },
  };
  const request = {
    type: "notes.create",
    requestId: "first",
    title: "Draft",
    content: "",
  } as const;
  await handle(request, services);
  assert.deepEqual(
    calls.map((call) => (typeof call === "string" ? call : call.type)),
    ["notes.created", "notes", "home"],
  );
  const created = calls[0];
  assert.ok(
    created && typeof created !== "string" && created.type === "notes.created",
  );
  assert.equal(created.requestId, "first");
  assert.equal(created.id, "saved");

  calls.length = 0;
  fail = true;
  await handle({ ...request, requestId: "second" }, services);
  assert.equal(calls.length, 1);
  const failed = calls[0];
  assert.ok(
    failed &&
      typeof failed !== "string" &&
      failed.type === "notes.createFailed",
  );
  assert.equal(failed.requestId, "second");
});

void it("keeps a pending GitHub operation serialized across a startup status reply", async () => {
  const { createGitHubRequestHandler: create } = loadHandler("github") as {
    createGitHubRequestHandler: typeof createGitHubRequestHandler;
  };
  const state = {
    connected: true,
    login: "demo",
    organizations: [],
    owner: "",
    repositories: [],
    hasMore: false,
    hasMoreOrganizations: false,
    message: "",
  };
  let resolveRefresh!: (value: typeof state) => void;
  const refresh = new Promise<typeof state>((finish) => {
    resolveRefresh = finish;
  });
  let refreshes = 0;
  const handler = create({
    githubService: {
      state: (message = "") => Promise.resolve({ ...state, message }),
      connect: () => Promise.reject(Error("Unexpected connection")),
      disconnect: () => Promise.reject(Error("Unexpected disconnect")),
      refresh: () => {
        refreshes++;
        return refresh;
      },
      discoverMore: () => Promise.reject(Error("Unexpected discovery")),
      browse: () => Promise.reject(Error("Unexpected browse")),
      repository: () => Promise.reject(Error("Unexpected repository lookup")),
      pullRequestsState: () =>
        Promise.reject(Error("Unexpected pull requests lookup")),
      pullRequestUrl: () => Promise.reject(Error("Unexpected PR URL lookup")),
      pullRequestFiles: () =>
        Promise.reject(Error("Unexpected PR files lookup")),
      reviewPullRequest: () => Promise.reject(Error("Unexpected PR review")),
    },
    githubClone: { clone: () => Promise.reject(Error("Unexpected clone")) },
    hasProject: () => false,
    createProject: () => Promise.reject(Error("Unexpected project creation")),
  });
  const replies: ExtensionResponse[] = [];
  const post = (reply: ExtensionResponse) => {
    replies.push(reply);
    return Promise.resolve(true);
  };
  const sendWorkspace = () => Promise.resolve(true);
  const pending = handler({ type: "github.refresh" }, post, sendWorkspace);
  await handler({ type: "github.status" }, post, sendWorkspace);
  const initial = replies.at(-1);
  assert.ok(initial?.type === "github.state" && initial.statusOnly);
  await handler({ type: "github.refresh" }, post, sendWorkspace);
  assert.equal(refreshes, 1);
  resolveRefresh(state);
  await pending;
  await handler({ type: "github.refresh" }, post, sendWorkspace);
  assert.equal(refreshes, 2);
});

void it("keeps project folder authorization within the Workspace request handler", async () => {
  const { createWorkspaceRequestHandler: create } = loadHandler("workspace", {
    showOpenDialog: () => Promise.resolve([{ fsPath: "/projects/demo" }]),
  }) as { createWorkspaceRequestHandler: typeof createWorkspaceRequestHandler };
  type Services = Parameters<typeof create>[0];
  const replies: ExtensionResponse[] = [];
  const projects: string[] = [];
  const handle = create({
    workspaceService: {
      createProject: (_name, path) => {
        projects.push(path);
        return Promise.resolve("project");
      },
      updateProject: () => Promise.reject(Error("Unexpected project update")),
      deleteProject: () => Promise.reject(Error("Unexpected project deletion")),
      createCommand: () => Promise.reject(Error("Unexpected command creation")),
      deleteCommand: () => Promise.reject(Error("Unexpected command deletion")),
    },
    workspaceRepository: {} as Services["workspaceRepository"],
    commandExecutionService: {} as Services["commandExecutionService"],
    projectWorkspace: {} as Services["projectWorkspace"],
    platform: {} as Services["platform"],
    sendWorkspace: () => Promise.resolve(true),
    sendIdeState: () => Promise.resolve(true),
    sendHome: () => Promise.resolve(true),
    post: (reply) => {
      replies.push(reply);
      return Promise.resolve(true);
    },
    isWorkspaceActive: () => true,
  });
  const project = {
    type: "projects.create",
    name: "Demo",
    localPath: "/projects/demo",
  } as const;
  await assert.rejects(handle(project), /not selected/u);
  await handle({ type: "projects.browse" });
  assert.equal(replies[0]?.type, "projects.pathSelected");
  await handle(project);
  assert.deepEqual(projects, [project.localPath]);
  await assert.rejects(handle(project), /not selected/u);
});

void it("discards an older Jira issue reply even when reopening the same issue", async () => {
  const { createJiraRequestHandler: create } = loadHandler("jira") as {
    createJiraRequestHandler: typeof createJiraRequestHandler;
  };
  const replies: ExtensionResponse[] = [];
  type Service = Parameters<typeof create>[0]["jiraService"];
  type Issue = Awaited<ReturnType<Service["getIssue"]>>;
  const complete: Array<(issue: Issue) => void> = [];
  const handle = create({
    jiraService: {
      getIssue: () => new Promise<Issue>((resolve) => complete.push(resolve)),
    } as unknown as Service,
    sendJira: () => Promise.resolve(true),
    sendLocalJira: () => Promise.resolve(true),
    sendHome: () => Promise.resolve(true),
    post: (reply) => {
      replies.push(reply);
      return Promise.resolve(true);
    },
  });
  const request = { type: "jira.issue", issueKey: "TEST-1" } as const;
  const older = handle(request);
  const newer = handle(request);
  const issue = {
    id: "1",
    key: "TEST-1",
    summary: "Latest",
    status: "Open",
    updatedAt: "",
  };
  complete[1]!(issue);
  await newer;
  complete[0]!({ ...issue, summary: "Stale" });
  await older;
  assert.deepEqual(
    replies.map((reply) => reply.type === "jira.issue" && reply.issue.summary),
    ["Latest"],
  );
});

void it("runs startup Git probes only for the active Workspace page", async () => {
  const source = readFileSync("src/extension/extension.ts", "utf8");
  const startup = source.match(
    /case "shell.ready": \{([\s\S]*?)\n +\}\n +case "home.refresh":/u,
  )?.[1];
  assert.ok(startup);
  for (const activePage of ["home", "workspace", "search"]) {
    const calls: string[] = [];
    const run = runInNewContext(
      "(async () => {" +
        startup.replace(" satisfies ExtensionResponse", "") +
        "})",
      {
        activePage,
        webviewReady: false,
        webviewGeneration: 1,
        startingGeneration: undefined,
        isCurrentDelivery: () => true,
        post() {},
        deliveredRevision: undefined,
        database: { refresh() {} },
        jsonCalendars: { loadSaved() {}, sources: () => [] },
        panel: { webview: { postMessage() {} } },
        sendState() {},
        sendIdeState() {},
        sendWalkthrough() {},
        sendNotes() {},
        sendJira() {},
        confluenceRequests: { refreshConnection() {} },
        sendSearch() {},
        sendHome: () => Promise.resolve(calls.push("home")),
        sendWorkspace: () => calls.push("workspace"),
      },
    ) as () => Promise<void>;
    await run();
    assert.deepEqual(
      calls,
      activePage === "workspace" ? ["home", "workspace"] : ["home"],
    );
  }
});

void it("skips hidden calendar polls and discards results after disposal", async () => {
  const source = readFileSync("src/extension/extension.ts", "utf8");
  const poll = source.match(
    /const refreshConfiguredCalendars = async \(\): Promise<void> => \{([\s\S]*?)\n {4}\};/u,
  )?.[1];
  assert.ok(poll);
  let reads = 0;
  let posts = 0;
  let finish!: () => void;
  const context = {
    calendarRefreshPending: false,
    isCurrentDelivery: () => !context.panelDisposed,
    panelDisposed: false,
    webviewReady: true,
    activePage: "home",
    panel: { visible: false, webview: { postMessage: () => posts++ } },
    jsonCalendars: {
      loadSaved: () => {
        reads++;
        return new Promise<void>((resolve) => {
          finish = resolve;
        });
      },
      sources: () => [],
    },
    sendCalendarCards: () => posts++,
  };
  const run = runInNewContext(
    "(async () => {" +
      poll.replaceAll(" satisfies ExtensionResponse", "") +
      "})",
    context,
  ) as () => Promise<void>;
  await run();
  assert.equal(reads, 0);
  context.panel.visible = true;
  const pending = run();
  await run();
  assert.equal(reads, 1);
  context.panelDisposed = true;
  finish();
  await pending;
  assert.equal(posts, 0);
  assert.equal(context.calendarRefreshPending, false);
});

void it("publishes only the newest Home snapshot when icon reads finish out of order", async () => {
  const source = readFileSync("src/extension/extension.ts", "utf8");
  const home = source.match(
    /const sendHome = ([\s\S]*?);\n {4}let calendarRefreshPending/u,
  )?.[1];
  assert.ok(home);
  let finish!: (icon: string) => void;
  let applications = [{ id: "app" }];
  const posts: unknown[] = [];
  const send = runInNewContext(
    home
      .replace(": Promise<boolean>", "")
      .replace(" satisfies ExtensionResponse", ""),
    {
      latestHomeRequest: 0,
      latestRecentRefresh: 0,
      isCurrentDelivery: () => true,
      post: (message: unknown) => {
        posts.push(message);
        return true;
      },
      jiraService: { getRecentIssues: () => ({ issues: [] }) },
      homeService: {
        getState: () => ({ developerApplications: applications }),
      },
      developerApplicationService: { getIconSource: () => "app" },
      developerApplicationIcons: {
        getIcon: () =>
          new Promise<string>((resolve) => {
            finish = resolve;
          }),
      },
      calendarCards: () => ({}),
      panel: {
        webview: {
          postMessage: (message: unknown) => {
            posts.push(message);
            return true;
          },
        },
      },
    },
  ) as () => Promise<boolean>;
  const stale = send();
  await Promise.resolve();
  applications = [];
  assert.equal(await send(), true);
  finish("icon");
  assert.equal(await stale, false);
  assert.equal(posts.length, 1);
});

void it("delivers a database revision already loaded by a disposed panel", async () => {
  const source = readFileSync("src/extension/extension.ts", "utf8");
  const refresh = source.match(
    /const refreshWindow = ([\s\S]*?);\n {4}const focusSubscription/u,
  )?.[1];
  assert.ok(refresh);
  let reads = 0;
  let deliveries = 0;
  let notesDelivered = false;
  const context = {
    panelDisposed: true,
    isCurrentDelivery: () => !context.panelDisposed,
    windowRefreshPending: false,
    windowRefreshQueued: false,
    deliveryScope: {
      run: (_: number, callback: () => Promise<void>) => callback(),
    },
    webviewGeneration: 0,
    webviewReady: true,
    panel: { visible: true },
    database: {
      currentRevision: "new",
      refresh: () => {
        reads++;
        return false;
      },
    },
    deliveredRevision: "old",
    activePage: "home",
    noteQuery: "",
    jsonCalendars: { syncExclusions: () => false },
    sendNotes: () => notesDelivered,
    sendHome: () => {
      deliveries++;
      return true;
    },
    sendCalendarCards() {},
  };
  const run = runInNewContext(
    refresh
      .replace(": Promise<void>", "")
      .replace(" satisfies ExtensionResponse", ""),
    context,
  ) as () => Promise<void>;
  await run();
  assert.equal(reads, 0);
  context.panelDisposed = false;
  await run();
  assert.equal(context.deliveredRevision, "old");
  notesDelivered = true;
  await run();
  await run();
  assert.equal(deliveries, 2);
  assert.equal(context.deliveredRevision, "new");
});

void it("publishes fresh Jira tasks after a local Home update during sync", async () => {
  const source = readFileSync("src/extension/extension.ts", "utf8");
  const home = source.match(
    /const sendHome = ([\s\S]*?);\n {4}let calendarRefreshPending/u,
  )?.[1];
  assert.ok(home);
  let finish!: (result: { issues: { key: string }[] }) => void;
  const posts: unknown[] = [];
  const send = runInNewContext(
    home
      .replace(": Promise<boolean>", "")
      .replace(" satisfies ExtensionResponse", ""),
    {
      latestHomeRequest: 0,
      latestRecentRefresh: 0,
      isCurrentDelivery: () => true,
      post: (message: { state: { recentJiraIssues: unknown } }) => {
        posts.push(message.state.recentJiraIssues);
        return true;
      },
      jiraService: {
        getRecentIssues: (refresh: boolean) =>
          refresh
            ? new Promise((resolve) => {
                finish = resolve;
              })
            : { issues: [] },
      },
      homeService: { getState: () => ({ developerApplications: [] }) },
      calendarCards: () => ({}),
      panel: {
        webview: {
          postMessage: (message: { state: { recentJiraIssues: unknown } }) => {
            posts.push(message.state.recentJiraIssues);
            return true;
          },
        },
      },
    },
  ) as (refresh?: boolean) => Promise<boolean>;
  const sync = send(true);
  assert.equal(await send(), true);
  finish({ issues: [{ key: "DEMO-1" }] });
  assert.equal(await sync, true);
  assert.deepEqual(posts, [[], [{ key: "DEMO-1" }]]);
});

void it("preserves open Confluence links when replacement credentials are rejected", async () => {
  const opened: string[] = [];
  const { createConfluenceRequestHandler: create } = loadHandler(
    "confluence",
    {
      showInputBox: () => Promise.resolve("fake-token"),
    },
    {
      Uri: { parse: (url: string) => url },
      env: {
        openExternal: (url: string) => {
          opened.push(url);
          return Promise.resolve(true);
        },
      },
    },
  ) as {
    createConfluenceRequestHandler: typeof createConfluenceRequestHandler;
  };
  const replies: string[] = [];
  let reject = true;
  const { handle } = create({
    confluenceService: {
      readPage: () =>
        Promise.resolve({
          page: {
            id: "42",
            title: "Runbook",
            webUrl: "/pages/42",
            updatedAt: "",
          },
          headings: [],
          html: "",
          links: { demo: "https://wiki.test/guide" },
        }),
      connect: () =>
        reject
          ? Promise.reject(Error("Rejected"))
          : Promise.resolve({ pages: [] }),
      clearReaderCache() {},
    } as unknown as Parameters<typeof create>[0]["confluenceService"],
    noteService: {} as Parameters<typeof create>[0]["noteService"],
    getNote: () => {
      throw new Error("Unexpected note lookup");
    },
    showNotes: () => Promise.resolve(),
    post: (reply) => {
      replies.push(reply.type);
      return Promise.resolve(true);
    },
  });
  await handle({ type: "confluence.preview", id: "42" });
  const connect = {
    type: "confluence.connect",
    baseUrl: "https://wiki.test",
  } as const;
  await assert.rejects(handle(connect), /Rejected/u);
  await handle({ type: "confluence.link.open", linkId: "demo" });
  assert.deepEqual(opened, ["https://wiki.test/guide"]);
  reject = false;
  await handle(connect);
  assert.deepEqual(replies, [
    "confluence.preview",
    "confluence.state",
    "confluence.reloadDocuments",
  ]);
});

void it("drops delayed messages from a hidden or disposed webview", async () => {
  const source = readFileSync("src/extension/extension.ts", "utf8");
  const delivery = source
    .match(
      /const isCurrentDelivery = ([\s\S]*?)\n\n {4}const restoreFocusPreferences/u,
    )?.[0]
    .split("\n\n")[0];
  assert.ok(delivery);
  const scope = new AsyncLocalStorage<number>();
  const posts: string[] = [];
  const host = runInNewContext(
    `let panelDisposed = false, webviewGeneration = 0;
      ${delivery.replace(": boolean", "").replace("(response: ExtensionResponse): Thenable<boolean>", "(response)")}
      ({ post, hide: () => webviewGeneration++, dispose: () => { panelDisposed = true; } })`,
    {
      deliveryScope: scope,
      panel: { webview: { postMessage: (value: string) => posts.push(value) } },
    },
  ) as {
    post: (value: string) => Promise<boolean>;
    hide: () => void;
    dispose: () => void;
  };
  let release!: () => void;
  const delayed = new Promise<void>((resolve) => {
    release = resolve;
  });
  const pending = scope.run(0, async () => {
    await delayed;
    return host.post("stale");
  });
  host.hide();
  await scope.run(1, () => host.post("reopened"));
  release();
  assert.equal(await pending, false);
  host.dispose();
  assert.equal(await scope.run(1, () => host.post("disposed")), false);
  assert.deepEqual(posts, ["reopened"]);
});

void it("keeps a delayed Confluence connection refresh from replacing search results", async () => {
  const { createConfluenceRequestHandler: create } = loadHandler(
    "confluence",
    {},
  ) as {
    createConfluenceRequestHandler: typeof createConfluenceRequestHandler;
  };
  let finish!: (state: unknown) => void;
  const replies: unknown[] = [];
  const handler = create({
    confluenceService: {
      refresh: () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
      search: () => Promise.resolve({ pages: [{ id: "42" }] }),
    } as unknown as Parameters<typeof create>[0]["confluenceService"],
    noteService: {} as Parameters<typeof create>[0]["noteService"],
    getNote: () => {
      throw Error("Unexpected note lookup");
    },
    showNotes: () => Promise.resolve(),
    post: (reply: unknown) => {
      replies.push(reply);
      return Promise.resolve(true);
    },
  });
  const refresh = handler.refreshConnection();
  await handler.handle({ type: "confluence.search", query: "page" });
  finish({ pages: [] });
  await refresh;
  assert.deepEqual(structuredClone(replies), [
    { type: "confluence.state", state: { pages: [{ id: "42" }] } },
  ]);
});

void it("saves only the chosen Confluence export to the native destination", async () => {
  const saved: { path: string; bytes: Uint8Array }[] = [];
  let choice: string | undefined;
  let destination: string | undefined;
  let savePrompts = 0;
  let reads = 0;
  const { createConfluenceRequestHandler: create } = loadHandler(
    "confluence",
    {
      showQuickPick: () => Promise.resolve(choice),
      showSaveDialog: () => {
        savePrompts++;
        return Promise.resolve(destination);
      },
      showInformationMessage: () => Promise.resolve(),
    },
    {
      Uri: { file: (path: string) => path },
      workspace: {
        fs: {
          writeFile: (path: string, bytes: Uint8Array) => {
            saved.push({ path, bytes });
            return Promise.resolve();
          },
        },
      },
    },
  ) as {
    createConfluenceRequestHandler: typeof createConfluenceRequestHandler;
  };
  const page = {
    id: "42",
    title: "Guide",
    updatedAt: "",
    webUrl: "https://wiki.example.test/42",
  };
  const handler = create({
    confluenceService: {
      getPage: () => page,
      readPage: () => {
        reads++;
        return Promise.resolve({ page, html: "<p>Example</p>", headings: [] });
      },
    } as unknown as Parameters<typeof create>[0]["confluenceService"],
    noteService: {} as Parameters<typeof create>[0]["noteService"],
    getNote: () => {
      throw Error("Unexpected note lookup");
    },
    showNotes: () => Promise.resolve(),
    post: () => Promise.resolve(true),
  });
  const request = { type: "confluence.export", id: "42" } as const;
  await handler.handle(request);
  assert.equal(savePrompts, 0);
  choice = "PDF";
  await handler.handle(request);
  assert.equal(reads, 0);
  destination = "/chosen/guide.pdf";
  await handler.handle(request);
  choice = "Compressed context (.html.gz)";
  destination = "/chosen/guide.html.gz";
  await handler.handle(request);
  assert.equal(reads, 2);
  assert.deepEqual(
    saved.map(({ path }) => path),
    ["/chosen/guide.pdf", "/chosen/guide.html.gz"],
  );
  assert.equal(Buffer.from(saved[0]!.bytes).subarray(0, 5).toString(), "%PDF-");
  assert.deepEqual([...saved[1]!.bytes.subarray(0, 2)], [0x1f, 0x8b]);
});

void it("validates and exports a bookmarked Confluence page using its persisted note", async () => {
  const saved: string[] = [];
  const { createConfluenceRequestHandler: create } = loadHandler(
    "confluence",
    {
      showQuickPick: () => Promise.resolve("PDF"),
      showSaveDialog: () => Promise.resolve("/chosen/bookmark.pdf"),
      showInformationMessage: () => Promise.resolve(undefined),
    },
    {
      Uri: { file: (path: string) => path },
      workspace: {
        fs: {
          writeFile: (path: string) => {
            saved.push(path);
            return Promise.resolve();
          },
        },
      },
    },
  ) as {
    createConfluenceRequestHandler: typeof createConfluenceRequestHandler;
  };
  const bookmarkNote = {
    id: "00000000-0000-4000-8000-000000000042",
    title: "Saved guide",
    content:
      "CONFLUENCE REFERENCE BOOKMARK\n\nDocument ID: 42\nURL: https://example.test/wiki/42",
  };
  let validatedNoteId = "";
  let readNoteId = "";
  const handler = create({
    confluenceService: {
      getPage: () =>
        assert.fail("Bookmark export must not rely on search cache"),
      getPageUrl: (_id: string, note?: { id: string }) => {
        validatedNoteId = note?.id ?? "";
        return "https://example.test/wiki/42";
      },
      readPage: (_id: string, _onMedia?: unknown, note?: { id: string }) => {
        readNoteId = note?.id ?? "";
        return Promise.resolve({
          page: {
            id: "42",
            title: "Saved guide",
            webUrl: "https://example.test/wiki/42",
            updatedAt: "2026-01-01T00:00:00.000Z",
          },
          html: "<p>Saved</p>",
          headings: [],
        });
      },
      clearReaderCache: () => {},
    } as unknown as Parameters<typeof create>[0]["confluenceService"],
    noteService: {} as Parameters<typeof create>[0]["noteService"],
    getNote: (id: string) =>
      id === bookmarkNote.id
        ? (bookmarkNote as unknown as ReturnType<
            Parameters<typeof create>[0]["getNote"]
          >)
        : assert.fail("Unexpected note ID"),
    showNotes: () => Promise.resolve(),
    post: () => Promise.resolve(true),
  });
  await handler.handle({
    type: "confluence.export",
    id: "42",
    noteId: bookmarkNote.id,
  });
  assert.equal(validatedNoteId, bookmarkNote.id);
  assert.equal(readNoteId, bookmarkNote.id);
  assert.deepEqual(saved, ["/chosen/bookmark.pdf"]);
});

void it("routes every PR inbox action to the GitHub handler", () => {
  const source = readFileSync("src/extension/extension.ts", "utf8");
  const cases = source.slice(
    source.indexOf('case "github.'),
    source.indexOf("await handleGitHubRequest("),
  );
  for (const action of ["refresh", "more", "open", "diff", "review"])
    assert.ok(cases.includes(`case "github.pullRequests.${action}":`), action);
});

void it("distinguishes a submitted review from a failed inbox refresh", async () => {
  const notices: string[] = [];
  const { createGitHubRequestHandler: create } = loadHandler("github", {
    showInputBox: () => Promise.resolve("OK"),
    showWarningMessage: (message: string) => {
      notices.push(message);
      return Promise.resolve("Approve");
    },
    showInformationMessage: (message: string) => notices.push(message),
    showErrorMessage: () => assert.fail("Review succeeded"),
  }) as { createGitHubRequestHandler: typeof createGitHubRequestHandler };
  let submissions = 0;
  const unexpected = (): never => assert.fail("Unexpected operation");
  const handler = create({
    githubClone: { clone: unexpected },
    hasProject: unexpected,
    createProject: unexpected,
    githubService: {
      state: unexpected,
      connect: unexpected,
      disconnect: unexpected,
      refresh: unexpected,
      discoverMore: unexpected,
      browse: unexpected,
      repository: unexpected,
      pullRequestFiles: unexpected,
      pullRequestUrl: unexpected,
      reviewPullRequest: () => {
        submissions++;
        return Promise.resolve();
      },
      pullRequestsState: () => Promise.reject(Error("Offline")),
    },
  });
  await handler(
    {
      type: "github.pullRequests.review",
      id: "demo/app#42",
      headSha: "a".repeat(40),
      decision: "approve",
    },
    () => Promise.resolve(true),
    () => Promise.resolve(true),
  );
  assert.equal(submissions, 1);
  assert.match(notices.at(-1)!, /Review submitted/);
});
