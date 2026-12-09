import { mkdtemp, mkdir, writeFile, readFile, readdir, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { buildSite } from "../src/build.ts";

const tmp = await mkdtemp(path.join(os.tmpdir(), "blorp-messy-"));
const projectDir = path.join(tmp, "site");
const contentDir = path.join(projectDir, "content");
await mkdir(contentDir, { recursive: true });

const names = [
  "plain.png",
  "with space.png",
  "100%.png",
  "a&b.png",
  'quote"double.png',
  "quote'single.png",
  "hash#tag.png",
  "question?mark.png",
  "plus+comma,semi;eq=.png",
  "less<greater>.png",
  "at@dollar$caret^.png",
  "bracket[1].png",
  "unicode-café-東京-😀.png",
  "leading space.png",
  "trailing space .png",
  "dots..inside.png",
  "back\\slash.png",
  "line\nbreak.png",
  "A.png",
];
for (const [i, name] of names.entries()) {
  await sharp({ create: { width: 10 + i, height: 20 + i, channels: 3, background: { r: i * 10, g: 20, b: 30 } } })
    .png()
    .toFile(path.join(contentDir, name));
}
// valid text/code/archive names with messy chars
for (const name of ["notes .. draft.txt", " back\\slash.txt", " leading.txt", "trailing.txt ", "line\nbreak.txt"]) {
  await writeFile(path.join(contentDir, name), "hello " + name);
}
await writeFile(path.join(contentDir, ".index.txt"), "Root title\r\nBody line 1\r\nBody line 2");
await mkdir(path.join(contentDir, "empty dir"));
await mkdir(path.join(contentDir, "dotfiles only"));
await writeFile(path.join(contentDir, "dotfiles only", ".hidden"), "x");
await writeFile(path.join(contentDir, "empty dir", ".index.txt"), "");
await mkdir(path.join(contentDir, "nested", "deep", "deeper"), { recursive: true });
await writeFile(path.join(contentDir, "nested", "deep", "deeper", ".index.txt"), "No trailing newline title");

const summary = await buildSite(projectDir, { quiet: true });
console.log("SUMMARY", JSON.stringify(summary));

const dist = path.join(projectDir, "dist");
const html = await readFile(path.join(dist, "index.html"), "utf8");
const hrefs = [...html.matchAll(/href="([^"]+)"/g)].map((m) => m[1]);
const srcs = [...html.matchAll(/src="([^"]+)"/g)].map((m) => m[1]);
console.log("HREF COUNT", hrefs.length);
let missing = 0;
for (const url of [...hrefs, ...srcs]) {
  if (!url.startsWith("/")) continue;
  const decoded = decodeURIComponent(url);
  const filePath = decoded.endsWith("/") ? path.join(dist, decoded, "index.html") : path.join(dist, decoded);
  try { await stat(filePath); } catch { console.log("MISSING", JSON.stringify(url), "=>", filePath.slice(dist.length)); missing++; }
}
console.log("missing", missing);
console.log("targets", await readFile(path.join(dist, "_assets", "targets.json"), "utf8"));
// emit label/href pairs for images
for (const m of html.matchAll(/<a class="card img-card" href="([^"]+)">(?:<img src="([^"]+)" width="(\d+)" height="(\d+)"[^>]*>)?<span class="card-label">([^<]*)/g)) {
  console.log("CARD", JSON.stringify(m[5]), "view", m[1], "thumb", m[2], "dims", m[3], m[4]);
}
console.log("TMP", tmp);
