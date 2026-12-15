import { copyFile, mkdir, readdir, readFile, realpath, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadConfig } from "./config.ts";
import { IDENTITY_ASSET_DIR, IDENTITY_URL_BASE } from "./identity.ts";
import { encodePathSegments, scanTree, type DirectoryNode, type FileEntry } from "./files.ts";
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
import { writeDirectoryArt } from "./dirart.ts";
import { generateThumbnail } from "./thumbs.ts";

export interface BuildSummary {
  directories: number;
  images: number;
  thumbnailsGenerated: number;
  thumbnailsCached: number;
  directoryArtGenerated: number;
  directoryArtCached: number;
  filesCopied: number;
  durationMs: number;
}

function dirArtHref(relPath: string): string {
  return `/_thumbs/${encodePathSegments(relPath)}/_dir.svg`;
}

const HEADERS_FILE = `/*
  X-Content-Type-Options: nosniff
  Referrer-Policy: same-origin
  X-Frame-Options: DENY

/_assets/*
  Cache-Control: public, max-age=86400

/_thumbs/*
  Cache-Control: public, max-age=604800

/_raw/*
  Cache-Control: public, max-age=604800
`;

const MAX_ASSET_BYTES = 25 * 1024 * 1024;
const MAX_ASSET_FILES = 20_000;

async function copyEntry(file: FileEntry, outDir: string, sizes: Record<string, number>): Promise<void> {
  sizes[file.relPath] = file.size;
  if (file.size > MAX_ASSET_BYTES) {
    throw new Error(
      `"${file.relPath}" is ${Math.round(file.size / 1024 / 1024)} MiB — Cloudflare static assets are limited to 25 MiB per file on the free tier. Host oversized media externally (e.g. R2) or shrink it.`,
    );
  }
  const dest = path.join(outDir, "_raw", ...file.relPath.split("/"));
  await mkdir(path.dirname(dest), { recursive: true });
  await copyFile(file.absPath, dest);
}

