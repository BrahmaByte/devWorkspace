import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";

const browser = process.argv[2];
assert.ok(browser, "Run npm run build, then pass the Chrome executable path.");
const require = createRequire(import.meta.url);
const { createWebviewHtml } = require("../dist/src/webview/app/shell.js");
const html = createWebviewHtml("file:");
const scriptTag = html.match(/<script nonce="[^"]+">/)[0];
const check = `
  window.acquireVsCodeApi=()=>({getState:()=>({}),setState:()=>{},postMessage:()=>{}});
  window.addEventListener("DOMContentLoaded",()=>{
    document.querySelector('[data-view="calendar"]').hidden=false;
    const card=document.querySelector("#calendar-planner");
    const menu=document.querySelector("#calendar-filter-menu");
    const panel=document.querySelector("#calendar-filter-panel");
    card.style.width="320px";
    menu.querySelector("summary").click();
    const bounds=card.getBoundingClientRect(),filters=panel.getBoundingClientRect();
    document.body.dataset.calendarLayout=menu.open&&filters.width>0
      &&filters.left>=bounds.left&&filters.right<=bounds.right?"passed":"clipped";
  });
`;
const directory = await mkdtemp(join(tmpdir(), "calendar-layout-"));
try {
  const fixture = join(directory, "calendar.html");
  await writeFile(
    fixture,
    html.replace(scriptTag, scriptTag + check + "</script>" + scriptTag),
  );
  const { stdout } = await promisify(execFile)(
    browser,
    [
      "--headless",
      "--no-proxy-server",
      `--user-data-dir=${directory}`,
      "--window-size=1440,900",
      "--dump-dom",
      pathToFileURL(fixture).href,
    ],
    { timeout: 30000, maxBuffer: 2_000_000 },
  );
  assert.ok(
    stdout.includes('data-calendar-layout="passed"'),
    "Filters must fit inside a 320 px Planner card in a wide window.",
  );
  process.stdout.write("Planner Filters fit inside the resized card.\n");
} finally {
  await rm(directory, { recursive: true, force: true });
}
