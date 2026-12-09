import { mkdtemp, mkdir, writeFile, readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { buildSite } from "../src/build.ts";
const tmp = await mkdtemp(path.join(os.tmpdir(), "blorp-thumbs-"));
const projectDir = path.join(tmp, "site");
const contentDir = path.join(projectDir, "content");
await mkdir(contentDir, { recursive: true });
// EXIF orientation 6 (rotate 90 CW) on 100x40 image
const exif = Buffer.from([0x4d,0x4d,0x00,0x2a,0x00,0x00,0x00,0x08,0x00,0x01,0x01,0x12,0x00,0x03,0x00,0x00,0x00,0x01,0x00,0x06,0x00,0x00,0x00,0x00,0x00,0x00]);
await sharp({ create: { width: 100, height: 40, channels: 3, background: { r: 200, g: 10, b: 10 } } })
  .jpeg().withMetadata({ orientation: 6 }).toFile(path.join(contentDir, "rotated.jpg"));
// tiny
await sharp({ create: { width: 1, height: 1, channels: 3, background: { r: 1, g: 2, b: 3 } } }).png().toFile(path.join(contentDir, "tiny.png"));
// odd aspect
await sharp({ create: { width: 1000, height: 10, channels: 3, background: { r: 1, g: 2, b: 3 } } }).png().toFile(path.join(contentDir, "panorama.png"));
// animated gif (3 frames)
const frames = [];
for (let i=0;i<3;i++) frames.push(await sharp({ create: { width: 50, height: 40, channels: 4, background: { r: i*80, g: 0, b: 0, alpha: 1 } } }).png().toBuffer());
await sharp(frames, { join: { animated: true } }).gif().toFile(path.join(contentDir, "anim.gif"));
// corrupt and truncated
await writeFile(path.join(contentDir, "corrupt.png"), Buffer.from("not an image at all"));
const full = await sharp({ create: { width: 200, height: 150, channels: 3, background: { r: 5, g: 6, b: 7 } } }).jpeg().toBuffer();
await writeFile(path.join(contentDir, "truncated.jpg"), full.subarray(0, Math.floor(full.length * 0.4)));
await buildSite(projectDir, { quiet: true });
const html = await readFile(path.join(projectDir, "dist", "index.html"), "utf8");
for (const m of html.matchAll(/<a class="card img-card" href="([^"]+)">(?:<img src="([^"]+)"(?: width="(\d+)" height="(\d+)")?[^>]*>)?<span class="card-label">([^<]*)/g)) {
  console.log("CARD", m[5], "src", m[2], "dims", m[3], m[4]);
}
for (const f of ["rotated.jpg","tiny.png","panorama.png","anim.gif","corrupt.png","truncated.jpg"]) {
  const p = path.join(projectDir, "dist", "_thumbs", f + ".webp");
  try {
    const meta = await sharp(p).metadata();
    console.log("THUMB", f, "actual", meta.width, meta.height, meta.pages || "", meta.pageHeight || "");
  } catch (e) { console.log("THUMB", f, "MISSING/ERR", (e as Error).message.slice(0,80)); }
}
const orig = await sharp(path.join(contentDir, "rotated.jpg")).metadata();
console.log("ORIG rotated", orig.width, orig.height, "orientation", orig.orientation);
console.log("TMP", tmp);
