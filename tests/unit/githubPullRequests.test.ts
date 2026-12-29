import assert from "node:assert/strict";
import { it } from "node:test";
import {
  GitHubService,
  githubSecretKey,
} from "../../src/application/services/githubService";
import {
  buildInboxQueries,
  parseInbox,
} from "../../src/application/services/githubPullRequests";
import { parseWebviewRequest } from "../../src/webview/protocol/validation";

void it("validates GitHub pull request protocol actions and rejects unsafe fields", () => {
  assert.equal(
    parseWebviewRequest({ type: "github.pullRequests.refresh" }).ok,
    true,
  );
  assert.equal(
    parseWebviewRequest({
      type: "github.pullRequests.refresh",
      filters: { author: "sam-lee", org: "acme", maxAgeDays: 0 },
    }).ok,
    true,
  );
  assert.equal(
    parseWebviewRequest({
      type: "github.pullRequests.refresh",
      filters: { author: "sam-lee is:closed", org: "", maxAgeDays: 30 },
    }).ok,
    false,
  );
  assert.equal(
    parseWebviewRequest({
      type: "github.pullRequests.refresh",
      filters: { author: "", org: "acme", maxAgeDays: 365 },
    }).ok,
    false,
  );
  assert.equal(
    parseWebviewRequest({
      type: "github.pullRequests.refresh",
      filters: { author: "", org: "", maxAgeDays: 30, extra: "bad" },
    }).ok,
    false,
  );
  assert.equal(
    parseWebviewRequest({
      type: "github.pullRequests.open",
      id: "BrahmaByte/devWorkspace#42",
    }).ok,
    true,
  );
  assert.equal(
    parseWebviewRequest({
      type: "github.pullRequests.diff",
      requestId: 1,
      id: "BrahmaByte/devWorkspace#42",
    }).ok,
    true,
  );
  assert.equal(
    parseWebviewRequest({
      type: "github.pullRequests.review",
      id: "BrahmaByte/devWorkspace#42",
      decision: "approve",
      headSha: "a".repeat(40),
    }).ok,
    true,
  );
  assert.equal(
    parseWebviewRequest({
      type: "github.pullRequests.open",
      id: "https://evil.example/pr/1",
    }).ok,
    false,
  );
  assert.equal(
    parseWebviewRequest({
      type: "github.pullRequests.review",
      id: "BrahmaByte/devWorkspace#42",
      decision: "merge",
    }).ok,
    false,
  );
  assert.equal(
    parseWebviewRequest({
      type: "github.pullRequests.open",
      id: "BrahmaByte/devWorkspace#42",
      url: "https://github.com/a/b/pull/1",
    }).ok,
    false,
  );
});

