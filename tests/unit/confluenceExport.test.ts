import assert from "node:assert/strict";
import { it } from "node:test";
import { gunzipSync } from "node:zlib";
import { exportConfluencePage } from "../../src/infrastructure/confluence/exportPage";
import { parseWebviewRequest } from "../../src/webview/protocol/validation";

void it("exports a local PDF and a self-contained compressed Confluence document", async () => {
  const page = {
    page: {
      id: "42",
      title: "User guide",
      updatedAt: "",
      webUrl: "https://wiki.example.test/pages/42",
    },
    headings: [],
    html: '<h2>Setup</h2><p><a data-reader-link="safe">Guide</a> <a data-reader-link="unsafe">Other</a></p><img data-reader-media="diagram"><script>alert(1)</script>',
    links: {
      safe: "https://example.test/guide",
      unsafe: "javascript:alert(1)",
    },
    media: [
      {
        id: "diagram",
        alt: "Example diagram",
        dataUrl:
          "data:image/svg+xml;base64," +
          Buffer.from(
            '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10"/></svg>',
          ).toString("base64"),
      },
    ],
  };
  const context = gunzipSync(
    await exportConfluencePage(page, "context"),
  ).toString();
  assert.match(context, /<h2>Setup<\/h2>/u);
  assert.match(context, /href="https:\/\/example.test\/guide"/u);
  assert.match(context, /data:image\/svg\+xml;base64,/u);
  assert.doesNotMatch(context, /javascript:|<script/u);
  const pdf = (await exportConfluencePage(page, "pdf")).toString("latin1");
  assert.match(pdf, /^%PDF-/u);
  assert.match(pdf, /\/URI \(https:\/\/example.test\/guide\)/u);
  assert.equal(
    parseWebviewRequest({ type: "confluence.export", id: "42" }).ok,
    true,
  );
  assert.equal(
    parseWebviewRequest({
      type: "confluence.export",
      id: "42",
      path: "/tmp/export",
    }).ok,
    false,
  );
});
