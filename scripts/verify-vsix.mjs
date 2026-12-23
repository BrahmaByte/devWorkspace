import { readFileSync } from "node:fs";
import process from "node:process";
import { crc32, inflateRawSync } from "node:zlib";

const archivePath = process.argv[2];
if (!archivePath)
  throw new Error("Usage: node scripts/verify-vsix.mjs <archive.vsix>");

const archive = readFileSync(archivePath);
const signatures = {
  central: 0x02014b50,
  end: 0x06054b50,
  local: 0x04034b50,
};
let endOffset = -1;
for (let index = archive.length - 22; index >= 0; index -= 1) {
  if (archive.readUInt32LE(index) === signatures.end) {
    endOffset = index;
    break;
  }
}
if (endOffset < 0) throw new Error("VSIX central directory was not found.");

const entryCount = archive.readUInt16LE(endOffset + 10);
let offset = archive.readUInt32LE(endOffset + 16);
const entries = new Map();
for (let index = 0; index < entryCount; index += 1) {
  if (archive.readUInt32LE(offset) !== signatures.central)
    throw new Error("VSIX central directory is malformed.");
  const flags = archive.readUInt16LE(offset + 8);
  const method = archive.readUInt16LE(offset + 10);
  const checksum = archive.readUInt32LE(offset + 16);
  const compressedSize = archive.readUInt32LE(offset + 20);
  const uncompressedSize = archive.readUInt32LE(offset + 24);
  const nameLength = archive.readUInt16LE(offset + 28);
  const extraLength = archive.readUInt16LE(offset + 30);
  const commentLength = archive.readUInt16LE(offset + 32);
  const localOffset = archive.readUInt32LE(offset + 42);
  const name = archive
    .subarray(offset + 46, offset + 46 + nameLength)
    .toString("utf8");
  if (entries.has(name)) throw new Error(`VSIX has duplicate entry ${name}.`);
  entries.set(name, {
    flags,
    method,
    checksum,
    compressedSize,
    uncompressedSize,
    localOffset,
  });
  offset += 46 + nameLength + extraLength + commentLength;
}

const readEntry = (name) => {
  const entry = entries.get(name);
  if (!entry) throw new Error(`VSIX entry ${name} was not found.`);
  const local = entry.localOffset;
  if (archive.readUInt32LE(local) !== signatures.local)
    throw new Error(`VSIX entry ${name} has an invalid local header.`);
  if (archive.readUInt16LE(local + 8) !== entry.method)
    throw new Error(
      `VSIX entry ${name} has a mismatched local compression method.`,
    );
  if (archive.readUInt16LE(local + 6) !== entry.flags)
    throw new Error(`VSIX entry ${name} has mismatched local flags.`);
  // With a data descriptor, writers can leave these local fields unset.
  if (
    !(entry.flags & 8) &&
    (archive.readUInt32LE(local + 14) !== entry.checksum ||
      archive.readUInt32LE(local + 18) !== entry.compressedSize ||
      archive.readUInt32LE(local + 22) !== entry.uncompressedSize)
  )
    throw new Error(`VSIX entry ${name} has mismatched local size or CRC.`);
  const nameLength = archive.readUInt16LE(local + 26);
  const extraLength = archive.readUInt16LE(local + 28);
  const localName = archive.toString(
    "utf8",
    local + 30,
    local + 30 + nameLength,
  );
  if (localName !== name)
    throw new Error(`VSIX entry ${name} has a mismatched local filename.`);
  const start = local + 30 + nameLength + extraLength;
  const compressed = archive.subarray(start, start + entry.compressedSize);
  const contents =
    entry.method === 0
      ? compressed
      : entry.method === 8
        ? inflateRawSync(compressed)
        : undefined;
  if (
    !contents ||
    contents.length !== entry.uncompressedSize ||
    crc32(contents) !== entry.checksum
  )
    throw new Error(`VSIX entry ${name} could not be verified.`);
  return contents;
};

for (const name of entries.keys()) readEntry(name);

