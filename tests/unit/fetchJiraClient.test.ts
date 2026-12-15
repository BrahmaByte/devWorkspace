import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";

import {
  FetchJiraClient,
  FetchJiraClientFactory,
  JiraRequestError,
} from "../../src/infrastructure/jira/fetchJiraClient";

const originalFetch = globalThis.fetch;

void afterEach(() => {
  globalThis.fetch = originalFetch;
});

void describe("Jira REST provider", () => {
  void it("follows Cloud cursors and Data Center offsets with a bounded page count", async () => {
    for (const cloud of [true, false]) {
      const bodies: Record<string, unknown>[] = [];
      globalThis.fetch = (input, init) => {
        if (typeof input === "string" && input.endsWith("/field"))
          return Promise.resolve(
            Response.json([
              {
                id: "customfield_123",
                name: "Renamed sprint field",
                schema: { custom: "com.pyxis.greenhopper.jira:gh-sprint" },
              },
            ]),
          );
        assert.equal(typeof init?.body, "string");
        bodies.push(
          JSON.parse(init!.body as string) as Record<string, unknown>,
        );
        const index = bodies.length;
        const issue = (id: number) => ({
          id: String(id),
          key: `DEV-${id}`,
          fields: {
            summary: "Demo",
            updated: "2026-01-01T00:00:00Z",
            status: { name: "Open" },
            project: { key: "DEV", name: "Developer tools" },
            customfield_123: cloud
              ? [
                  {
                    id: 1,
                    state: "active",
                    name: "Current sprint",
                    startDate: "2026-01-01T00:00:00Z",
                    endDate: "2026-01-15T00:00:00Z",
                  },
                  { state: "closed", name: "Past sprint" },
                  { state: "future", name: "Next sprint" },
                ]
              : [
                  "com.atlassian.greenhopper.service.sprint.Sprint@1[id=1,state=ACTIVE,name=Current sprint,goal=Demo,startDate=2026-01-01T00:00:00Z,endDate=2026-01-15T00:00:00Z]",
                  "com.atlassian.greenhopper.service.sprint.Sprint@2[id=2,state=CLOSED,name=Past sprint,goal=Demo]",
                ],
          },
        });
        return Promise.resolve(
          Response.json({
            issues: index === 1 ? [issue(1)] : [issue(1), issue(2)],
            ...(cloud ? { nextPageToken: `cursor-${index}` } : { total: 4 }),
          }),
        );
      };
      const client = new FetchJiraClient(
        cloud ? "https://demo.atlassian.net" : "https://jira.example.test",
        cloud
          ? { type: "basic", email: "fake@example.test", token: "fake-token" }
          : { type: "bearer", token: "fake-token" },
      );
      const result = await client.searchBoard("project = DEV", 2, true);
      assert.equal(bodies.length, 2);
      assert.deepEqual(
        result.issues.map((issue) => issue.id),
        ["1", "2"],
      );
      assert.equal(result.hasMore, true);
      assert.equal(
        bodies[1]?.[cloud ? "nextPageToken" : "startAt"],
        cloud ? "cursor-1" : 1,
      );
      assert.equal(bodies[1]?.jql, "project = DEV");
      assert.ok((bodies[0]?.fields as string[]).includes("customfield_123"));
      assert.equal(result.issues[0]?.project, "Developer tools");
      assert.deepEqual(result.issues[0]?.activeSprints, [
        {
          id: "1",
          name: "Current sprint",
          startDate: "2026-01-01T00:00:00Z",
          endDate: "2026-01-15T00:00:00Z",
        },
      ]);
    }
  });

  void it("reuses successful sprint field discovery and scopes it to the credential", async () => {
    const fieldRequests: string[] = [];
    const searchFields: string[][] = [];
    globalThis.fetch = (input, init) => {
      assert.equal(typeof input, "string");
      if ((input as string).endsWith("/field")) {
        const auth = new Headers(init?.headers).get("authorization")!;
        fieldRequests.push(auth);
        return Promise.resolve(
          Response.json([
            {
              id:
                auth === "Bearer fake-first"
                  ? "customfield_1"
                  : "customfield_2",
              schema: { custom: "com.pyxis.greenhopper.jira:gh-sprint" },
            },
          ]),
        );
      }
      searchFields.push(
        (JSON.parse(init!.body as string) as { fields: string[] }).fields,
      );
      return Promise.resolve(Response.json({ issues: [] }));
    };
    const factory = new FetchJiraClientFactory();
    const base = "https://jira.example.test";
    const first = { type: "bearer", token: "fake-first" } as const;
    await Promise.all([
      factory.create(base, first).searchBoard!(undefined, 1, true),
      factory.create(base, first).searchBoard!(undefined, 1, true),
    ]);
    await factory.create(base, first).searchBoard!(undefined, 1);
    await factory.create(base, { type: "bearer", token: "fake-second" })
      .searchBoard!(undefined, 1, true);
    assert.deepEqual(fieldRequests, [
      "Bearer fake-first",
      "Bearer fake-second",
    ]);
    assert.deepEqual(
      searchFields.map((fields) =>
        fields.filter((field) => field.startsWith("customfield_")),
      ),
      [["customfield_1"], ["customfield_1"], [], ["customfield_2"]],
    );
  });

  void it("falls back to ordinary issue search when sprint field discovery fails", async () => {
    let fieldRequests = 0;
    const searchFields: string[][] = [];
    globalThis.fetch = (input, init) => {
      assert.equal(typeof input, "string");
      if ((input as string).endsWith("/field")) {
        fieldRequests++;
        assert.ok(init?.signal);
        return Promise.resolve(
          fieldRequests === 1
            ? new Response(null, { status: 503 })
            : Response.json([
                {
                  id: "customfield_1",
                  schema: { custom: "com.pyxis.greenhopper.jira:gh-sprint" },
                },
              ]),
        );
      }
      searchFields.push(
        (JSON.parse(init!.body as string) as { fields: string[] }).fields,
      );
      return Promise.resolve(Response.json({ issues: [] }));
    };
    const client = new FetchJiraClient("https://jira.example.test", {
      type: "bearer",
      token: "fake-token",
    });
    await client.searchBoard(undefined, 1, true);
    await client.searchBoard(undefined, 1, true);
    assert.equal(fieldRequests, 2);
    assert.equal(searchFields[0]?.includes("customfield_1"), false);
    assert.equal(searchFields[1]?.includes("customfield_1"), true);
  });

  void it("loads paginated Cloud saved filters, deduplicates and rejects unsafe IDs", async () => {
    const urls: string[] = [];
    globalThis.fetch = (input) => {
      urls.push(
        typeof input === "string"
          ? input
          : input instanceof URL
            ? input.href
            : input.url,
      );
      return Promise.resolve(
        new Response(
          JSON.stringify(
            urls.length === 1
              ? {
                  values: [{ id: "12", name: "Zebra", jql: "project = Z" }],
                  total: 3,
                }
              : {
                  values: [
                    { id: "12", name: "Zebra", jql: "project = Z" },
                    { id: "13", name: "<b>Alpha</b>", jql: "project = A" },
                  ],
                  isLast: true,
                },
          ),
        ),
      );
    };
    const client = new FetchJiraClient("https://team.atlassian.net", {
      type: "basic",
      email: "fake@example.test",
      token: "fake-token",
    });
    assert.deepEqual(await client.getSavedFilters(), [
      { id: "13", name: "<b>Alpha</b>", jql: "project = A" },
      { id: "12", name: "Zebra", jql: "project = Z" },
    ]);
    assert.match(urls[1]!, /startAt=1/u);
    globalThis.fetch = () =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            values: [{ id: "1 OR true", name: "Bad", jql: "project = BAD" }],
          }),
        ),
      );
    await assert.rejects(
      new FetchJiraClient("https://team.atlassian.net", {
        type: "basic",
        email: "fake@example.test",
        token: "fake-token",
      }).getSavedFilters(),
      /Invalid saved filter/u,
    );
  });
  void it("uses Data Center favourites and propagates authentication failures", async () => {
    let url = "";
    globalThis.fetch = (input) => {
      url =
        typeof input === "string"
          ? input
          : input instanceof URL
            ? input.href
            : input.url;
      return Promise.resolve(
        new Response(
          JSON.stringify([
            { id: "7", name: "Favourite", jql: "project = FAV" },
          ]),
        ),
      );
    };
    const client = new FetchJiraClient("https://jira.example.test", {
      type: "bearer",
      token: "fake-token",
    });
    assert.deepEqual(await client.getSavedFilters(), [
      { id: "7", name: "Favourite", jql: "project = FAV" },
    ]);
    assert.match(url, /\/rest\/api\/2\/filter\/favourite\?expand=jql$/u);
    globalThis.fetch = () =>
      Promise.resolve(new Response("denied", { status: 401 }));
    await assert.rejects(
      new FetchJiraClient("https://jira.example.test", {
        type: "bearer",
        token: "fake-token",
      }).getSavedFilters(),
      { status: 401 },
    );
  });
  void it("paginates sanitized comments and uses Cloud ADF versus Data Center text", async () => {
    const requests: Array<{ url: string; init?: RequestInit }> = [];
    const comment = {
      id: "7",
      created: "2026-10-06T00:00:00Z",
      author: { displayName: "Tester" },
      body: "Reply",
      renderedBody: "<p><strong>Reply</strong></p><script>bad()</script>",
    };
    globalThis.fetch = (input, init) => {
      requests.push({
        url:
          typeof input === "string"
            ? input
            : input instanceof URL
              ? input.href
              : input.url,
        init,
      });
      return Promise.resolve(
        new Response(
          JSON.stringify(
            init?.method === "POST"
              ? comment
              : { comments: [comment], total: 2 },
          ),
        ),
      );
    };
    const cloud = new FetchJiraClient("https://team.atlassian.net", {
      type: "basic",
      email: "test@example.test",
      token: "fake-token",
    });
    const page = await cloud.getComments("DEV-1", 0);
    assert.equal(page.nextStartAt, 1);
    assert.match(page.comments[0]!.html, /<strong>Reply/u);
    assert.doesNotMatch(page.comments[0]!.html, /script|bad/u);
    await cloud.addComment("DEV-1", "first  line\n\nlast");
    const payload = JSON.parse(requests[1]!.init!.body as string) as {
      body: { content: Array<{ content: Array<{ text: string }> }> };
    };
    assert.equal(payload.body.content[0]!.content[0]!.text, "first  line");
    assert.deepEqual(payload.body.content[1]!.content, []);
    const dc = new FetchJiraClient("https://jira.example.test", {
      type: "bearer",
      token: "fake-token",
    });
    await dc.addComment("DEV-1", "first  line\nlast");
    assert.deepEqual(JSON.parse(requests[2]!.init!.body as string), {
      body: "first  line\nlast",
    });
    assert.match(requests[2]!.url, /rest\/api\/2/u);
  });
  void it("requests and sanitizes rendered issue descriptions", async () => {
    let requestUrl = "";
    globalThis.fetch = (input) => {
      requestUrl =
        typeof input === "string"
          ? input
          : input instanceof URL
            ? input.href
            : input.url;
      return Promise.resolve(
        new Response(
          JSON.stringify({
            ...issueJson(),
            renderedFields: {
              description:
                "<h2>Plan</h2><ul><li><strong>Formatted</strong></li></ul><script>steal()</script>",
            },
          }),
        ),
      );
    };
    const detail = await new FetchJiraClient("https://jira.example.test", {
      type: "bearer",
      token: "fake-token",
    }).getIssue("DEV-1");
    assert.match(requestUrl, /expand=renderedFields/u);
    assert.match(detail.descriptionHtml ?? "", /<strong>Formatted<\/strong>/u);
    assert.doesNotMatch(detail.descriptionHtml ?? "", /script|steal/u);
  });
  void it("loads bounded workflow actions and updates Cloud or Data Center issues", async () => {
    const requests: Array<{ url: string; init?: RequestInit }> = [];
    globalThis.fetch = (input, init) => {
      const url =
        typeof input === "string"
          ? input
          : input instanceof URL
            ? input.href
            : input.url;
      requests.push({ url, init });
      if (url.includes("user/assignable"))
        return Promise.resolve(
          new Response(
            JSON.stringify([
              {
                accountId: "cloud-user",
                name: "dc-user",
                displayName: "Developer",
              },
            ]),
          ),
        );
      if (url.endsWith("/transitions") && !init?.method)
        return Promise.resolve(
          new Response(
            JSON.stringify({
              transitions: [
                { id: "31", name: "Complete", to: { name: "Done" } },
              ],
            }),
          ),
        );
      return Promise.resolve(new Response(null, { status: 204 }));
    };
    const cloud = new FetchJiraClient("https://team.atlassian.net", {
      type: "basic",
      email: "test@example.test",
      token: "fake-token",
    });
    assert.deepEqual(await cloud.getIssueActions("DEV-1"), {
      users: [{ id: "cloud-user", displayName: "Developer" }],
      transitions: [{ id: "31", name: "Complete", toStatus: "Done" }],
    });
    await cloud.assignIssue("DEV-1", "cloud-user");
    await cloud.transitionIssue("DEV-1", "31");
    assert.deepEqual(JSON.parse(requests[2]!.init!.body as string), {
      accountId: "cloud-user",
    });
    assert.deepEqual(JSON.parse(requests[3]!.init!.body as string), {
      transition: { id: "31" },
    });

    const dataCenter = new FetchJiraClient("https://jira.example.test", {
      type: "bearer",
      token: "fake-token",
    });
    await dataCenter.assignIssue("DEV-1", "dc-user");
    assert.deepEqual(JSON.parse(requests[4]!.init!.body as string), {
      name: "dc-user",
    });
  });
  void it("uses bearer authentication and maps supported responses", async () => {
    const requests: Array<{ url: string; init?: RequestInit }> = [];
    globalThis.fetch = (input: string | URL | Request, init?: RequestInit) => {
      const path =
        typeof input === "string"
          ? input
          : input instanceof URL
            ? input.href
            : input.url;
      requests.push({ url: path, init });
      const body = path.endsWith("/myself")
        ? { accountId: "u1", displayName: "User" }
        : path.includes("/search")
          ? { issues: [issueJson()] }
          : {
              ...issueJson(),
              fields: { ...issueJson().fields, description: "Details" },
            };
      return Promise.resolve(
        new Response(JSON.stringify(body), { status: 200 }),
      );
    };

    const client = new FetchJiraClient("https://jira.example.test", {
      type: "bearer",
      token: "fake-token",
    });
    assert.equal((await client.getCurrentUser()).displayName, "User");
    assert.equal((await client.getAssignedIssues())[0]?.key, "DEV-1");
    assert.equal((await client.searchIssues("workflow"))[0]?.key, "DEV-1");
    const detail = await client.getIssue("DEV-1");
    assert.equal(detail.description, "Details");
    assert.equal(detail.issueType, "Task");
    assert.equal(detail.statusCategory, "new");
    assert.equal(detail.assignee, "Developer");
    assert.equal(
      requests[0]?.url,
      "https://jira.example.test/rest/api/2/myself",
    );
    assert.equal(
      new Headers(requests[0]?.init?.headers).get("authorization"),
      "Bearer fake-token",
    );
    const jql = (request: RequestInit | undefined): unknown => {
      assert.ok(typeof request?.body === "string");
      return (JSON.parse(request.body) as { jql: unknown }).jql;
    };
    assert.equal(
      jql(requests[1]?.init),
      "assignee = currentUser() AND sprint in openSprints() ORDER BY updated DESC",
    );
    assert.equal(jql(requests[2]?.init), "workflow");
    assert.match(String(requests[3]?.url), /issue\/DEV-1/u);
  });

  void it("maps authentication failures without exposing response bodies", async () => {
    globalThis.fetch = () =>
      Promise.resolve(
        new Response("sensitive server response", { status: 401 }),
      );
    const client = new FetchJiraClient("https://jira.example.test", {
      type: "bearer",
      token: "fake-token",
    });
    await assert.rejects(client.getCurrentUser(), (error: unknown) => {
      assert.ok(error instanceof JiraRequestError);
      assert.equal(error.status, 401);
      assert.doesNotMatch(error.message, /sensitive/u);
      return true;
    });
  });

  void it("uses Cloud email and API token with basic authentication", async () => {
    let authorization = "";
    let requestUrl = "";
    globalThis.fetch = (input, init) => {
      requestUrl =
        typeof input === "string"
          ? input
          : input instanceof URL
            ? input.href
            : input.url;
      authorization = new Headers(init?.headers).get("authorization") ?? "";
      return Promise.resolve(
        new Response(JSON.stringify({ accountId: "u1", displayName: "User" }), {
          status: 200,
        }),
      );
    };
    const client = new FetchJiraClient("https://team.atlassian.net", {
      type: "basic",
      email: "user@example.com",
      token: "fake-api-token",
    });
    await client.getCurrentUser();
    assert.equal(
      authorization,
      `Basic ${Buffer.from("user@example.com:fake-api-token").toString("base64")}`,
    );
    assert.equal(requestUrl, "https://team.atlassian.net/rest/api/3/myself");
  });
});

function issueJson() {
  return {
    id: "1",
    key: "DEV-1",
    fields: {
      summary: "Test",
      status: { name: "Open", statusCategory: { key: "new" } },
      updated: "2026-09-29T00:00:00Z",
      created: "2026-09-28T00:00:00Z",
      issuetype: { name: "Task" },
      priority: { name: "High" },
      assignee: { displayName: "Developer" },
      reporter: { displayName: "Reporter" },
      parent: { key: "DEV-0" },
      labels: ["local-first"],
    },
  };
}
