import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, it } from "node:test";

import {
  JiraService,
  JiraBoardRequestSuperseded,
  type JiraClient,
  type JiraClientFactory,
  type SecretStore,
} from "../../src/application/services/jiraService";
import type { JiraIssue, JiraUser } from "../../src/domain/jira/models";
import type { AtlassianCredential } from "../../src/application/services/atlassianAuth";
import { getDatabasePath } from "../../src/infrastructure/database/location";
import { JiraRepository } from "../../src/infrastructure/database/jiraRepository";
import { LocalDatabase } from "../../src/infrastructure/database/localDatabase";

const directories: string[] = [];
const user: JiraUser = { accountId: "user-1", displayName: "Test User" };
const issue: JiraIssue = {
  id: "10001",
  key: "DEV-7",
  summary: "Fix local workflow",
  status: "In Progress",
  updatedAt: "2026-09-29T08:00:00.000Z",
  description: "Fake issue description",
};

class MemorySecrets implements SecretStore {
  public readonly values = new Map<string, string>();
  public get(key: string) {
    return Promise.resolve(this.values.get(key));
  }
  public store(key: string, value: string) {
    this.values.set(key, value);
    return Promise.resolve();
  }
  public delete(key: string) {
    this.values.delete(key);
    return Promise.resolve();
  }
}

class FakeClient implements JiraClient {
  public getSavedFilters() {
    return Promise.resolve([
      { id: "42", name: "Team work", jql: "project = DEV" },
    ]);
  }
  public constructor(
    private readonly fail = false,
    private readonly issueFailure?: Error,
    private readonly queries: string[] = [],
    private readonly assignments: Array<string | null> = [],
    private readonly transitions: string[] = [],
  ) {}
  public getCurrentUser() {
    return this.fail
      ? Promise.reject(new Error("offline"))
      : Promise.resolve(user);
  }
  public getAssignedIssues() {
    if (this.issueFailure) return Promise.reject(this.issueFailure);
    return this.fail
      ? Promise.reject(new Error("offline"))
      : Promise.resolve([issue]);
  }
  public searchIssues(query: string): Promise<readonly JiraIssue[]> {
    this.queries.push(query);
    return this.getAssignedIssues();
  }
  public getIssue() {
    return Promise.resolve(issue);
  }
  public getComments() {
    return Promise.resolve({ comments: [] });
  }
  public addComment() {
    return Promise.resolve({
      id: "1",
      author: "Test User",
      createdAt: issue.updatedAt,
      html: "<p>Test</p>",
    });
  }
  public getIssueActions() {
    return Promise.resolve({
      users: [{ id: "user-1", displayName: "Test User" }],
      transitions: [{ id: "31", name: "Complete", toStatus: "Done" }],
    });
  }
  public assignIssue(_issueKey: string, assigneeId: string | null) {
    this.assignments.push(assigneeId);
    return Promise.resolve();
  }
  public transitionIssue(_issueKey: string, transitionId: string) {
    this.transitions.push(transitionId);
    return Promise.resolve();
  }
}

class FakeFactory implements JiraClientFactory {
  public fail = false;
  public issueFailure: Error | undefined;
  public credentials: AtlassianCredential[] = [];
  public queries: string[] = [];
  public assignments: Array<string | null> = [];
  public transitions: string[] = [];
  public create(_baseUrl: string, credential: AtlassianCredential) {
    this.credentials.push(credential);
    return new FakeClient(
      this.fail,
      this.issueFailure,
      this.queries,
      this.assignments,
      this.transitions,
    );
  }
}

void it("keeps the previous Jira credential when a connection update cannot be saved", async () => {
  const directory = await mkdtemp(join(tmpdir(), "dashboard-jira-rollback-"));
  directories.push(directory);
  const database = await LocalDatabase.open(getDatabasePath(directory));
  const repository = new JiraRepository(database);
  const secrets = new MemorySecrets();
  const service = new JiraService(repository, secrets, new FakeFactory());
  await service.connect("Jira", "https://jira.example.test", "fake-old-token");
  const [key, oldCredential] = [...secrets.values][0]!;
  repository.saveConnection = () =>
    Promise.reject(new Error("storage unavailable"));
  await assert.rejects(
    service.connect("Jira", "https://jira.example.test", "fake-new-token"),
    /storage unavailable/u,
  );
  assert.equal(secrets.values.get(key), oldCredential);
  database.close();
});

