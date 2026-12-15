import { access, lstat, readdir, readFile, realpath, stat } from "node:fs/promises";
import path from "node:path";

export type FileKind = "image" | "audio" | "video" | "text" | "code" | "archive" | "pdf" | "font";

export interface DotText {
  title: string;
  body: string;
}

export interface FileEntry {
  name: string;
  relPath: string;
  absPath: string;
  kind: FileKind;
  size: number;
  mtimeMs: number;
  meta: DotText | null;
}

export interface DirectoryNode {
  name: string;
  relPath: string;
  absPath: string;
  indexText: DotText | null;
  dirThumbAbsPath: string | null;
  dirThumbName: string | null;
  noDirComments: boolean;
  subdirs: DirectoryNode[];
  images: FileEntry[];
  audio: FileEntry[];
  video: FileEntry[];
  texts: FileEntry[];
  code: FileEntry[];
  downloads: FileEntry[];
}

const IMAGE_EXTS = new Set([".jpg", ".jpeg", ".png", ".gif", ".webp", ".avif"]);
const AUDIO_EXTS = new Set([".mp3", ".wav", ".ogg", ".flac", ".m4a", ".mp2"]);
const VIDEO_EXTS = new Set([".mp4", ".webm", ".mov", ".avi", ".mpg", ".mpeg"]);
const TEXT_EXTS = new Set([".txt", ".md"]);
const CODE_EXTS = new Set([
  ".java",
  ".asm",
  ".inc",
  ".c",
  ".cpp",
  ".h",
  ".hpp",
  ".php",
  ".phps",
  ".php-source",
  ".ts",
  ".tsx",
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
  ".py",
  ".rs",
  ".go",
  ".sh",
  ".css",
  ".html",
  ".json",
  ".yaml",
  ".yml",
  ".toml",
  ".sql",
]);
const ARCHIVE_EXTS = new Set([".zip", ".rar", ".7z", ".arj", ".arc", ".lzh", ".lha", ".tar", ".tgz", ".gz", ".bz2"]);
const COMPOUND_ARCHIVE_SUFFIXES = [".tar.gz", ".tar.bz", ".tar.bz2", ".tar.xz"];
const DIR_THUMB_CANDIDATES = [".dir.jpg", ".dir.jpeg", ".dir.png", ".dir.webp", ".dir.gif"];

const naturalCompare = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" }).compare;

export function classifyFile(filename: string, release = false): FileKind | null {
  const lower = filename.toLowerCase();
  if (COMPOUND_ARCHIVE_SUFFIXES.some((suffix) => lower.endsWith(suffix))) {
    return "archive";
  }
  const ext = path.extname(lower);
  if (release && ext === ".pdf") return "pdf";
  if (release && [".otf", ".ttf", ".woff2"].includes(ext)) return "font";
  if (IMAGE_EXTS.has(ext)) return "image";
  if (AUDIO_EXTS.has(ext)) return "audio";
  if (VIDEO_EXTS.has(ext)) return "video";
  if (TEXT_EXTS.has(ext)) return "text";
  if (CODE_EXTS.has(ext)) return "code";
  if (ARCHIVE_EXTS.has(ext)) return "archive";
  return null;
}

