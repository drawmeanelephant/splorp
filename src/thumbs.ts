import { createHash, randomUUID } from "node:crypto";
import { lstat, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import type { ThumbnailConfig } from "./config.ts";

export interface GeneratedThumb {
  width: number;
  height: number;
  fromCache: boolean;
}

export async function generateThumbnail(
  srcPath: string,
  outPath: string,
  cacheDir: string,
  opts: ThumbnailConfig,
): Promise<GeneratedThumb | null> {
  const source = await readFile(srcPath);
  const key = createHash("sha256")
    .update(`webp-v2:${opts.maxWidth}x${opts.height}@${opts.quality}:`)
    .update(source)
    .digest("hex");
  const cached = path.join(cacheDir, key + ".webp");
  await mkdir(path.dirname(outPath), { recursive: true });
  await mkdir(cacheDir, { recursive: true });

  // Read dimensions from the actual WebP, never from a second, independently writable file.
  let hit;
  try {
    if ((await lstat(cached)).isFile()) {
      const data = await readFile(cached);
      const { format, width, height } = await sharp(data).metadata();
      if (format === "webp" && data.readUInt32LE(4) + 8 === data.length &&
          width > 0 && height > 0 && width <= opts.maxWidth && height <= opts.height) {
        hit = { data, width, height };
      }
    }
  } catch {
    // Missing or damaged cache entries are regenerated.
  }
  if (hit) {
    await writeFile(outPath, hit.data, { flag: "wx" });
    return { width: hit.width, height: hit.height, fromCache: true };
  }

  const thumb = await sharp(source, { animated: false })
    .rotate()
    .resize({ width: opts.maxWidth, height: opts.height, fit: "inside", withoutEnlargement: true })
    .webp({ quality: opts.quality })
    .toBuffer({ resolveWithObject: true })
    .catch((err) => {
      console.warn(`Skipping thumbnail for ${srcPath}: ${err}`);
      return null;
    });
  if (!thumb) return null;
  await writeFile(outPath, thumb.data, { flag: "wx" });
  const temp = cached + "." + randomUUID();
  try {
    await writeFile(temp, thumb.data, { flag: "wx" });
    await rename(temp, cached);
  } finally {
    await rm(temp, { force: true });
  }
  return { width: thumb.info.width, height: thumb.info.height, fromCache: false };
}
