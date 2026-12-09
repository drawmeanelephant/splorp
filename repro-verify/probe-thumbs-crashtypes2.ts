import { mkdtemp, mkdir, writeFile, readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { buildSite } from "../src/build.ts";
const tmp = await mkdtemp(path.join(os.tmpdir(), "blorp-thumbtypes2-"));
const projectDir = path.join(tmp, "site");
const contentDir = path.join(projectDir, "content");
await mkdir(contentDir, { recursive: true });
await sharp({ create: { width: 4000, height: 3000, channels: 3, background: { r: 1, g: 2, b: 3 } } }).jpeg().toFile(path.join(contentDir, "huge.jpg"));
await sharp({ create: { width: 2, height: 5000, channels: 3, background: { r: 1, g: 2, b: 3 } } }).png().toFile(path.join(contentDir, "needle.png"));
await sharp({ create: { width: 5000, height: 2, channels: 3, background: { r: 1, g: 2, b: 3 } } }).png().toFile(path.join(contentDir, "thread.png"));
await sharp({ create: { width: 333, height: 222, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 1 } } }).toColourspace("cmyk").jpeg().toFile(path.join(contentDir, "cmyk.jpg"));
await writeFile(path.join(contentDir, "truncated.png"), (await sharp({ create: { width: 120, height: 90, channels: 3, background: { r: 1, g: 2, b: 3 } } }).png().toBuffer()).subarray(0, 30));
await buildSite(projectDir, { quiet: true });
const html = await readFile(path.join(projectDir, "dist", "index.html"), "utf8");
for (const m of html.matchAll(/<a class="card img-card" href="([^"]+)">(?:<img src="([^"]+)"(?: width="(\d+)" height="(\d+)")?[^>]*>)?<span class="card-label">([^<]*)/g)) {
  const fileName = m[1].slice("/_view/".length, -".html".length).split("/").map(decodeURIComponent).join("/");
  const thumbRel = m[2].slice("/_thumbs/".length, -".webp".length).split("/").map(decodeURIComponent).join("/");
  let actual = "n/a";
  try { const md = await sharp(path.join(projectDir, "dist", "_thumbs", thumbRel + ".webp")).metadata(); actual = `${md.width}x${md.height}`; } catch (e) { actual = "ERR " + (e as Error).message.slice(0,40); }
  const srcMeta = await sharp(path.join(contentDir, fileName)).metadata().catch(() => ({ width: "?", height: "?" }));
  console.log(fileName, "source", srcMeta.width + "x" + srcMeta.height, "html dims", m[3], m[4], "actual thumb", actual, "src", m[2]);
}
console.log("tmp", tmp);
