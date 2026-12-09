import { mkdtemp, mkdir, writeFile, readFile, utimes } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { buildSite } from "../src/build.ts";
const tmp = await mkdtemp(path.join(os.tmpdir(), "blorp-stale-"));
const projectDir = path.join(tmp, "site");
const contentDir = path.join(projectDir, "content");
await mkdir(contentDir, { recursive: true });
const imgPath = path.join(contentDir, "photo.png");
const make = async (w: number, h: number, r: number, g: number, b: number, padTo?: number) => {
  let buf = await sharp({ create: { width: w, height: h, channels: 3, background: { r, g, b } } }).png().toBuffer();
  if (padTo) {
    if (buf.length > padTo) throw new Error(`too big ${buf.length} > ${padTo}`);
    const chunk = Buffer.alloc(padTo - buf.length);
    chunk.writeUInt32BE(chunk.length - 12, 0);
    chunk.write("tEXt", 4, "ascii");
    chunk.write("pad", 8, "ascii");
    const crc = 0;
    chunk.writeUInt32BE(crc, chunk.length - 4);
    buf = Buffer.concat([buf.subarray(0, buf.length - 12), chunk, buf.subarray(buf.length - 12)]);
  }
  return buf;
};
const fixedTime = new Date("2020-01-02T03:04:05.000Z");
const red = await make(100, 50, 255, 0, 0);
await writeFile(imgPath, red);
await utimes(imgPath, fixedTime, fixedTime);
await buildSite(projectDir, { quiet: true });
const readDims = async () => {
  const html = await readFile(path.join(projectDir, "dist", "index.html"), "utf8");
  const m = html.match(/<img src="\/_thumbs\/photo\.png\.webp" width="(\d+)" height="(\d+)"/);
  const meta = await sharp(path.join(projectDir, "dist", "_thumbs", "photo.png.webp")).metadata();
  return { html: m?.slice(1), actual: [meta.width, meta.height] };
};
console.log("first build", JSON.stringify(await readDims()));
const blue = await make(50, 100, 0, 0, 255, red.length);
console.log("sizes", red.length, blue.length);
await writeFile(imgPath, blue);
await utimes(imgPath, fixedTime, fixedTime);
const summary = await buildSite(projectDir, { quiet: true });
console.log("second build cache", JSON.stringify(summary));
console.log("second build", JSON.stringify(await readDims()), "source actual", await sharp(imgPath).metadata().then(m => [m.width, m.height]));
console.log("tmp", tmp);
