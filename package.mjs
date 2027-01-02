// Builds the extension and makes the upload files of the stores in packages/. The same source gives the same bytes.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { strFromU8, strToU8, zipSync } from "fflate";
import "./build.mjs";

const root = import.meta.dirname;
const out = join(root, "packages");
const SAME_TIME = new Date(2026, 0, 1); // a zip holds local time with no zone

const read = (folder, names) => Object.fromEntries(names.map((name) => [name.split(sep).join("/"), new Uint8Array(readFileSync(join(folder, name)))]));
function build(name) {
  const folder = join(root, name);
  const entries = readdirSync(folder, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile());
  return read(folder, entries.map((entry) => relative(folder, join(entry.parentPath, entry.name))));
}

// A store refuses the "key" field in the first upload, and it gives the extension an ID of its own.
const chromium = build("dist");
const { key, ...manifest } = JSON.parse(strFromU8(chromium["manifest.json"]));
chromium["manifest.json"] = strToU8(JSON.stringify(manifest, null, 2));
const tracked = execFileSync("git", ["ls-files", "-z"], { cwd: root, encoding: "utf8" }).split("\0").filter(Boolean);

const packages = {
  chromium,
  firefox: build("dist-firefox"),
  "firefox-source": read(root, tracked),
};
rmSync(out, { recursive: true, force: true });
mkdirSync(out);
for (const [store, files] of Object.entries(packages)) {
  const sorted = Object.fromEntries(Object.entries(files).sort(([a], [b]) => (a < b ? -1 : 1)));
  const zip = zipSync(sorted, { level: 9, mtime: SAME_TIME });
  const file = `${store}-${manifest.version}.zip`;
  writeFileSync(join(out, file), zip);
  console.log(`${createHash("sha256").update(zip).digest("hex")}  ${String(zip.length).padStart(8)}  packages/${file}`);
}
