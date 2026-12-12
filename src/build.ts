import { constants, copyFile, lstat, mkdir, mkdtemp, readdir, readFile, realpath, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadConfig, type BlorpConfig } from "./config.ts";
import { rawPath, scanTree, type DirectoryNode, type FileEntry } from "./files.ts";
import {
  dirThumbHref,
  renderClientScript,
  renderDirectoryPage,
  renderImagePage,
  renderNotFoundPage,
  renderStylesheet,
  renderTextPage,
  thumbHref,
  type ThumbInfo,
} from "./templates.ts";
import { generateThumbnail } from "./thumbs.ts";

export interface BuildSummary {
  directories: number;
  images: number;
  thumbnailsGenerated: number;
  thumbnailsCached: number;
  filesCopied: number;
  durationMs: number;
}

const HEADERS_FILE = `/*
  X-Content-Type-Options: nosniff
  Referrer-Policy: same-origin
  X-Frame-Options: DENY
  Cache-Control: public, no-cache
`;

const OUTPUT_MARKER = ".splorp-output";
const OUTPUT_VERSION = "splorp-1";
const MAX_ASSET_BYTES = 25 * 1024 * 1024;
const MAX_ASSET_FILES = 20_000;

async function copyEntry(file: FileEntry, outDir: string, sizes: Record<string, number>): Promise<void> {
  const rel = rawPath(file);
  sizes[rel] = file.size;
  if (file.size > MAX_ASSET_BYTES) {
    throw new Error(
      `"${file.relPath}" is ${Math.round(file.size / 1024 / 1024)} MiB — Cloudflare static assets are limited to 25 MiB per file on the free tier. Host oversized media externally (e.g. R2) or shrink it.`,
    );
  }
  const dest = path.join(outDir, "_raw", ...rel.split("/"));
  await mkdir(path.dirname(dest), { recursive: true });
  await copyFile(file.absPath, dest, constants.COPYFILE_EXCL);
}

async function countFiles(dir: string): Promise<number> {
  let count = 0;
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) count += await countFiles(path.join(dir, entry.name));
    else if (entry.isFile() && (await stat(path.join(dir, entry.name))).size > MAX_ASSET_BYTES) {
      throw new Error(
        `Generated file "${path.join(dir, entry.name)}" exceeds the 25 MiB Cloudflare asset limit. HTML escaping inflates text/code viewer pages ~2-5x; split or shrink the source file.`,
      );
    }
    else count++;
  }
  return count;
}

export async function buildSite(
  rootDir: string,
  options: { configFile?: string; quiet?: boolean } = {},
): Promise<BuildSummary> {
  const started = Date.now();
  const config = await loadConfig(rootDir, options.configFile);
  const root = await realpath(rootDir);
  const input = path.resolve(root, config.contentDir);
  if (!(await lstat(input)).isDirectory()) throw new Error(`Expected a real content directory at ${input}`);
  const contentRoot = await realpath(input);
  const dist = path.join(root, "dist");
  const cacheDir = path.join(root, ".splorp-cache");
  for (const dir of [dist, cacheDir]) {
    const info = await lstat(dir).catch((err) => {
      if (err.code !== "ENOENT") throw err;
    });
    if (info && !info.isDirectory()) throw new Error(`Expected a real directory at ${dir}`);
    const content = path.join(contentRoot.toLowerCase(), path.sep);
    const output = path.join(dir.toLowerCase(), path.sep);
    if (content.startsWith(output) || output.startsWith(content)) {
      throw new Error(`Refusing to build: content overlaps ${dir}`);
    }
  }

  const tree = await scanTree(contentRoot);
  const stage = await mkdtemp(path.join(root, ".splorp-build-"));
  const next = path.join(stage, "next");
  const previous = path.join(stage, "previous");
  let backup = false;
  try {
    const summary = await renderSite(config, tree, next, cacheDir);
    const entries = await readdir(dist).catch((err) => {
      if (err.code !== "ENOENT") throw err;
    });
    if (entries) {
      const marker = path.join(dist, OUTPUT_MARKER);
      const owned = entries.includes(OUTPUT_MARKER) && (await lstat(marker)).isFile()
        && (await readFile(marker, "utf8")) === OUTPUT_VERSION;
      if (entries.length && !owned) {
        throw new Error("Refusing to replace unmarked dist. Move it aside and rebuild.");
      }
      await rename(dist, previous);
      backup = true;
    }
    try {
      await rename(next, dist);
    } catch (err) {
      if (backup) await rename(previous, dist);
      backup = false;
      throw err;
    }
    backup = false;
    summary.durationMs = Date.now() - started;
    if (!options.quiet) {
      console.log(
        `Built ${summary.directories} dir(s), ${summary.images} image(s) (${summary.thumbnailsGenerated} new thumbs, ${summary.thumbnailsCached} cached), ${summary.filesCopied} file(s) -> dist/ in ${summary.durationMs}ms`,
      );
    }
    return summary;
  } catch (err) {
    if (backup) throw new Error(`Restore previous build from ${previous}`, { cause: err });
    if (["EISDIR", "ENOTDIR", "EEXIST"].includes((err as NodeJS.ErrnoException).code ?? "")) {
      throw new Error(`Generated paths collide: ${err}`, { cause: err });
    }
    throw err;
  } finally {
    if (!backup) await rm(stage, { recursive: true, force: true });
  }
}