const required = [
  "extension.vsixmanifest",
  "extension/LICENSE.txt",
  "extension/assets/devdashboardv1-icon.png",
  "extension/assets/dashboard-view.svg",
  "extension/assets/fonts/NotoSansJP.ttf",
  "extension/assets/fonts/OFL.txt",
  "extension/assets/fonts/NotoSansArabic.ttf",
  "extension/assets/fonts/NotoSansDevanagari.ttf",
  "extension/assets/fonts/OFL-Arabic.txt",
  "extension/assets/fonts/OFL-Devanagari.txt",
  "extension/assets/screenshots/carousel.gif",
  ...[
    "home-light",
    "home-dark",
    "notes",
    "jira-reader",
    "knowledge",
    "settings",
  ].map((name) => `extension/assets/screenshots/${name}.png`),
  "extension/package.json",
  "extension/readme.md",
  "extension/dist/src/extension/extension.js",
  "extension/dist/src/webview/app/ui.json",
  "extension/node_modules/sql.js/dist/sql-wasm.js",
  "extension/node_modules/sql.js/dist/sql-wasm.wasm",
];
for (const name of required)
  if (!entries.has(name)) throw new Error(`VSIX is missing ${name}.`);

const forbidden = [...entries.keys()].filter(
  (name) =>
    /^extension\/(?:tests?|docs?|scripts?|src|graphify-out)\//u.test(name) ||
    name === "extension/.graphifyignore" ||
    /\.(?:map|ts|sqlite|db|env|vsix|pem|key|pfx|p12)$/iu.test(name) ||
    /(?:^|\/)\.(?:env(?:\.[^/]+)?|npmrc)(?:$|\/)/iu.test(name) ||
    (/\.md$/iu.test(name) && name !== "extension/readme.md"),
);
if (forbidden.length)
  throw new Error(
    `VSIX contains release-excluded files: ${forbidden.join(", ")}`,
  );

const packagedManifest = JSON.parse(
  readEntry("extension/package.json").toString("utf8"),
);
const sourceManifest = JSON.parse(readFileSync("package.json", "utf8"));
if (
  packagedManifest.publisher !== sourceManifest.publisher ||
  packagedManifest.name !== sourceManifest.name
)
  throw new Error(
    "VSIX publisher or extension name does not match package.json.",
  );
if (packagedManifest.version !== sourceManifest.version)
  throw new Error("VSIX version does not match package.json.");
const vsixManifest = readEntry("extension.vsixmanifest").toString("utf8");
if (!vsixManifest.includes(`Version="${sourceManifest.version}"`))
  throw new Error("VSIX manifest does not contain the release version.");

// Packaging screenshots does not host README images. Check the actual URLs
// rewritten into the packaged README before a Marketplace upload.
if (process.argv.includes("--check-public-images")) {
  const readme = readEntry("extension/readme.md").toString("utf8");
  const urls = new Set([
    ...[...readme.matchAll(/!\[[^\]]*\]\((https:\/\/[^\s)]+)\)/gu)].map(
      (match) => match[1],
    ),
    ...[...readme.matchAll(/<img\b[^>]*\bsrc="(https:\/\/[^"\s]+)"/gu)].map(
      (match) => match[1],
    ),
  ]);
  const failures = (
    await Promise.all(
      [...urls].map(async (url) => {
        try {
          let response = await globalThis.fetch(url, {
            method: "HEAD",
            signal: globalThis.AbortSignal.timeout(15_000),
          });
          // The gallery icon API serves GET but rejects HEAD.
          if (response.status === 405 || response.status === 501) {
            response = await globalThis.fetch(url, {
              headers: { Range: "bytes=0-511" },
              signal: globalThis.AbortSignal.timeout(15_000),
            });
            await response.body?.cancel();
          }
          if (
            !response.ok ||
            !response.headers.get("content-type")?.startsWith("image/")
          )
            return `${url}: HTTP ${response.status}, not a publicly accessible image`;
          return undefined;
        } catch {
          return `${url}: unavailable (check public hosting and network)`;
        }
      }),
    )
  ).filter(Boolean);
  if (failures.length)
    throw new Error(
      "Marketplace images would be broken:\n" + failures.join("\n"),
    );
  process.stdout.write(`Verified ${urls.size} public README images.\n`);
}

process.stdout.write(
  `Verified ${archivePath}: ${entries.size} files, version ${sourceManifest.version}.\n`,
);
