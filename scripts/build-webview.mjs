import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join, sep } from "node:path";
import { Script } from "node:vm";

const root = "src/webview/ui";
const output = "dist/src/webview/app";
const files = (await readdir(root, { recursive: true })).sort();
const assets = new Map();
for (const file of files) {
  if (!/\.(?:html|js|css|svg)$/u.test(file)) continue;
  const content = await readFile(join(root, file), "utf8");
  if (file.endsWith(".js")) new Script(content, { filename: file });
  assets.set(file.split(sep).join("/"), content);
}
await mkdir(output, { recursive: true });
await writeFile(
  join(output, "ui.json"),
  JSON.stringify(Object.fromEntries(assets)),
);
