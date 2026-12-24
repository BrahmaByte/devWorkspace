import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { it } from "node:test";
import { gunzipSync, inflateSync } from "node:zlib";
import { exportConfluencePage } from "../../src/infrastructure/confluence/exportPage";
import { parseWebviewRequest } from "../../src/webview/protocol/validation";

void it("exports a local PDF and a self-contained compressed Confluence document", async () => {
  const largePng = Buffer.alloc(24);
  largePng.writeUInt32BE(5000, 16);
  largePng.writeUInt32BE(5000, 20);
  const page = {
    page: {
      id: "42",
      title: "User guide",
      updatedAt: "",
      webUrl: "https://wiki.example.test/pages/42",
    },
    headings: [
      { id: "reader-section-1", level: 2, text: "Setup" },
      { id: "reader-section-2", level: 3, text: "Details" },
    ],
    html: '<h2 data-reader-anchor="setup" data-reader-id="reader-section-1">Setup</h2><h3 data-reader-id="reader-section-2">Details</h3><p>Deploy <strong>only</strong> <a data-reader-link="safe">after</a> approval.</p><p>Release notes — <em>emphasis</em> <u>underlined</u> <del>obsolete</del></p><table><tr><th>Name</th><th>Role</th></tr><tr><td><p>Sam</p></td><td><p>Owner</p></td></tr></table><img data-reader-media="oversized"><ol><li>Initialize</li><li>Deploy</li></ol><pre>  indented\n  next</pre><a data-reader-fragment="setup" data-reader-link="original">Jump</a><p><a data-reader-link="safe">Guide</a> <a data-reader-link="unsafe">Other</a></p><img data-reader-media="diagram"><script>alert(1)</script>',
    links: {
      original: "https://wiki.example.test/pages/42#setup",
      safe: "https://example.test/guide",
      unsafe: "javascript:alert(1)",
    },
    media: [
      {
        id: "oversized",
        alt: "Large diagram",
        dataUrl: "data:image/png;base64," + largePng.toString("base64"),
      },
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
  assert.match(context, /<h2 id="section-1">Setup<\/h2>/u);
  assert.match(context, /href="https:\/\/example.test\/guide"/u);
  assert.match(context, /data:image\/svg\+xml;base64,/u);
  assert.doesNotMatch(context, /javascript:|<script/u);
  assert.match(context, /href="#section-1">Jump/u);
  const bytes = await exportConfluencePage(page, "pdf");
  const pdf = bytes.toString("latin1");
  assert.match(pdf, /\/BaseFont \/Helvetica/u);
  assert.match(pdf, /\/Outlines/u);
  assert.match(pdf, /\/S \/GoTo[\s\S]*?anchor-1/u);
  assert.doesNotMatch(
    pdf,
    /\/URI \(https:\/\/wiki.example.test\/pages\/42#setup\)/u,
  );
  assert.match(pdf, /\/S \/GoTo[\s\S]*?reader-section-1/u);
  assert.match(pdf, /\/S \/GoTo[\s\S]*?reader-section-2/u);

  const content = [
    ...pdf.matchAll(
      /<<[^<>]*\/Filter \/FlateDecode[^<>]*>>\nstream\n([\s\S]*?)\nendstream/gu,
    ),
  ]
    .map((match) =>
      inflateSync(Buffer.from(match[1]!, "latin1")).toString("latin1"),
    )
    .find((stream) => stream.includes("BT"));
  assert.ok(content);
  assert.match(content, /2 Tr/u);
  assert.match(content, /1 0 -0\.\d+ 1 /u);

  const directory = mkdtempSync(join(tmpdir(), "workdeck-pdf-"));
  const extracted = (() => {
    try {
      const path = join(directory, "export.pdf");
      writeFileSync(path, bytes);
      const output = join(directory, "export.txt");
      const result = spawnSync(
        "pdftotext",
        ["-layout", "-enc", "UTF-8", path, output],
        { encoding: "utf8" },
      );
      return {
        ...result,
        stdout: result.status === 0 ? readFileSync(output, "utf8") : "",
      };
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  })();
  if (
    extracted.error &&
    (extracted.error as NodeJS.ErrnoException).code !== "ENOENT"
  )
    throw extracted.error;
  if (!extracted.error) {
    assert.equal(extracted.status, 0, extracted.stderr);
    extracted.stdout = extracted.stdout.replace(/\r\n/gu, "\n");
    assert.match(extracted.stdout, /Deploy only after approval\./u);
    assert.match(
      extracted.stdout,
      /Contents[\s\S]*Setup[\s\S]*Details[\s\S]*Setup/u,
    );
    assert.match(
      extracted.stdout,
      /Release notes — emphasis underlined obsolete/u,
    );
    assert.match(extracted.stdout, /Sam/u);
    assert.match(extracted.stdout, /Owner/u);
    assert.match(
      extracted.stdout,
      /Image exceeds the PDF pixel limit: Large diagram/u,
    );
    assert.match(extracted.stdout, /1\. Initialize\n2\. Deploy/u);
    assert.match(extracted.stdout, / +indented\n +next/u);
  }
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
      noteId: "00000000-0000-4000-8000-000000000042",
    }).ok,
    true,
  );
  assert.equal(
    parseWebviewRequest({
      type: "confluence.export",
      id: "42",
      noteId: "not-a-uuid",
    }).ok,
    false,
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