export function stripExtension(filename: string): string {
  const idx = filename.lastIndexOf(".");
  return idx > 0 ? filename.slice(0, idx) : filename;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function encodePathSegments(relPath: string): string {
  if (!relPath) return "";
  return relPath
    .split("/")
    .filter(Boolean)
    .map((segment) => encodeURIComponent(segment))
    .join("/");
}

export async function readDotText(filePath: string, realRoot?: string): Promise<DotText | null> {
  try {
    if (realRoot) {
      const resolved = await realpath(filePath).catch(() => null);
      if (!resolved || (resolved !== realRoot && !resolved.startsWith(realRoot + path.sep))) {
        return null;
      }
    }
    const raw = await readFile(filePath, "utf8");
    const normalized = raw.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
    const newlineIdx = normalized.indexOf("\n");
    if (newlineIdx === -1) {
      return { title: normalized.trim(), body: "" };
    }
    return {
      title: normalized.slice(0, newlineIdx).trim(),
      body: normalized.slice(newlineIdx + 1).replace(/\n+$/, ""),
    };
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw err;
  }
}

async function fileExists(filePath: string): Promise<boolean> {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
}

async function isInsideRoot(targetPath: string, realRoot: string): Promise<boolean> {
  try {
    const resolved = await realpath(targetPath);
    return resolved === realRoot || resolved.startsWith(realRoot + path.sep);
  } catch {
    return false;
  }
}

interface DeferredSymlink {
  entryAbs: string;
  entryRel: string;
  entryReal: string;
  parentNode: DirectoryNode;
}

export async function scanTree(contentRoot: string): Promise<DirectoryNode> {
  const realRoot = await realpath(contentRoot);
  const visited = new Set([realRoot]);
  const deferred: DeferredSymlink[] = [];
  const root = await scanDirectory(realRoot, "", realRoot, visited, deferred);

  // Symlinked directories are scanned only after every real directory has
  // claimed its realpath, so adding an alias can never steal a real
  // directory's place in the gallery. Among pure aliases, scan order wins.
  for (let i = 0; i < deferred.length; i++) {
    const item = deferred[i];
    if (visited.has(item.entryReal)) continue;
    visited.add(item.entryReal);
    item.parentNode.subdirs.push(
      await scanDirectory(item.entryAbs, item.entryRel, realRoot, visited, deferred),
    );
  }

  const sortSubdirs = (node: DirectoryNode): void => {
    node.subdirs.sort((a, b) => naturalCompare(a.name, b.name));
    for (const sub of node.subdirs) sortSubdirs(sub);
  };
  sortSubdirs(root);
  return root;
}

async function scanDirectory(
  absDir: string,
  relPath: string,
  realRoot: string,
  visited: Set<string>,
  deferred: DeferredSymlink[],
): Promise<DirectoryNode> {
  const indexText = await readDotText(path.join(absDir, ".index.txt"), realRoot);

  let noDirComments = false;
  {
    const nodirPath = path.join(absDir, ".nodircomments");
    const resolved = await realpath(nodirPath).catch(() => null);
    if (resolved && (resolved === realRoot || resolved.startsWith(realRoot + path.sep))) {
      noDirComments = true;
    }
  }

  let dirThumbAbsPath: string | null = null;
  let dirThumbName: string | null = null;
  for (const candidate of DIR_THUMB_CANDIDATES) {
    const candidatePath = path.join(absDir, candidate);
    if ((await fileExists(candidatePath)) && (await isInsideRoot(candidatePath, realRoot))) {
      dirThumbAbsPath = candidatePath;
      dirThumbName = candidate;
      break;
    }
  }

  const node: DirectoryNode = {
    name: relPath ? path.posix.basename(relPath) : "",
    relPath,
    absPath: absDir,
    indexText,
    dirThumbAbsPath,
    dirThumbName,
    noDirComments,
    subdirs: [],
    images: [],
    audio: [],
    video: [],
    texts: [],
    code: [],
    downloads: [],
  };

  const entries = await readdir(absDir, { withFileTypes: true });
  // Only a local, regular marker opts previously ignored formats into publication.
  const release = entries.some((entry) => entry.name === ".release" && entry.isFile());
  entries.sort((a, b) => naturalCompare(a.name, b.name));

  for (const entry of entries) {
    if (entry.name.startsWith(".")) continue;
    const entryAbs = path.join(absDir, entry.name);
    const entryReal = await realpath(entryAbs).catch(() => null);
    if (!entryReal || (entryReal !== realRoot && !entryReal.startsWith(realRoot + path.sep))) continue;

    const entryStat = await stat(entryAbs);
    const entryRel = relPath ? `${relPath}/${entry.name}` : entry.name;

    if (entryStat.isDirectory()) {
      if ((await lstat(entryAbs)).isSymbolicLink()) {
        deferred.push({ entryAbs, entryRel, entryReal, parentNode: node });
        continue;
      }
      if (visited.has(entryReal)) continue;
      visited.add(entryReal);
      node.subdirs.push(await scanDirectory(entryAbs, entryRel, realRoot, visited, deferred));
      continue;
    }

    if (!entryStat.isFile()) continue;
    const kind = classifyFile(entry.name, release);
    if (!kind) continue;

    const metaName = `.${entry.name}.txt`;
    const meta =
      kind === "image" && Buffer.byteLength(metaName) <= 255
        ? await readDotText(path.join(absDir, metaName), realRoot)
        : null;
    const fileEntry: FileEntry = {
      name: entry.name,
      relPath: entryRel,
      absPath: entryAbs,
      kind,
      size: entryStat.size,
      mtimeMs: entryStat.mtimeMs,
      meta,
    };

    switch (kind) {
      case "image":
        node.images.push(fileEntry);
        break;
      case "audio":
        node.audio.push(fileEntry);
        break;
      case "video":
        node.video.push(fileEntry);
        break;
      case "text":
        node.texts.push(fileEntry);
        break;
      case "code":
        node.code.push(fileEntry);
        break;
      case "archive":
      case "font":
      case "pdf":
        node.downloads.push(fileEntry);
        break;
    }
  }

  return node;
}