void it("loads PRs with team reviews and CI checks via GraphQL, fetches diffs, and submits reviews", async () => {
  const store = new Map<string, string>([[githubSecretKey, "ghp_fake_token"]]);
  const headSha = "a".repeat(40);
  let currentHead = headSha;
  let partial = false;
  const calls: string[] = [];
  const service = new GitHubService(
    {
      get: (key) => Promise.resolve(store.get(key)),
      store: (key, val) => {
        store.set(key, val);
        return Promise.resolve();
      },
      delete: (key) => {
        store.delete(key);
        return Promise.resolve();
      },
    },
    {
      fetch: (url, init) => {
        calls.push(`${init?.method ?? "GET"} ${url}`);
        if (url === "https://api.github.com/graphql") {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                errors: partial ? [{ message: "partial failure" }] : [],
                data: {
                  review: {
                    pageInfo: { hasNextPage: true },
                    nodes: [
                      {
                        number: 42,
                        headRefOid: headSha,
                        changedFiles: 101,
                        title: "Use Helvetica",
                        url: "https://github.com/BrahmaByte/devWorkspace/pull/42",
                        isDraft: false,
                        updatedAt: new Date().toISOString(),
                        author: { login: "alex" },
                        repository: {
                          nameWithOwner: "BrahmaByte/devWorkspace",
                        },
                        reviewRequests: {
                          nodes: [{ requestedReviewer: { slug: "platform" } }],
                        },
                        commits: {
                          nodes: [
                            {
                              commit: {
                                statusCheckRollup: {
                                  state: "FAILURE",
                                  contexts: {
                                    nodes: [
                                      {
                                        __typename: "CheckRun",
                                        name: "Validate (Linux)",
                                        status: "COMPLETED",
                                        conclusion: "SUCCESS",
                                      },
                                      {
                                        __typename: "CheckRun",
                                        name: "Validate (Windows)",
                                        status: "COMPLETED",
                                        conclusion: "FAILURE",
                                      },
                                    ],
                                  },
                                },
                              },
                            },
                          ],
                        },
                      },
                    ],
                  },
                  authored: { nodes: [] },
                },
              }),
              { status: 200, headers: { "x-github-request-id": "req-1" } },
            ),
          );
        }
        if (url.endsWith("/pulls/42"))
          return Promise.resolve(
            Response.json({ head: { sha: currentHead }, state: "open" }),
          );
        if (url.endsWith("/pulls/42/files?per_page=100&page=1"))
          return Promise.resolve(
            Response.json(
              Array.from({ length: 100 }, (_, i) => ({
                filename: "file" + i,
                patch: "+",
              })),
            ),
          );
        if (url.endsWith("/pulls/42/files?per_page=100&page=2")) {
          return Promise.resolve(
            new Response(
              JSON.stringify([
                {
                  filename: "src/app.ts",
                  status: "modified",
                  additions: 2,
                  deletions: 1,
                  patch: "@@ -1 +1,2 @@\n-old\n+new\n+line",
                },
              ]),
              { status: 200, headers: { "x-github-request-id": "req-2" } },
            ),
          );
        }
        if (url.endsWith("/pulls/42/reviews")) {
          assert.equal(typeof init?.body, "string");
          assert.deepEqual(JSON.parse(init!.body as string), {
            commit_id: headSha,
            event: "APPROVE",
            body: "LGTM",
          });
          return Promise.resolve(
            new Response(JSON.stringify({ id: 99 }), {
              status: 200,
              headers: { "x-github-request-id": "req-3" },
            }),
          );
        }
        return Promise.resolve(new Response("not found", { status: 404 }));
      },
    },
  );

  const state = await service.pullRequestsState();
  assert.equal(state.connected, true);
  assert.equal(state.reviewRequested.length, 1);
  const pr = state.reviewRequested[0]!;
  assert.equal(pr.id, "BrahmaByte/devWorkspace#42");
  assert.equal(pr.team, "platform");
  assert.equal(pr.checkStatus, "failing");
  assert.equal(pr.checks.length, 2);
  assert.equal(pr.checks[0]?.status, "passing");
  assert.equal(pr.checks[1]?.status, "failing");
  assert.equal("url" in pr, false);

  assert.equal(
    await service.pullRequestUrl(pr.id),
    "https://github.com/BrahmaByte/devWorkspace/pull/42",
  );

  const diff = await service.pullRequestFiles(pr.id);
  assert.equal(diff.files.length, 101);
  assert.equal(diff.files[100]?.filename, "src/app.ts");
  const fileCallsBefore = calls.filter((c) => c.includes("/files")).length;
  const cachedDiff = await service.pullRequestFiles(pr.id);
  assert.equal(cachedDiff.files.length, 101);
  assert.equal(
    calls.filter((c) => c.includes("/files")).length,
    fileCallsBefore,
  );

  await assert.rejects(
    () => service.reviewPullRequest(pr.id, "request_changes", "   ", headSha),
    /comment is required/iu,
  );
  await service.reviewPullRequest(pr.id, "approve", "LGTM", headSha);
  assert.equal(state.moreReviews, true);
  partial = true;
  await assert.rejects(service.pullRequestsState(), /could not load/iu);
  assert.match(await service.pullRequestUrl(pr.id), /pull\/42/u);
  currentHead = "b".repeat(40);
  await assert.rejects(
    service.reviewPullRequest(pr.id, "approve", "", headSha),
    /changed/iu,
  );
  await assert.rejects(service.pullRequestFiles(pr.id), /changed/iu);
  assert.equal(calls.filter((c) => c.endsWith("/reviews")).length, 1);
});

