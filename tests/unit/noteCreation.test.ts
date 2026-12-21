import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { it } from "node:test";
import { runInNewContext } from "node:vm";

import { asset } from "../../src/webview/app/assets";

class Control {
  value = "";
  elements = { namedItem: () => new Control() };
  listeners = new Map<string, (event: { preventDefault(): void }) => void>();
  addEventListener(
    name: string,
    callback: (event: { preventDefault(): void }) => void,
  ) {
    this.listeners.set(name, callback);
  }
  fire(name: string) {
    this.listeners.get(name)!({ preventDefault() {} });
  }
  focus() {}
  replaceChildren() {}
}

function setup() {
  const controls = new Map<string, Control>();
  const get = (selector: string) => {
    if (!controls.has(selector)) controls.set(selector, new Control());
    return controls.get(selector)!;
  };
  const requests: Array<{
    type: string;
    requestId: string;
    id: string;
    content: string;
  }> = [];
  const receive = runInNewContext(
    asset("features/requestId.js") +
      asset("features/notes.js") +
      "\nnotesController.receive;",
    {
      document: { querySelector: get, querySelectorAll: () => [] },
      window: { crypto: webcrypto, clearTimeout() {}, setTimeout: () => 1 },
      vscode: {
        postMessage: (request: (typeof requests)[number]) =>
          requests.push(request),
      },
      status: {},
      showError() {},
    },
  ) as (message: unknown) => void;
  function save(content: string) {
    get("#note-content").value = content;
    get("#note-form").fire("submit");
  }
  function create(title: string) {
    get("#note-new").fire("click");
    get("#note-title").value = title;
    save(title);
    return requests.at(-1)!.requestId;
  }
  function created(requestId: string, id: string) {
    receive({ type: "notes.created", requestId, id, updatedAt: "t1" });
  }
  return {
    create,
    created,
    save,
    receive,
    requests,
    id: get("#note-id"),
    content: get("#note-content"),
  };
}

for (const reversed of [false, true]) {
  void it(
    "keeps two creates distinct with " +
      (reversed ? "reversed" : "ordered") +
      " replies",
    () => {
      const { create, created, save, requests, id, content } = setup();
      const first = create("A");
      save("A edited");
      const second = create("B");
      assert.notEqual(first, second);
      if (reversed) created(second, "b");
      created(first, "a");
      assert.equal(id.value, reversed ? "b" : "");
      assert.equal(content.value, "B");
      if (!reversed) created(second, "b");
      created(first, "a");
      created("unknown", "other");
      save("B edited");
      assert.deepEqual(
        requests
          .filter((r) => r.type === "notes.update")
          .map((r) => [r.id, r.content]),
        [
          ["a", "A edited"],
          ["b", "B edited"],
        ],
      );
    },
  );
}
void it("retries a failed draft without accepting stale replies", () => {
  const { create, created, save, receive, requests, id, content } = setup();
  const failed = create("Draft");
  receive({ type: "notes.createFailed", requestId: failed });
  assert.equal(content.value, "Draft");
  save("Retry");
  const retry = requests.at(-1)!.requestId;
  assert.notEqual(retry, failed);
  receive({ type: "notes.createFailed", requestId: failed });
  created(failed, "wrong");
  assert.equal(id.value, "");
  created(retry, "correct");
  assert.equal(id.value, "correct");
});
