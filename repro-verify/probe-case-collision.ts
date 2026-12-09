import { mkdtemp, mkdir, writeFile, readFile, readdir } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { buildSite } from "../src/build.ts";
const tmp = await mkdtemp(path.join(os.tmpdir(), "blorp-case-"));
const projectDir = path.join(tmp, "site");
const contentDir = path.join(projectDir, "content");
await mkdir(contentDir, { recursive: true });
await sharp({ create: { width: 10, height: 10, channels: 3, background: { r: 255, g: 0, b: 0 } } }).png().toFile(path.join(contentDir, "A.png"));
await sharp({ create: { width: 20, height: 30, channels: 3, background: { r: 0, g: 0, b: 255 } } }).png().toFile(path.join(contentDir, "a.png"));
await writeFile(path.join(contentDir, ".A.png.txt"), "UPPER A TITLE");
await writeFile(path.join(contentDir, ".a.png.txt"), "lower a title");
const summary = await buildSite(projectDir, { quiet: true });
console.log("content entries", (await readdir(contentDir)).filter(n => !n.startsWith(".")).join(" | "));
console.log("summary", JSON.stringify(summary));
const dist = path.join(projectDir, "dist");
console.log("raw entries", (await readdir(path.join(dist, "_raw"))).join(" | "));
console.log("thumb entries", (await readdir(path.join(dist, "_thumbs"))).join(" | "));
console.log("view entries", (await readdir(path.join(dist, "_view"))).join(" | "));
const html = await readFile(path.join(dist, "index.html"), "utf8");
for (const m of html.matchAll(/<a class="card img-card" href="([^"]+)">(?:<img src="([^"]+)" width="(\d+)" height="(\d+)"[^>]*>)?<span class="card-label">([^<]*)/g)) console.log("CARD", JSON.stringify(m[5]), m[1], "thumb", m[2], m[3], m[4]);
for (const n of ["A.png", "a.png"]) {
  const raw = await sharp(path.join(dist, "_raw", n)).metadata();
  const thumb = await sharp(path.join(dist, "_thumbs", n + ".webp")).metadata();
  const view = await readFile(path.join(dist, "_view", n + ".html"), "utf8");
  console.log("DIST", n, "raw dims", raw.width, raw.height, "thumb dims", thumb.width, thumb.height, "title", (view.match(/<strong>([^<]*)/) || [])[1]);
}
console.log("tmp", tmp);
