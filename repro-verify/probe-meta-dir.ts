import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { buildSite } from "../src/build.ts";
for (const variant of ["index-dir", "image-meta-dir"]) {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "blorp-meta-dir-"));
  const projectDir = path.join(tmp, "site");
  const contentDir = path.join(projectDir, "content");
  await mkdir(contentDir, { recursive: true });
  if (variant === "index-dir") await mkdir(path.join(contentDir, ".index.txt"));
  else {
    await sharp({ create: { width: 10, height: 10, channels: 3, background: { r: 1, g: 2, b: 3 } } }).png().toFile(path.join(contentDir, "photo.png"));
    await mkdir(path.join(contentDir, ".photo.png.txt"));
  }
  try { await buildSite(projectDir, { quiet: true }); console.log(variant, "BUILD OK"); }
  catch (e) { console.log(variant, "ERROR", (e as Error).code, (e as Error).message); }
}
