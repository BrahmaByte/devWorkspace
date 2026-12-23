import { readFileSync } from "node:fs";
import { join } from "node:path";

// Only bundled developer-authored assets are available to the renderer.
const assets = JSON.parse(
  readFileSync(join(__dirname, "ui.json"), "utf8"),
) as Record<string, string>;

export function asset(name: string): string {
  const value = assets[name];
  if (typeof value !== "string") throw new Error("Missing UI asset " + name);
  return value;
}

// Single pass. Inserted values are never interpreted as more slots.
export function template(name: string, slots: Record<string, string>): string {
  return asset(name).replace(
    /\{\{(\w+)\}\}|\/\* @slot (\w+) \*\//gu,
    (_match, html: string | undefined, code: string) => {
      const key = html ?? code;
      const value = slots[key];
      if (typeof value !== "string")
        throw new Error("Missing slot " + key + " in " + name);
      return value;
    },
  );
}
