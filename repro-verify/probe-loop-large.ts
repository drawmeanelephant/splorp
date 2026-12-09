import { mkdtemp, mkdir, writeFile, symlink } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { buildSite } from "../src/build.ts";
const tmp = await mkdtemp(path.join(os.tmpdir(), "blorp-looplarge-"));
const projectDir = path.join(tmp, "site");
const contentDir = path.join(projectDir, "content");
await mkdir(contentDir, { recursive: true });
await sharp({ create: { width: 20, height: 20, channels: 3, background: { r: 1, g: 2, b: 3 } } }).png().toFile(path.join(contentDir, "photo.png"));
for (let i = 0; i < 4; i++) {
  await sharp({ create: { width: 20 + i, height: 20 + i, channels: 3, background: { r: 1, g: 2, b: 3 } } }).jpeg({ quality: 95 }).toFile(path.join(contentDir, `pic${i}.jpg`));
}
for (let i = 0; i < 4; i++) await writeFile(path.join(contentDir, `clip${i}.mp4`), Buffer.alloc(1024 * (i + 1), i));
for (let i = 0; i < 4; i++) await writeFile(path.join(contentDir, `song${i}.mp3`), Buffer.alloc(512 * (i + 1), i));
for (let i = 0; i < 4; i++) await writeFile(path.join(contentDir, `note${i}.txt`), `text ${i}`);
for (let i = 0; i < 4; i++) await writeFile(path.join(contentDir, `code${i}.ts`), `export const x${i} = ${i};`);
await symlink(".", path.join(contentDir, "l"));
const started = Date.now();
try {
  const summary = await buildSite(projectDir, { quiet: true });
  console.log("BUILD OK in", Date.now() - started, "ms", JSON.stringify(summary));
} catch (e) {
  const err = e as Error;
  console.log("BUILD FAILED after", Date.now() - started, "ms:", err.message.slice(0, 400));
}
console.log("tmp", tmp);
