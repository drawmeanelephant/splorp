import { mkdtemp, mkdir, writeFile, readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { buildSite } from "../src/build.ts";
import { encodePathSegments, stripExtension } from "../src/files.ts";
const tmp = await mkdtemp(path.join(os.tmpdir(), "blorp-prefix-"));
const projectDir = path.join(tmp, "site");
const contentDir = path.join(projectDir, "content");
await mkdir(contentDir, { recursive: true });
await writeFile(path.join(contentDir, "a b&c'd#e%f+g.png"), "x");
await writeFile(path.join(contentDir, "café.txt"), "unicode");
await writeFile(path.join(contentDir, "cafe\u0301.txt"), "decomposed");
await writeFile(path.join(contentDir, "A.png"), "x");
await writeFile(path.join(contentDir, "a.png"), "x");
await buildSite(projectDir, { quiet: true });
const html = await readFile(path.join(projectDir, "dist", "index.html"), "utf8");
for (const line of html.split("\n")) {
  const m = line.match(/href="([^"]+)"[^>]*>(?:<span class="card-label">)?([^<]*)/);
  if (m && (m[2].includes("caf") || m[2].includes("png") || m[2].includes("a b"))) console.log(JSON.stringify(m[2]), "->", m[1]);
}
console.log("encode test", encodePathSegments("a b&c'd#e%f+g.png"));
console.log("strip .hidden", JSON.stringify(stripExtension(".hidden")), "noext", JSON.stringify(stripExtension("README")), "double", JSON.stringify(stripExtension("a.tar.gz")));
console.log("tmp", tmp);
