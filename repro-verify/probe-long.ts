import { mkdtemp, mkdir, writeFile, readFile, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { buildSite } from "../src/build.ts";

const tmp = await mkdtemp(path.join(os.tmpdir(), "blorp-long-"));
const projectDir = path.join(tmp, "site");
const contentDir = path.join(projectDir, "content");
await mkdir(contentDir, { recursive: true });
const name = "a".repeat(251) + ".png";
console.log("filename bytes", Buffer.byteLength(name));
await sharp({ create: { width: 10, height: 10, channels: 3, background: { r: 1, g: 2, b: 3 } } }).png().toFile(path.join(contentDir, name));
try {
  await buildSite(projectDir, { quiet: true });
  console.log("BUILD OK");
} catch (e) {
  console.log("BUILD ERROR", (e as Error).code, (e as Error).message);
}
console.log("tmp", tmp);
