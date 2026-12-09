import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { buildSite } from "../src/build.ts";
for (const stemLen of [240, 245, 246, 247, 248, 249, 250]) {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "blorp-longn-"));
  const projectDir = path.join(tmp, "site");
  const contentDir = path.join(projectDir, "content");
  await mkdir(contentDir, { recursive: true });
  const name = "a".repeat(stemLen) + ".png";
  await sharp({ create: { width: 10, height: 10, channels: 3, background: { r: 1, g: 2, b: 3 } } }).png().toFile(path.join(contentDir, name));
  try { await buildSite(projectDir, { quiet: true }); console.log("stem", stemLen, "name bytes", Buffer.byteLength(name), "BUILD OK"); }
  catch (e) {
    const msg = (e as Error).message;
    console.log("stem", stemLen, "name bytes", Buffer.byteLength(name), "ERROR", (e as Error).code, msg.match(/open '[^']*?'/)?.[0].slice(0, 40), msg.includes(name + ".webp") ? "thumb output" : msg.includes(`.${name}.txt`) ? "metadata" : "other");
  }
}