async function copyIdentityAssets(rootDir: string, outDir: string): Promise<void> {
  const identityRoot = path.resolve(rootDir, IDENTITY_ASSET_DIR);
  const destRoot = path.join(outDir, "_assets", path.basename(IDENTITY_URL_BASE));
  const realRoot = await realpath(identityRoot).catch(() => null);
  if (!realRoot) return;

  const copyDir = async (sourceDir: string, destDir: string): Promise<void> => {
    await mkdir(destDir, { recursive: true });
    for (const entry of await readdir(sourceDir, { withFileTypes: true })) {
      const source = path.join(sourceDir, entry.name);
      const resolved = await realpath(source).catch(() => null);
      if (!resolved || (resolved !== realRoot && !resolved.startsWith(realRoot + path.sep))) continue;
      const dest = path.join(destDir, entry.name);
      if (entry.isDirectory() && !entry.isSymbolicLink()) {
        await copyDir(source, dest);
      } else if ((await stat(source)).isFile()) {
        await copyFile(source, dest);
      }
    }
  };

  await copyDir(realRoot, destRoot);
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
  const contentRoot = path.resolve(rootDir, config.contentDir);
  const outDir = path.resolve(rootDir, config.outDir);
  const cacheDir = path.resolve(rootDir, ".splorp-cache");

  // Refuse output paths that would destroy the source tree or the project
  // itself — rm(outDir) below is recursive and unforgiving.
  const sep = path.sep;
  const isSameOrAncestor = (a: string, b: string) => a === b || b.startsWith(a + sep);
  const destroysContent = isSameOrAncestor(outDir, contentRoot) || isSameOrAncestor(contentRoot, outDir);
  const destroysProject = isSameOrAncestor(outDir, rootDir);
  if (destroysContent || destroysProject) {
    throw new Error(
      `Refusing to build: outDir "${config.outDir}" overlaps the content directory or project root, and the build wipes it before writing. Choose a dedicated output directory like "dist".`,
    );
  }

  await mkdir(contentRoot, { recursive: true });
  await rm(outDir, { recursive: true, force: true });
  await mkdir(path.join(outDir, "_assets"), { recursive: true });

  await writeFile(path.join(outDir, "_assets", "style.css"), renderStylesheet(config.theme, config.branding), "utf8");
  await writeFile(path.join(outDir, "_assets", "app.js"), renderClientScript(), "utf8");
  await writeFile(path.join(outDir, "404.html"), renderNotFoundPage(config), "utf8");
  await writeFile(path.join(outDir, "_headers"), HEADERS_FILE, "utf8");
  if (config.branding) await copyIdentityAssets(rootDir, outDir);

  const tree = await scanTree(contentRoot);

  // Content directories whose output paths would collide with generated
  // files must fail fast with a clear error instead of crashing mid-build
  // with EISDIR/EEXIST. Comparisons are case-insensitive because the build
  // may run on case-insensitive filesystems (macOS APFS, Windows).
  const RESERVED_TOP_LEVEL = new Set(["_raw", "_view", "_thumbs", "_assets", "_headers", "_redirects", "404.html", "index.html"]);
  const RESERVED_GENERATED_NAMES = new Set(["index.html", "_dir.svg", "_dir.webp"]);
  const checkDirNames = (d: typeof tree): string | null => {
    for (const sub of d.subdirs) {
      const lower = sub.name.toLowerCase();
      // Generated directory pages and thumbnails are files named index.html,
      // _dir.svg, and _dir.webp, so directories with those names collide at
      // any depth.
      if (RESERVED_GENERATED_NAMES.has(lower)) return sub.relPath;
      if (!sub.relPath.includes("/") && RESERVED_TOP_LEVEL.has(lower)) return sub.relPath;
      const hit = checkDirNames(sub);
      if (hit) return hit;
    }
    return null;
  };
  // Derived outputs append suffixes (".html" viewer pages, ".webp" thumbnails),
  // so source names must leave 5 bytes of headroom under the 255-byte limit.
  const checkNameLengths = (d: typeof tree): string | null => {
    for (const f of [...d.images, ...d.audio, ...d.video, ...d.texts, ...d.code, ...d.downloads]) {
      if (Buffer.byteLength(f.name) > 250) return f.relPath;
    }
    for (const sub of d.subdirs) {
      const hit = checkNameLengths(sub);
      if (hit) return hit;
    }
    return null;
  };
  const tooLong = checkNameLengths(tree);
  if (tooLong) {
    throw new Error(
      `Content item "${tooLong}" has a filename over 250 bytes. Viewer pages and thumbnails append suffixes that would exceed the 255-byte filesystem limit; shorten the name.`,
    );
  }

  const collision = checkDirNames(tree);
  if (collision) {
    const reserved = [...RESERVED_TOP_LEVEL, ...RESERVED_GENERATED_NAMES].join(", ");
    throw new Error(
      `Content directory "${collision}" collides with a reserved output name (${reserved}) — comparison is case-insensitive. Rename it.`,
    );
  }

  const summary: BuildSummary = {
    directories: 0,
    images: 0,
    thumbnailsGenerated: 0,
    thumbnailsCached: 0,
    directoryArtGenerated: 0,
    directoryArtCached: 0,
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
      if (sub.dirThumbAbsPath && config.thumbnails.enabled) {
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
      if (!dirThumbs.has(sub.relPath)) {
        const artOut = path.join(outDir, "_thumbs", ...sub.relPath.split("/"), "_dir.svg");
        const generated = await writeDirectoryArt(sub.relPath, artOut, cacheDir, config.theme);
        if (generated.fromCache) summary.directoryArtCached++;
        else summary.directoryArtGenerated++;
        dirThumbs.set(sub.relPath, {
          url: dirArtHref(sub.relPath),
          width: generated.width,
          height: generated.height,
        });
      }
      await processDirectory(sub);
    }

    for (let i = 0; i < dir.images.length; i++) {
      const img = dir.images[i];
      summary.images++;
      commentTargets.push(img.relPath);
      await copyEntry(img, outDir, assetSizes);
      summary.filesCopied++;

      // The ".webp" suffix can push an already-max-length filename past the
      // 255-byte component limit; those images publish without a thumbnail.
      const thumbNameBytes = Buffer.byteLength(`${img.name}.webp`);
      if (config.thumbnails.enabled && thumbNameBytes <= 255) {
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

    for (const file of [...dir.audio, ...dir.video, ...dir.downloads]) {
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

  const usableTargets = commentTargets.filter((t) => !t.includes("\r"));
  usableTargets.sort();
  await writeFile(path.join(outDir, "_assets", "targets.json"), JSON.stringify(usableTargets), "utf8");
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

  summary.durationMs = Date.now() - started;

  if (!options.quiet) {
    console.log(
      `Built ${summary.directories} dir(s), ${summary.images} image(s) (${summary.thumbnailsGenerated} new thumbs, ${summary.thumbnailsCached} cached, ${summary.directoryArtGenerated} new dir art, ${summary.directoryArtCached} art cached), ${summary.filesCopied} file(s) -> ${config.outDir}/ in ${summary.durationMs}ms`,
    );
  }

  return summary;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await buildSite(process.cwd());
}
