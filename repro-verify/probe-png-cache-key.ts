import { createHash } from "node:crypto";
const keyFor = (p: string, size: number, mtimeMs: number) => createHash("sha256").update(`${p}|${size}|${mtimeMs}|320x180@78`).digest("hex").slice(0, 32);
const p = "/tmp/site/content/photo.png";
for (const [size, mtime] of [[89, 1577934245000], [89, 1577934245000.0], [89, 1577934245000.5]] as const) {
  console.log("size", size, "mtime", mtime, "key", keyFor(p, size, mtime));
}
