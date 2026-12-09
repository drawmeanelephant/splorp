import { mkdtemp, mkdir, writeFile, symlink, readdir } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { buildSite } from "../src/build.ts";
const tmp = await mkdtemp(path.join(os.tmpdir(), "blorp-loopimg-"));
const projectDir = path.join(tmp, "site");
const contentDir = path.join(projectDir, "content");
await mkdir(path.join(contentDir, "album"), { recursive: true });
await sharp({ create: { width: 100, height: 80, channels: 3, background: { r: 1, g: 2, b: 3 } } }).png().toFile(path.join(contentDir, "album", "photo.png"));
await writeFile(path.join(contentDir, "album", ".index.txt"), "Album");
await symlink(".", path.join(contentDir, "album", "loop"));
const summary = await buildSite(projectDir, { quiet: true });
console.log("summary", JSON.stringify(summary));
const count = async (d: string): Promise<number> => { let n = 0; for (const e of await readdir(d, { withFileTypes: true })) { if (e.isDirectory()) n += await count(path.join(d, e.name)); else n++; } return n; };
console.log("dist files", await count(path.join(projectDir, "dist")));
const walk = async (d: string, rel: string, out: string[]) => {
  if (out.length >= 12) return;
  for (const e of await readdir(d, { withFileTypes: true })) {
    if (out.length >= 12) return;
    const r = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) await walk(path.join(d, e.name), r, out);
    else out.push(r);
  }
};
const out: string[] = [];
await walk(path.join(projectDir, "dist", "_raw"), "", out);
console.log("raw sample", out.join("\n"));
console.log("tmp", tmp);