void it("reports a safe error when GitHub GraphQL returns HTTP 200 with errors and no data", async () => {
  const store = new Map<string, string>([[githubSecretKey, "ghp_fake_token"]]);
  const service = new GitHubService(
    {
      get: (key) => Promise.resolve(store.get(key)),
      store: (key, val) => {
        store.set(key, val);
        return Promise.resolve();
      },
      delete: (key) => {
        store.delete(key);
        return Promise.resolve();
      },
    },
    {
      fetch: () =>
        Promise.resolve(
          new Response(
            JSON.stringify({
              errors: [{ message: "Resource protected by organization SAML" }],
            }),
            { status: 200, headers: { "x-github-request-id": "req-err" } },
          ),
        ),
    },
  );
  await assert.rejects(
    () => service.pullRequestsState(),
    /Check PAT permissions and organization SSO/iu,
  );
});

void it("sorts PRs from most recent to least recent and excludes PRs older than 30 days", () => {
  const now = Date.parse("2026-12-25T12:00:00Z");
  const makeNode = (number: number, updatedAt: string) => ({
    number,
    headRefOid: "a".repeat(40),
    changedFiles: 1,
    title: `PR #${number}`,
    url: `https://github.com/BrahmaByte/devWorkspace/pull/${number}`,
    isDraft: false,
    updatedAt,
    author: { login: "alex" },
    repository: { nameWithOwner: "BrahmaByte/devWorkspace" },
    reviewRequests: { nodes: [] },
    commits: { nodes: [] },
  });
  const parsed = parseInbox(
    {
      review: {
        pageInfo: { hasNextPage: true },
        nodes: [
          makeNode(1, "2026-12-10T00:00:00Z"),
          makeNode(2, "2026-11-20T00:00:00Z"),
          makeNode(3, "2026-12-25T10:00:00Z"),
          makeNode(4, "2026-11-25T12:00:00Z"),
        ],
      },
      authored: { nodes: [] },
    },
    now,
  );
  assert.deepEqual(
    parsed.reviewRequested.map((pr) => pr.number),
    [3, 1, 4],
  );
  assert.equal(parsed.nextMap.has("BrahmaByte/devWorkspace#2"), false);
  assert.equal(parsed.moreReviews, false);
});

void it("derives PR merge readiness from reviewDecision, mergeable, draft, and checks", () => {
  const now = Date.parse("2026-12-25T12:00:00Z");
  const makeNode = (number: number, overrides: Record<string, unknown>) => ({
    number,
    headRefOid: "a".repeat(40),
    changedFiles: 1,
    title: `PR #${number}`,
    url: `https://github.com/BrahmaByte/devWorkspace/pull/${number}`,
    isDraft: false,
    updatedAt: "2026-12-25T10:00:00Z",
    author: { login: "alex" },
    repository: { nameWithOwner: "BrahmaByte/devWorkspace" },
    reviewRequests: { nodes: [] },
    commits: {
      nodes: [
        {
          commit: {
            statusCheckRollup: { state: "SUCCESS", contexts: { nodes: [] } },
          },
        },
      ],
    },
    ...overrides,
  });
  const parsed = parseInbox(
    {
      review: {
        nodes: [
          makeNode(1, { reviewDecision: "APPROVED", mergeable: "MERGEABLE" }),
          makeNode(2, {
            reviewDecision: "CHANGES_REQUESTED",
            mergeable: "MERGEABLE",
          }),
          makeNode(3, { reviewDecision: "APPROVED", mergeable: "CONFLICTING" }),
          makeNode(4, { reviewDecision: "APPROVED", isDraft: true }),
        ],
      },
      authored: { nodes: [] },
    },
    now,
  );
  assert.deepEqual(
    parsed.reviewRequested.map((pr) => [pr.number, pr.mergeReadiness]),
    [
      [1, "ready"],
      [2, "changes_requested"],
      [3, "conflicts"],
      [4, undefined],
    ],
  );
});

