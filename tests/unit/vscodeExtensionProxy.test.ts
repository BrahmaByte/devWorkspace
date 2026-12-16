import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { it } from "node:test";
import { runInNewContext } from "node:vm";

import {
  validateProxyCa,
  validateProxyUrl,
} from "../../src/infrastructure/http/extensionProxy";

void it("reports a proxy change only after saving a different configuration", async () => {
  let saved: string | undefined = JSON.stringify({
    url: "http://proxy.test:8080",
  });
  let writes = 0;
  const secrets = {
    get: () => Promise.resolve(saved),
    store: (_key: string, value: string) => {
      saved = value;
      writes++;
      return Promise.resolve();
    },
    delete: () => {
      saved = undefined;
      writes++;
      return Promise.resolve();
    },
  };
  type Choice = { label: string };
  let mode: number | undefined;
  let url = "http://proxy.test:8080";
  let certificate: string | undefined = "Use default trusted certificates";
  const vscode = {
    window: {
      showQuickPick: (items: Choice[] | string[]) =>
        Promise.resolve(
          typeof items[0] === "string" ? certificate : items[mode ?? -1],
        ),
      showInputBox: (options: { title: string }) =>
        Promise.resolve(options.title.endsWith("URL") ? url : ""),
      showInformationMessage: () => Promise.resolve(undefined),
    },
  };
  const exports: Record<string, unknown> = {};
  runInNewContext(
    readFileSync(
      "dist/src/infrastructure/vscode/vscodeExtensionProxy.js",
      "utf8",
    ),
    {
      exports,
      require: (name: string) =>
        name === "vscode" ? vscode : { validateProxyCa, validateProxyUrl },
    },
  );
  const Proxy = exports.VscodeExtensionProxy as new (
    storage: typeof secrets,
  ) => {
    configure(): Promise<boolean>;
  };
  const proxy = new Proxy(secrets);

  assert.equal(await proxy.configure(), false);
  mode = 1;
  certificate = undefined;
  assert.equal(await proxy.configure(), false);
  certificate = "Use default trusted certificates";
  assert.equal(await proxy.configure(), false);
  assert.equal(writes, 0);

  url = "http://other-proxy.test:8080";
  assert.equal(await proxy.configure(), true);
  assert.match(saved ?? "", /other-proxy\.test/u);
  mode = 0;
  assert.equal(await proxy.configure(), true);
  assert.equal(saved, undefined);
  assert.equal(await proxy.configure(), false);
  assert.equal(writes, 2);
});
