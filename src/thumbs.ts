import { createHash } from "node:crypto";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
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
  const contentHash = createHash("sha256")
    .update(await readFile(srcPath))
    .digest("hex")
    .slice(0, 24);
  const cacheKey = createHash("sha256")
    .update(`${contentHash}|${opts.maxWidth}x${opts.height}@${opts.quality}`)
    .digest("hex")
    .slice(0, 32);

  const cachedWebp = path.join(cacheDir, `${cacheKey}.webp`);
  const cachedMeta = path.join(cacheDir, `${cacheKey}.json`);

  await mkdir(path.dirname(outPath), { recursive: true });
  await mkdir(cacheDir, { recursive: true });

  try {
    const metaRaw = await readFile(cachedMeta, "utf8");
    const meta = JSON.parse(metaRaw) as { width: number; height: number };
    await copyFile(cachedWebp, outPath);
    return { width: meta.width, height: meta.height, fromCache: true };
  } catch {
    // Cache miss — generate thumbnail below.
  }

  try {
    const { data, info } = await sharp(srcPath, { animated: false })
      .rotate()
      .resize({
        width: opts.maxWidth,
        height: opts.height,
        fit: "inside",
        withoutEnlargement: true,
      })
      .webp({ quality: opts.quality })
      .toBuffer({ resolveWithObject: true });

    await writeFile(outPath, data);
    await writeFile(cachedWebp, data);
    await writeFile(cachedMeta, JSON.stringify({ width: info.width, height: info.height }));

    return { width: info.width, height: info.height, fromCache: false };
  } catch {
    return null;
  }
}