async function renderSite(config: BlorpConfig, tree: DirectoryNode, outDir: string, cacheDir: string): Promise<BuildSummary> {
  await mkdir(path.join(outDir, "_assets"), { recursive: true });

  await writeFile(path.join(outDir, "_assets", "style.css"), renderStylesheet(config.theme, config.lightTheme), "utf8");
  await writeFile(path.join(outDir, "_assets", "app.js"), renderClientScript(), "utf8");
  await writeFile(path.join(outDir, "404.html"), renderNotFoundPage(config), "utf8");
  await writeFile(path.join(outDir, "_headers"), HEADERS_FILE, "utf8");
  await writeFile(path.join(outDir, OUTPUT_MARKER), OUTPUT_VERSION);

  const reserved = new Set(["_raw", "_view", "_thumbs", "_assets", "_headers", "_redirects", "404.html", "api"]);
  function validate(dir: DirectoryNode) {
    if (dir.name.toLowerCase() === "index.html" || (!dir.relPath.includes("/") && reserved.has(dir.name.toLowerCase()))) {
      throw new Error(`Directory "${dir.relPath}" collides with a reserved output name.`);
    }
    const siblings = new Map([...dir.subdirs, ...dir.texts].map(item => [item.name.toLowerCase(), item.relPath]));
    for (const file of [...dir.images, ...dir.texts, ...dir.code]) {
      const name = file.name.toLowerCase();
      const conflict = siblings.get(name + ".html")
        ?? (file.kind === "code" ? siblings.get(name + ".txt") : undefined)
        ?? (file.kind === "image" && config.thumbnails.enabled ? siblings.get(name + ".webp") : undefined);
      if (conflict) throw new Error(`Generated output for "${file.relPath}" collides with "${conflict}".`);
      if (Buffer.byteLength(file.name) > 250) throw new Error(`Shorten "${file.relPath}" to 250 bytes for viewer output.`);
    }
    for (const child of dir.subdirs) validate(child);
  }
  validate(tree);

  const summary: BuildSummary = {
    directories: 0,
    images: 0,
    thumbnailsGenerated: 0,
    thumbnailsCached: 0,
    filesCopied: 0,
    durationMs: 0,
  };
  const commentTargets: string[] = [];
  const assetSizes: Record<string, number> = {};

  async function processDirectory(dir: DirectoryNode): Promise<void> {
    summary.directories++;

    if (!dir.noDirComments) {
      commentTargets.push(dir.relPath ? `${dir.relPath}/.index` : ".index");
    }

    const imageThumbs = new Map<string, ThumbInfo>();
    const dirThumbs = new Map<string, ThumbInfo>();

    for (const sub of dir.subdirs) {
      if (sub.dirThumbAbsPath) {
        if (config.thumbnails.enabled) {
          const thumbOut = path.join(outDir, "_thumbs", ...sub.relPath.split("/"), "_dir.webp");
          const generated = await generateThumbnail(sub.dirThumbAbsPath, thumbOut, cacheDir, config.thumbnails);
          if (generated) {
            if (generated.fromCache) summary.thumbnailsCached++;
            else summary.thumbnailsGenerated++;
            dirThumbs.set(sub.relPath, {
              url: dirThumbHref(sub.relPath),
              width: generated.width,
              height: generated.height,
            });
          }
        }
      }
      await processDirectory(sub);
    }

    for (let i = 0; i < dir.images.length; i++) {
      const img = dir.images[i];
      summary.images++;
      commentTargets.push(img.relPath);
      await copyEntry(img, outDir, assetSizes);
      summary.filesCopied++;

      if (config.thumbnails.enabled) {
        const thumbOut = path.join(outDir, "_thumbs", ...img.relPath.split("/")) + ".webp";
        const generated = await generateThumbnail(img.absPath, thumbOut, cacheDir, config.thumbnails);
        if (generated) {
          if (generated.fromCache) summary.thumbnailsCached++;
          else summary.thumbnailsGenerated++;
          imageThumbs.set(img.relPath, {
            url: thumbHref(img.relPath),
            width: generated.width,
            height: generated.height,
          });
        }
      }

      const viewerHtml = renderImagePage({
        config,
        dir,
        image: img,
        index: i,
        total: dir.images.length,
        prev: i > 0 ? dir.images[i - 1] : null,
        next: i < dir.images.length - 1 ? dir.images[i + 1] : null,
      });
      const viewerOut = path.join(outDir, "_view", ...img.relPath.split("/")) + ".html";
      await mkdir(path.dirname(viewerOut), { recursive: true });
      await writeFile(viewerOut, viewerHtml, "utf8");
    }

    for (const file of [...dir.audio, ...dir.video, ...dir.archives]) {
      await copyEntry(file, outDir, assetSizes);
      summary.filesCopied++;
    }

    for (const file of [...dir.texts, ...dir.code]) {
      commentTargets.push(file.relPath);
      await copyEntry(file, outDir, assetSizes);
      summary.filesCopied++;
      const textContent = await readFile(file.absPath, "utf8");
      const textHtml = renderTextPage({ config, dir, file, content: textContent });
      const textOut = path.join(outDir, "_view", ...file.relPath.split("/")) + ".html";
      await mkdir(path.dirname(textOut), { recursive: true });
      await writeFile(textOut, textHtml, "utf8");
    }

    const dirHtml = renderDirectoryPage({ config, dir, imageThumbs, dirThumbs });
    const dirOut = dir.relPath ? path.join(outDir, ...dir.relPath.split("/"), "index.html") : path.join(outDir, "index.html");
    await mkdir(path.dirname(dirOut), { recursive: true });
    await writeFile(dirOut, dirHtml, "utf8");
  }

  await processDirectory(tree);

  commentTargets.sort();
  await writeFile(path.join(outDir, "_assets", "targets.json"), JSON.stringify(commentTargets), "utf8");
  await writeFile(path.join(outDir, "_assets", "sizes.json"), JSON.stringify(assetSizes), "utf8");
  await writeFile(
    path.join(outDir, "_assets", "comments.json"),
    JSON.stringify({ enabled: config.comments.enabled }),
    "utf8",
  );

  const outputFileCount = await countFiles(outDir);
  if (outputFileCount > MAX_ASSET_FILES) {
    throw new Error(
      `Build produced ${outputFileCount} files — Cloudflare static assets are limited to ${MAX_ASSET_FILES} files per Worker version on the free tier.`,
    );
  }

  return summary;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await buildSite(process.cwd());
}