void it("builds filtered GraphQL queries and overrides the 30-day cutoff when requested", () => {
  const queries = buildInboxQueries({
    author: "sam-lee",
    org: "acme",
    maxAgeDays: 0,
  });
  assert.equal(
    queries.reviewQuery,
    "is:pr is:open review-requested:@me user:acme author:sam-lee sort:updated-desc",
  );
  assert.equal(
    queries.authoredQuery,
    "is:pr is:open author:@me user:acme sort:updated-desc",
  );
  // Invalid characters are safely stripped instead of injected.
  const sanitized = buildInboxQueries({
    author: "sam is:closed",
    org: "acme/evil",
    maxAgeDays: 30,
  });
  assert.equal(
    sanitized.reviewQuery,
    "is:pr is:open review-requested:@me sort:updated-desc",
  );

  const now = Date.parse("2026-12-29T12:00:00Z");
  const oldNode = {
    number: 99,
    headRefOid: "b".repeat(40),
    changedFiles: 1,
    title: "Long-lived refactor",
    url: "https://github.com/acme/api/pull/99",
    isDraft: false,
    updatedAt: new Date(now - 60 * 86_400_000).toISOString(),
    author: { login: "sam-lee" },
    repository: { nameWithOwner: "acme/api" },
    reviewRequests: { nodes: [] },
    commits: { nodes: [] },
  };
  const data = {
    review: { pageInfo: { hasNextPage: false }, nodes: [oldNode] },
    authored: { pageInfo: { hasNextPage: false }, nodes: [] },
  };
  assert.equal(parseInbox(data, now, 30).reviewRequested.length, 0);
  assert.equal(parseInbox(data, now, 90).reviewRequested.length, 1);
  assert.equal(parseInbox(data, now, 0).reviewRequested.length, 1);
});

void it("persists PR filters across refreshes and clears diff cache and filters on disconnect", async () => {
  const store = new Map<string, string>([[githubSecretKey, "ghp_fake_token"]]);
  const headSha = "c".repeat(40);
  const queriesSeen: string[] = [];
  let fileFetches = 0;
  const service = new GitHubService(
    {
      get: (key) => Promise.resolve(store.get(key)),
      store: (key, val) => {
        store.set(key, val);
        return Promise.resolve();
      },
      delete: (key) => {
        store.delete(key);
        return Promise.resolve();
      },
    },
    {
      fetch: (url, init) => {
        if (url === "https://api.github.com/graphql") {
          const body = JSON.parse(
            typeof init?.body === "string" ? init.body : "{}",
          ) as {
            variables?: { reviewQuery?: string };
          };
          queriesSeen.push(body.variables?.reviewQuery ?? "");
          return Promise.resolve(
            Response.json({
              data: {
                review: {
                  pageInfo: { hasNextPage: false },
                  nodes: [
                    {
                      number: 7,
                      headRefOid: headSha,
                      changedFiles: 1,
                      title: "Filter test",
                      url: "https://github.com/acme/api/pull/7",
                      isDraft: false,
                      updatedAt: new Date().toISOString(),
                      author: { login: "sam-lee" },
                      repository: { nameWithOwner: "acme/api" },
                      reviewRequests: { nodes: [] },
                      commits: { nodes: [] },
                    },
                  ],
                },
                authored: { pageInfo: { hasNextPage: false }, nodes: [] },
              },
            }),
          );
        }
        if (url.endsWith("/pulls/7"))
          return Promise.resolve(
            Response.json({ head: { sha: headSha }, state: "open" }),
          );
        if (url.includes("/pulls/7/files")) {
          fileFetches++;
          return Promise.resolve(
            Response.json([{ filename: "a.ts", patch: "+1" }]),
          );
        }
        return Promise.resolve(new Response("not found", { status: 404 }));
      },
    },
  );

  await service.pullRequestsState({
    author: "sam-lee",
    org: "acme",
    maxAgeDays: 0,
  });
  // Background poll without arguments must reuse active filters.
  await service.pullRequestsState();
  assert.equal(queriesSeen.length, 2);
  assert.equal(queriesSeen[0], queriesSeen[1]);
  assert.match(queriesSeen[1] ?? "", /user:acme author:sam-lee/u);

  // Warm diff cache, then disconnect and reconnect; cache and filters must reset.
  await service.pullRequestFiles("acme/api#7");
  assert.equal(fileFetches, 1);
  await service.disconnect();
  assert.deepEqual(service.pullRequestsFilters(), {
    author: "",
    org: "",
    maxAgeDays: 30,
  });
  store.set(githubSecretKey, "ghp_fake_token_2");
  await service.pullRequestsState();
  assert.doesNotMatch(queriesSeen.at(-1) ?? "", /user:acme/u);
  await service.pullRequestFiles("acme/api#7");
  assert.equal(fileFetches, 2);
});