void afterEach(async () => {
  await Promise.all(
    directories
      .splice(0)
      .map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

void describe("Jira integration", () => {
  void it("keeps the saved query on a failed reset and clears it after a successful reset", async () => {
    const directory = await mkdtemp(join(tmpdir(), "dashboard-jira-reset-"));
    directories.push(directory);
    const database = await LocalDatabase.open(getDatabasePath(directory));
    try {
      const factory = new FakeFactory();
      const repository = new JiraRepository(database);
      const service = new JiraService(repository, new MemorySecrets(), factory);
      factory.issueFailure = Object.assign(
        new Error("Sprint field unavailable"),
        { status: 400 },
      );
      const connected = await service.connect(
        "Jira",
        "https://jira.example.test",
        "fake-token",
      );
      assert.match(
        connected.message ?? "",
        /rejected the default active-sprint filter/u,
      );
      assert.match(
        (await service.refresh()).message ?? "",
        /Enter custom JQL/u,
      );
      factory.issueFailure = undefined;
      await service.search("project = DEV");
      factory.issueFailure = Object.assign(
        new Error("Sprint field unavailable"),
        { status: 400 },
      );
      const rejected = await service.search("");
      assert.match(rejected.message ?? "", /Enter custom JQL/u);
      assert.equal(rejected.filter, "project = DEV");
      assert.equal(repository.getFilter(), "project = DEV");
      factory.issueFailure = undefined;
      assert.equal((await service.search("  ")).filter, "");
      assert.equal(repository.getFilter(), "");
      assert.equal((await service.refresh()).filter, "");
    } finally {
      database.close();
    }
  });

  void it("keeps the current board and cache when an earlier sync finishes late", async () => {
    const directory = await mkdtemp(join(tmpdir(), "dashboard-jira-race-"));
    directories.push(directory);
    const database = await LocalDatabase.open(getDatabasePath(directory));
    try {
      const repository = new JiraRepository(database);
      const client = new FakeClient();
      const service = new JiraService(repository, new MemorySecrets(), {
        create: () => client,
      });
      await service.connect("Jira", "https://jira.example.test", "fake-token");
      await service.search("old");
      let finish!: (issues: readonly JiraIssue[]) => void;
      const delayed = new Promise<readonly JiraIssue[]>((resolve) => {
        finish = resolve;
      });
      let entered!: () => void;
      const started = new Promise<void>((resolve) => {
        entered = resolve;
      });
      client.searchIssues = (query) => {
        if (query !== "old") return Promise.resolve([{ ...issue, id: "2" }]);
        entered();
        return delayed;
      };
      const sync = service.refresh();
      await started;
      await service.search("new");
      finish([issue]);
      await assert.rejects(sync, JiraBoardRequestSuperseded);
      const result = service.boardState();
      assert.equal(result.filter, "new");
      assert.equal(repository.getFilter(), "new");
      assert.deepEqual(
        repository.listIssues(result.connection!.id).map((item) => item.id),
        ["2"],
      );
      await service.createLocalCard("Offline card", "todo");
      assert.equal(service.boardState().localCards[0]?.summary, "Offline card");
      await assert.rejects(
        repository.replaceIssues(result.connection!.id, [issue, issue], "bad"),
      );
      assert.equal(repository.getFilter(), "new");
      assert.deepEqual(
        repository.listIssues(result.connection!.id).map((item) => item.id),
        ["2"],
      );
    } finally {
      database.close();
    }
  });

  void it("does not expose the old site's issues if the new site's board is unavailable", async () => {
    const directory = await mkdtemp(join(tmpdir(), "dashboard-jira-site-"));
    directories.push(directory);
    const database = await LocalDatabase.open(getDatabasePath(directory));
    try {
      const secrets = new MemorySecrets();
      const factory = new FakeFactory();
      const repository = new JiraRepository(database);
      const service = new JiraService(repository, secrets, factory);
      const before = await service.connect(
        "Old",
        "https://old.example.test",
        "fake-old",
      );
      await service.search("project = PRIVATE");
      factory.issueFailure = new Error("offline");
      const after = await service.connect(
        "New",
        "https://new.example.test",
        "fake-new",
      );
      assert.notEqual(before.connection?.id, after.connection?.id);
      assert.deepEqual(after.issues, []);
      assert.equal(after.filter, "");
      assert.equal(repository.getFilter(), "");
      assert.deepEqual(factory.queries, ["project = PRIVATE"]);
      assert.deepEqual(repository.listIssues(before.connection!.id), []);
      assert.equal(secrets.values.size, 1);
    } finally {
      database.close();
    }
  });

  void it("rejects saved filters returned after the connection is removed", async () => {
    const directory = await mkdtemp(join(tmpdir(), "dashboard-stale-filters-"));
    directories.push(directory);
    const database = await LocalDatabase.open(getDatabasePath(directory));
    const factory = new FakeFactory();
    const service = new JiraService(
      new JiraRepository(database),
      new MemorySecrets(),
      factory,
    );
    await service.connect("Jira", "https://jira.example.test", "fake-token");
    let finish!: (value: { id: string; name: string; jql: string }[]) => void;
    let started!: () => void;
    const ready = new Promise<void>((resolve) => {
      started = resolve;
    });
    const client = new FakeClient();
    client.getSavedFilters = () => {
      started();
      return new Promise((resolve) => {
        finish = resolve;
      });
    };
    factory.create = () => client;
    const pending = service.getSavedFilters();
    await ready;
    await service.disconnect();
    finish([{ id: "42", name: "Old filter", jql: "project = OLD" }]);
    await assert.rejects(pending, /connection changed/u);
  });
  void it("loads saved-filter JQL for editing and persists applied queries", async () => {
    const directory = await mkdtemp(join(tmpdir(), "dashboard-saved-filters-"));
    directories.push(directory);
    const database = await LocalDatabase.open(getDatabasePath(directory));
    const repository = new JiraRepository(database);
    const secrets = new MemorySecrets();
    const service = new JiraService(repository, secrets, new FakeFactory());
    await assert.rejects(service.getSavedFilters(), /Connect Jira/u);
    await service.connect("Jira", "https://jira.example.test", "fake-token");
    await service.search("project = DEV");
    assert.deepEqual(await service.getSavedFilters(), [
      { id: "42", name: "Team work", jql: "project = DEV" },
    ]);
    assert.equal(repository.getFilter(), "project = DEV");
    await service.search("filter = 42");
    assert.equal((await service.refresh()).filter, "filter = 42");
    await service.disconnect();
    await assert.rejects(service.getSavedFilters(), /Connect Jira/u);
  });
  void it("loads five recent assigned issues independently of the saved board filter", async () => {
    const directory = await mkdtemp(join(tmpdir(), "dashboard-recent-jira-"));
    directories.push(directory);
    const database = await LocalDatabase.open(getDatabasePath(directory));
    const repository = new JiraRepository(database);
    const secrets = new MemorySecrets();
    const factory = new FakeFactory();
    const service = new JiraService(repository, secrets, factory);
    await service.connect("Jira", "https://jira.example.test", "fake-token");
    await service.search("project = DEV ORDER BY created DESC");
    const client = new FakeClient();
    client.searchIssues = (query: string) => {
      factory.queries.push(query);
      return Promise.resolve(
        Array.from({ length: 7 }, (_, index) => ({
          ...issue,
          key: `DEV-${index + 1}`,
          status: index === 6 ? "Done" : "To Do",
          activeSprints: [
            {
              id: "42",
              name: "Current sprint",
              startDate: "2026-10-01T08:00:00Z",
              endDate: "2026-10-15T08:00:00Z",
            },
          ],
          updatedAt: `2026-10-0${index + 1}T08:00:00.000Z`,
        })),
      );
    };
    let hasMore = false;
    factory.create = () =>
      Object.assign(client, {
        async searchBoard(
          query: string,
          pages: number,
          includeSprints: boolean,
        ) {
          assert.equal(pages, 1);
          assert.equal(includeSprints, true);
          return { issues: await client.searchIssues(query), hasMore };
        },
      });
    const recent = await service.getRecentIssues();
    const queryCount = factory.queries.length;
    assert.deepEqual(
      (await service.getRecentIssues(false)).issues,
      recent.issues,
    );
    assert.equal(factory.queries.length, queryCount);
    assert.deepEqual(
      recent.issues.map((item) => item.key),
      ["DEV-7", "DEV-6", "DEV-5", "DEV-4", "DEV-3"],
    );
    assert.deepEqual(recent.sprints, [
      {
        id: "42",
        name: "Current sprint",
        startDate: "2026-10-01T08:00:00Z",
        endDate: "2026-10-15T08:00:00Z",
        total: 7,
        done: 1,
      },
    ]);
    hasMore = true;
    const partial = await service.getRecentIssues();
    assert.deepEqual(partial.sprints, [
      { ...recent.sprints[0], partial: true },
    ]);
    assert.deepEqual(
      (await service.getRecentIssues(false)).sprints,
      partial.sprints,
    );
    assert.equal(recent.issues[0]?.status, "Done");
    assert.equal(
      factory.queries.at(-1),
      "assignee = currentUser() ORDER BY updated DESC",
    );
    assert.equal(repository.getFilter(), "project = DEV ORDER BY created DESC");
    assert.equal(
      repository.listIssues(repository.getConnection()!.id).length,
      1,
    );
    client.searchIssues = () => Promise.reject(new Error("offline"));
    const offline = await service.getRecentIssues();
    assert.deepEqual(offline.issues, recent.issues);
    assert.match(offline.message!, /could not refresh/u);
    secrets.values.clear();
    assert.deepEqual((await service.getRecentIssues()).issues, []);
    await service.connect(
      "Jira",
      "https://jira.example.test",
      "fake-new-token",
    );
    let completeSearch!: (issues: JiraIssue[]) => void;
    let markStarted!: () => void;
    const started = new Promise<void>((resolve) => {
      markStarted = resolve;
    });
    client.searchIssues = () =>
      new Promise<JiraIssue[]>((resolve) => {
        completeSearch = resolve;
        markStarted();
      });
    const pending = service.getRecentIssues();
    await started;
    await service.disconnect();
    completeSearch([issue]);
    assert.deepEqual((await pending).issues, []);
    assert.deepEqual((await service.getRecentIssues()).issues, []);
    database.close();
  });
  void it("keeps the newest recent Jira result when refreshes finish out of order", async () => {
    const directory = await mkdtemp(
      join(tmpdir(), "dashboard-jira-recent-order-"),
    );
    directories.push(directory);
    const database = await LocalDatabase.open(getDatabasePath(directory));
    const factory = new FakeFactory();
    const service = new JiraService(
      new JiraRepository(database),
      new MemorySecrets(),
      factory,
    );
    await service.connect("Jira", "https://jira.example.test", "fake-token");
    const client = new FakeClient();
    factory.create = () => client;
    const completes: Array<(issues: JiraIssue[]) => void> = [];
    client.searchIssues = () =>
      new Promise((resolve) => {
        completes.push(resolve);
      });
    const older = service.getRecentIssues();
    const newer = service.getRecentIssues();
    await new Promise<void>((resolve) => setImmediate(resolve));
    assert.equal(completes.length, 2);
    completes[1]!([{ ...issue, key: "DEV-2" }]);
    await newer;
    completes[0]!([{ ...issue, key: "DEV-1" }]);
    await older;
    assert.deepEqual(
      (await service.getRecentIssues(false)).issues.map((item) => item.key),
      ["DEV-2"],
    );
    database.close();
  });
  void it("stores PATs only in SecretStorage and restores cached state", async () => {
    const directory = await mkdtemp(join(tmpdir(), "devworkspace-jira-"));
    directories.push(directory);
    const databasePath = getDatabasePath(directory);
    const database = await LocalDatabase.open(databasePath);
    const repository = new JiraRepository(database);
    const secrets = new MemorySecrets();
    const factory = new FakeFactory();
    const service = new JiraService(repository, secrets, factory);
    const state = await service.connect(
      "Corporate Jira",
      "https://jira.example.test/",
      "fake-pat-value",
    );
    assert.equal(state.currentUser?.displayName, "Test User");
    assert.equal(state.issues[0]?.key, "DEV-7");
    assert.equal(
      repository.getConnection()?.baseUrl,
      "https://jira.example.test",
    );
    assert.equal(secrets.values.size, 1);
    assert.deepEqual(await service.getComments("DEV-7"), { comments: [] });
    assert.equal((await service.addComment("DEV-7", "Hello")).id, "1");
    assert.equal(
      (await service.getIssueActions("DEV-7")).users[0]?.id,
      "user-1",
    );
    await service.assignIssue("DEV-7", "user-1");
    await service.assignIssue("DEV-7", null);
    await service.transitionIssue("DEV-7", "31");
    assert.deepEqual(factory.assignments, ["user-1", null]);
    assert.deepEqual(factory.transitions, ["31"]);
    await assert.rejects(service.addComment("DEV-7", " "), /invalid/u);
    await assert.rejects(service.assignIssue("DEV-7", "bad\nuser"), /invalid/u);
    await assert.rejects(
      service.transitionIssue("DEV-7", "not-an-id"),
      /invalid/u,
    );
    await assert.rejects(service.getComments("DEV-7", -1), /invalid/u);
    await assert.rejects(service.getComments("../bad"), /invalid/u);
    assert.equal(
      (await readFile(databasePath)).includes(Buffer.from("fake-pat-value")),
      false,
    );

    factory.fail = true;
    const offline = await service.refresh();
    assert.equal(offline.status, "error");
    assert.equal(offline.issues[0]?.key, "DEV-7");
    database.close();
  });

  void it("opens issues beneath Cloud and Data Center base paths", async () => {
    const directory = await mkdtemp(join(tmpdir(), "dashboard-jira-links-"));
    directories.push(directory);
    const database = await LocalDatabase.open(getDatabasePath(directory));
    const repository = new JiraRepository(database);
    const service = new JiraService(
      repository,
      new MemorySecrets(),
      new FakeFactory(),
    );
    await service.connect(
      "Cloud",
      "https://team.atlassian.net",
      "fake",
      "user@example.test",
    );
    assert.equal(
      service.getIssueUrl("DEV-7"),
      "https://team.atlassian.net/browse/DEV-7",
    );
    await service.connect(
      "Data Center",
      "https://jira.example.test/company/jira/",
      "fake",
    );
    assert.equal(
      service.getIssueUrl("DEV-7"),
      "https://jira.example.test/company/jira/browse/DEV-7",
    );
    database.close();
  });

  void it("handles expiry, validates URLs and disconnects cleanly", async () => {
    const directory = await mkdtemp(
      join(tmpdir(), "devworkspace-jira-expiry-"),
    );
    directories.push(directory);
    const database = await LocalDatabase.open(getDatabasePath(directory));
    const repository = new JiraRepository(database);
    const secrets = new MemorySecrets();
    const service = new JiraService(repository, secrets, new FakeFactory());
    await assert.rejects(
      service.connect("Bad", "http://jira.example.test", "fake"),
      /HTTPS/u,
    );
    await assert.rejects(
      service.connect("Bad", "https://user:pass@jira.example.test", "fake"),
      /HTTPS/u,
    );
    await service.connect("Jira", "https://jira.example.test", "fake");
    secrets.values.clear();
    assert.equal((await service.refresh()).status, "expired");
    await service.disconnect();
    assert.equal(repository.getConnection(), undefined);
    database.close();
  });

  void it("stores Jira Cloud email and API token only in SecretStorage", async () => {
    const directory = await mkdtemp(join(tmpdir(), "devworkspace-jira-cloud-"));
    directories.push(directory);
    const databasePath = getDatabasePath(directory);
    const database = await LocalDatabase.open(databasePath);
    const repository = new JiraRepository(database);
    const secrets = new MemorySecrets();
    const factory = new FakeFactory();
    await new JiraService(repository, secrets, factory).connect(
      "Jira Cloud",
      "https://team.atlassian.net",
      "fake-cloud-token",
      "user@example.com",
    );
    assert.deepEqual(factory.credentials[0], {
      type: "basic",
      email: "user@example.com",
      token: "fake-cloud-token",
    });
    const databaseBytes = await readFile(databasePath);
    assert.equal(
      databaseBytes.includes(Buffer.from("fake-cloud-token")),
      false,
    );
    assert.equal(
      databaseBytes.includes(Buffer.from("user@example.com")),
      false,
    );
    database.close();
  });

  void it("keeps a valid connection when assigned issue access is denied", async () => {
    const directory = await mkdtemp(join(tmpdir(), "devworkspace-jira-perms-"));
    directories.push(directory);
    const database = await LocalDatabase.open(getDatabasePath(directory));
    const repository = new JiraRepository(database);
    const secrets = new MemorySecrets();
    const factory = new FakeFactory();
    factory.issueFailure = Object.assign(new Error("denied"), { status: 403 });
    const state = await new JiraService(repository, secrets, factory).connect(
      "Jira",
      "https://jira.example.test",
      "fake",
    );
    assert.equal(state.status, "connected");
    assert.equal(state.currentUser?.displayName, "Test User");
    assert.match(state.message ?? "", /Browse Projects/u);
    assert.ok(repository.getConnection());
    assert.equal(secrets.values.size, 1);
    database.close();
  });

  void it("persists local-only cards without calling Jira", async () => {
    const directory = await mkdtemp(join(tmpdir(), "devworkspace-jira-local-"));
    directories.push(directory);
    const database = await LocalDatabase.open(getDatabasePath(directory));
    const repository = new JiraRepository(database);
    const factory = new FakeFactory();
    const service = new JiraService(repository, new MemorySecrets(), factory);

    await service.createLocalCard("Local investigation", "todo");
    let state = await service.refresh();
    assert.equal(state.localCards[0]?.summary, "Local investigation");
    assert.equal(factory.credentials.length, 0);

    const id = state.localCards[0]?.id;
    assert.ok(id);
    await service.moveLocalCard(id, "in_progress");
    state = await service.refresh();
    assert.equal(state.localCards[0]?.status, "in_progress");
    await service.deleteLocalCard(id);
    assert.equal((await service.refresh()).localCards.length, 0);
    assert.equal(factory.credentials.length, 0);
    database.close();
  });

  void it("persists and reapplies the last custom JQL after local changes", async () => {
    const directory = await mkdtemp(
      join(tmpdir(), "devworkspace-jira-filter-"),
    );
    directories.push(directory);
    const databasePath = getDatabasePath(directory);
    const database = await LocalDatabase.open(databasePath);
    const repository = new JiraRepository(database);
    const secrets = new MemorySecrets();
    const factory = new FakeFactory();
    const service = new JiraService(repository, secrets, factory);
    await service.connect("Jira", "https://jira.example.test", "fake");
    const filter = "project = DEV ORDER BY Rank ASC";
    assert.equal((await service.search(filter)).filter, filter);
    await service.createLocalCard("Local follow-up", "todo");
    assert.equal((await service.refresh()).filter, filter);
    assert.deepEqual(factory.queries, [filter, filter]);
    database.close();

    const reopened = await LocalDatabase.open(databasePath);
    const restoredRepository = new JiraRepository(reopened);
    const restored = new JiraService(restoredRepository, secrets, factory);
    assert.equal((await restored.refresh()).filter, filter);
    assert.equal(factory.queries.at(-1), filter);
    reopened.close();
  });
});
