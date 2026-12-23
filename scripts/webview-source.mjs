import { readFileSync } from "node:fs";
import { URL } from "node:url";

const root = new URL("../src/webview/ui/", import.meta.url);

// Build and lint share this single-level expansion. Only authored filenames
// within the script's own directory are accepted as parts.
export function readFeature(file) {
  const source = readFileSync(new URL(file, root), "utf8");
  const directory = file.slice(0, -3);
  return source.replace(/\/\* @part (\w+) \*\//gu, (_, part) =>
    readFileSync(new URL(directory + "/" + part + ".js", root), "utf8"),
  );
}
