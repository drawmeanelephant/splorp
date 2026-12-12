import type { BlorpConfig, ThemeConfig } from "./config.ts";
import { encodePathSegments, formatBytes, rawPath, stripExtension, type DirectoryNode, type FileEntry } from "./files.ts";

export interface ThumbInfo {
  url: string;
  width: number;
  height: number;
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function dirHref(relPath: string): string {
  return relPath ? `/${encodePathSegments(relPath)}/` : "/";
}

export function rawHref(relPath: string): string {
  return `/_raw/${encodePathSegments(relPath)}`;
}

export function viewHref(relPath: string): string {
  return `/_view/${encodePathSegments(relPath)}.html`;
}

export function thumbHref(relPath: string): string {
  return `/_thumbs/${encodePathSegments(relPath)}.webp`;
}

export function dirThumbHref(relPath: string): string {
  return relPath ? `/_thumbs/${encodePathSegments(relPath)}/_dir.webp` : `/_thumbs/_dir.webp`;
}

function renderBreadcrumbs(siteName: string, relPath: string, linkCurrent: boolean): string {
  const parts = relPath.split("/").filter(Boolean);
  const mark = `<svg aria-hidden="true" width="32" height="28" viewBox="0 0 16 14" fill="currentColor">
    <path d="M5 0h6v1h2v2h1v2h1v5h1v3h-2v-2h-2v3h-2v-3H6v3H4v-3H2v2H0v-3h1V5h1V3h1V1h2z"/>
    <path fill="var(--bg)" d="M4 4h2v3H4zm6 0h2v3h-2zM6 8h4v1H6z"/>
  </svg>`;
  const home = `<a class="brand" href="/">${mark}${escapeHtml(siteName)}</a>`;
  const crumbs = parts.map((part, i) => {
    const name = escapeHtml(part);
    const url = dirHref(parts.slice(0, i + 1).join("/"));
    return !linkCurrent && i === parts.length - 1
      ? `<span aria-current="page">${name}</span>`
      : `<a href="${url}">${name}</a>`;
  });
  return `<nav class="breadcrumbs" aria-label="Breadcrumb">${[home, ...crumbs].join('<span aria-hidden="true">/</span>')}</nav>`;
}

function renderCommentsSection(config: BlorpConfig, targetKey: string): string {
  if (!config.comments.enabled) return "";
  const turnstileAttr = config.comments.turnstileSiteKey
    ? ` data-turnstile-sitekey="${escapeHtml(config.comments.turnstileSiteKey)}"`
    : "";
  return `
<section class="comments" id="comments" data-comments-target="${escapeHtml(targetKey)}"${turnstileAttr} hidden>
  <h2>Comments</h2>
  <ul class="comment-list"></ul>
  <form class="comment-form">
    <label for="comment-body">Comment</label>
    <input id="comment-body" type="text" name="body" maxlength="400" placeholder="Leave a comment…" autocomplete="off" required>
    <div class="turnstile-slot"></div>
    <button type="submit">Post</button>
  </form>
  <p class="comment-status" role="status" aria-live="polite"></p>
</section>`;
}

function renderLayout(opts: {
  config: BlorpConfig;
  pageTitle: string;
  bodyHtml: string;
  directory?: string;
  listing?: boolean;
  links?: string;
  includeTurnstile?: boolean;
}): string {
  const turnstileScript =
    opts.includeTurnstile && opts.config.comments.enabled && opts.config.comments.turnstileSiteKey
      ? `<script src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer></script>`
      : "";

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(opts.pageTitle)}</title>
  <meta name="color-scheme" content="light dark">
  <link rel="stylesheet" href="/_assets/style.css">
  ${turnstileScript}
</head>
<body id="top">
  <header class="site-header">
    ${renderBreadcrumbs(opts.config.siteName, opts.directory ?? "", !opts.listing)}
    ${opts.links ?? ""}
    <button id="appearance" aria-label="Dark mode" aria-pressed="false" title="Toggle dark mode" hidden>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true">
        <path class="moon" d="M21 13A9 9 0 1 1 11 3a7 7 0 0 0 10 10Z"/>
        <g class="sun"><circle cx="12" cy="12" r="4"/><path d="M12 1v2m0 18v2M1 12h2m18 0h2M4 4l1.5 1.5m13 13L20 20M4 20l1.5-1.5m13-13L20 4"/></g>
      </svg>
    </button>
  </header>
  <main>
    ${opts.bodyHtml}
  </main>
  <footer class="site-footer">
    <span>${escapeHtml(opts.config.copyright)}</span>
    <a href="#top">Back to top ↑</a>
  </footer>
  <script src="/_assets/app.js" defer></script>
</body>
</html>
`;
}

export function renderDirectoryPage(opts: {
  config: BlorpConfig;
  dir: DirectoryNode;
  imageThumbs: Map<string, ThumbInfo>;
  dirThumbs: Map<string, ThumbInfo>;
}): string {
  const { config, dir, imageThumbs, dirThumbs } = opts;
  const heading = dir.indexText?.title || (dir.name ? dir.name : config.defaultRootTitle);
  const pageTitle = `${config.siteName} - ${heading}`;

  const sections: string[] = [];
  const links: string[] = [];
  function section(name: string, count: number, body: string) {
    const id = name.toLowerCase();
    links.push(`<a href="#${id}">${name}</a>`);
    sections.push(`<section id="${id}"><h2>${name} <span>${count}</span></h2>${body}</section>`);
  }

  function pairLastSections() {
    const pair = sections.splice(-2);
    sections.push(`<div class="pair">${pair.join("")}</div>`);
  }

  if (dir.images.length > 0) {
    const cards = dir.images
      .map((img, i) => {
        const label = img.meta?.title || stripExtension(img.name);
        const thumb = imageThumbs.get(img.relPath);
        const media = thumb
          ? `<img src="${thumb.url}" width="${thumb.width}" height="${thumb.height}" alt="" loading="lazy">`
          : config.thumbnails.enabled
            ? `<img src="${rawHref(img.relPath)}" alt="" loading="lazy">`
            : "";
        return `<a class="img-card" href="${viewHref(img.relPath)}">
          ${media && `<span class="print">${media}</span>`}
          <span class="caption"><span aria-hidden="true">${String(i + 1).padStart(2, "0")}</span>${escapeHtml(label)}</span>
        </a>`;
      })
      .join("\n");
    section("Images", dir.images.length, `<div class="gallery">${cards}</div>`);
  }

  if (dir.subdirs.length) {
    const folders = dir.subdirs.map((sub) => {
      const thumb = dirThumbs.get(sub.relPath);
      const cover = thumb
        ? `<img src="${thumb.url}" width="${thumb.width}" height="${thumb.height}" alt="" loading="lazy">`
        : `<svg width="26" height="22" viewBox="0 0 26 22" aria-hidden="true">
            <path d="M1 2h9l3 3h12v15H1Z" fill="none" stroke="currentColor" stroke-width="1.6"/>
           </svg>`;
      return `<a class="folder" href="${dirHref(sub.relPath)}">${cover}<span>${escapeHtml(sub.name)}/</span><span aria-hidden="true">→</span></a>`;
    });
    section("Folders", folders.length, `<div class="folders">${folders.join("\n")}</div>`);
  }

  for (const [type, files] of [["Audio", dir.audio], ["Video", dir.video]] as const) {
    if (!files.length) continue;
    const audio = type === "Audio";
    const rows = files.map((file) => {
      const href = rawHref(file.relPath);
      return `<li>
        <div class="file"><a href="${href}">${escapeHtml(file.name)}</a><span>${formatBytes(file.size)}</span></div>
        ${audio ? `<audio controls preload="none" aria-label="${escapeHtml(file.name)}" src="${href}"></audio>`
          : `<video controls preload="metadata" playsinline aria-label="${escapeHtml(file.name)}" src="${href}"></video>`}
      </li>`;
    });
    section(type, rows.length, `<ul class="media">${rows.join("\n")}</ul>`);
  }

  if (dir.audio.length && dir.video.length) pairLastSections();

  const files = [...dir.texts, ...dir.code, ...dir.archives];
  if (files.length) {
    const rows = files.map((file) => {
      const download = file.kind === "archive";
      const href = download ? rawHref(file.relPath) : viewHref(file.relPath);
      const name = file.kind === "text" ? stripExtension(file.name) : file.name;
      return `<li class="file"><span class="tag">${file.kind}</span>
        <a href="${href}"${download ? " download" : ""}>${escapeHtml(name)}${download ? " ↓" : ""}</a>
        <span>${formatBytes(file.size)}</span></li>`;
    });
    section("Files", files.length, `<ul>${rows.join("\n")}</ul>`);
  }

  if (dir.subdirs.length && files.length && !dir.audio.length && !dir.video.length) {
    pairLastSections();
  }
  if (!sections.length) sections.push("<p>This directory is empty.</p>");

  if (!dir.noDirComments) {
    const commentTarget = dir.relPath ? `${dir.relPath}/.index` : ".index";
    sections.push(renderCommentsSection(config, commentTarget));
  }

  return renderLayout({
    config,
    pageTitle,
    directory: dir.relPath,
    listing: true,
    links: links.length > 1 ? `<nav class="jump" aria-label="On this page">${links.join("")}</nav>` : "",
    bodyHtml: `<div class="intro">
      <h1>${escapeHtml(heading)}</h1>
      ${dir.indexText?.body ? `<div class="dir-note">${escapeHtml(dir.indexText.body)}</div>` : ""}
    </div>${sections.join("\n")}`,
    includeTurnstile: !dir.noDirComments,
  });
}

export function renderImagePage(opts: {
  config: BlorpConfig;
  dir: DirectoryNode;
  image: FileEntry;
  index: number;
  total: number;
  prev: FileEntry | null;
  next: FileEntry | null;
}): string {
  const { config, dir, image, index, total, prev, next } = opts;
  const title = image.meta?.title || stripExtension(image.name);
  const pageTitle = `${config.siteName} - ${title}`;

  const prevLink = prev
    ? `<a class="nav-btn" data-nav="prev" href="${viewHref(prev.relPath)}" title="Previous (Left Arrow)">← Prev</a>`
    : `<span class="nav-btn disabled">← Prev</span>`;
  const nextLink = next
    ? `<a class="nav-btn" data-nav="next" href="${viewHref(next.relPath)}" title="Next (Right Arrow)">Next →</a>`
    : `<span class="nav-btn disabled">Next →</span>`;

  const navBar = `<nav class="viewer-nav" aria-label="Image navigation">
    ${prevLink}
    <span class="viewer-pos">(${index + 1}/${total})</span>
    ${nextLink}
  </nav>`;

  const bodyHtml = `
<article class="viewer" data-back-href="${dirHref(dir.relPath)}">
  <figure>
    <div class="viewer-stage">
      <button class="zoom" type="button" aria-pressed="false" disabled>
        <img class="viewer-img" src="${rawHref(image.relPath)}" alt="${escapeHtml(title)}">
        <span>Zoom</span>
      </button>
    </div>
    <figcaption>
      <div>
        <h1>${escapeHtml(title)}</h1>
        ${image.meta?.body ? `<p class="image-caption">${escapeHtml(image.meta.body).replace(/\n/g, "<br>")}</p>` : ""}
      </div>
      <a class="raw-link" href="${rawHref(image.relPath)}" target="_blank" rel="noopener">Full resolution ↗ <span>${formatBytes(image.size)}</span></a>
    </figcaption>
  </figure>
  <div class="viewer-meta">
    ${navBar}
    <a href="${dirHref(dir.relPath)}">↑ Back to ${escapeHtml(dir.name || config.siteName)}</a>
  </div>
</article>
${renderCommentsSection(config, image.relPath)}`;

  return renderLayout({
    config,
    pageTitle,
    bodyHtml,
    directory: dir.relPath,
    links: navBar,
    includeTurnstile: true,
  });
}

export function renderTextPage(opts: {
  config: BlorpConfig;
  dir: DirectoryNode;
  file: FileEntry;
  content: string;
}): string {
  const { config, dir, file, content } = opts;
  const displayName = file.kind === "code" ? file.name : stripExtension(file.name);
  const pageTitle = `${config.siteName} - ${displayName}`;

  const bodyHtml = `
<article class="text-viewer" data-back-href="${dirHref(dir.relPath)}">
  <div class="text-header">
    <h1>${escapeHtml(displayName)}</h1>
    <a class="raw-link" href="${rawHref(rawPath(file))}" download="${escapeHtml(file.name)}">Download ↓ <span>${formatBytes(file.size)}</span></a>
  </div>
  ${file.kind === "code" ? `<pre class="code-block" tabindex="0"><code>${escapeHtml(content)}</code></pre>`
    : `<div class="prose">${escapeHtml(content)}</div>`}
</article>
${renderCommentsSection(config, file.relPath)}`;

  return renderLayout({
    config,
    pageTitle,
    bodyHtml,
    directory: dir.relPath,
    includeTurnstile: true,
  });
}

export function renderNotFoundPage(config: BlorpConfig): string {
  return renderLayout({
    config,
    pageTitle: `${config.siteName} - Not Found`,
    bodyHtml: `
<section class="intro">
  <h1>Not Found</h1>
  <p>That page or file does not exist. <a href="/">Return to ${escapeHtml(config.siteName)}</a>.</p>
</section>`,
  });
}

export function renderStylesheet(dark: ThemeConfig, light: ThemeConfig): string {
  const palette = (theme: ThemeConfig) => `
  --bg: ${theme.bg};
  --surface: ${theme.surface};
  --hover: ${theme.surfaceHover};
  --line: ${theme.border};
  --ink: ${theme.text};
  --muted: ${theme.muted};
  --accent: ${theme.accent};
  --strong: ${theme.accentHover};`;
  return `:root {
  color-scheme: light;
  --serif: Georgia, "Times New Roman", serif;
  --mono: ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace;
  --gap: clamp(1rem, 2vw, 1.6rem);
${palette(light)}
}
@media (prefers-color-scheme: dark) {
  :root:not([data-scheme]) { color-scheme: dark;${palette(dark)} }
}
:root[data-scheme="dark"] { color-scheme: dark;${palette(dark)} }

* { box-sizing: border-box; }
body {
  margin: auto;
  padding: 0 clamp(1rem, 5vw, 4rem);
  max-width: 78rem;
  min-height: 100vh;
  min-height: 100svh;
  display: flex;
  flex-direction: column;
  font: 1rem/1.55 system-ui, sans-serif;
  background: var(--bg);
  color: var(--ink);
  overflow-wrap: anywhere;
}
main { flex: 1; }
section { margin-block: 2.5rem; scroll-margin-top: 1rem; }
ul, figure, h1, h2, p, pre { margin: 0; padding: 0; }
ul { list-style: none; }
a { color: inherit; text-decoration: none; text-underline-offset: .22em; }
a:hover { color: var(--accent); text-decoration: underline; }
.intro a { text-decoration: underline; }
button, input { font: inherit; color: inherit; }
button { background: none; padding: 0; border: 0; cursor: pointer; }
:focus-visible { outline: 3px solid var(--accent); outline-offset: 4px; }
img, video { display: block; max-width: 100%; height: auto; }
.site-header, .site-footer, .viewer-meta, .file, .text-header, figcaption {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
}
.site-header {
  min-height: 5rem;
  border-bottom: 1px solid var(--line);
  padding-block: .85rem;
  gap: 1.5rem;
}
.breadcrumbs, .brand, .jump, .viewer-nav, .folder, .caption {
  display: flex;
  align-items: center;
  gap: .75rem;
}
.breadcrumbs { flex-wrap: wrap; margin-right: auto; font: .9rem var(--mono); }
.breadcrumbs span { color: var(--muted); }
.brand { min-width: 0; font: bold 1.85rem/1 var(--serif); letter-spacing: -.055em; }
.brand svg { color: #eb522f; flex: none; }
.brand:hover { text-decoration: none; }
.jump, .viewer-nav { flex-shrink: 0; font-size: .875rem; font-weight: 500; gap: 1.6rem; }
.jump a, .nav-btn, .viewer-meta a { padding-block: .65rem; }
#appearance { width: 44px; height: 44px; flex: none; margin-right: -12px; }
#appearance svg { display: block; margin: auto; }
#appearance:hover { color: var(--accent); }
[aria-pressed="true"] .moon, [aria-pressed="false"] .sun { display: none; }
.site-footer {
  font: .78rem/1.6 var(--mono);
  color: var(--muted);
  padding: 1.4rem 0 2rem;
  border-top: 1px solid var(--line);
  margin-top: 2.5rem;
}
.site-footer a { white-space: nowrap; }
.intro, .text-header { margin-top: clamp(1.6rem, 3vw, 2.8rem); }
h1 { font: 500 clamp(2.25rem, 4vw, 3rem)/1.1 var(--serif); letter-spacing: -.045em; }
.dir-note, .image-caption {
  color: var(--muted);
  margin-top: .55rem;
  max-width: 68ch;
  white-space: pre-wrap;
}
h2 {
  font: 600 .78rem/1.4 var(--mono);
  text-transform: uppercase;
  letter-spacing: .1em;
  display: flex;
  align-items: center;
  gap: .65rem;
  margin-bottom: 1rem;
}
h2 span { color: var(--muted); font-weight: 400; letter-spacing: 0; }
h2::after { content: ""; height: 1px; background: var(--line); flex: 1; }

.gallery, .folders, .media {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 15rem), 1fr));
  gap: 1.8rem var(--gap);
}
.print {
  background: var(--surface);
  display: grid;
  place-items: center;
  aspect-ratio: 4/3;
}
.print img { width: 100%; height: 100%; min-height: 0; object-fit: contain; }
.caption { margin-top: .6rem; font-weight: 500; font-size: .925rem; line-height: 1.4; align-items: baseline; }
.caption span, .file span, .raw-link span, .viewer-pos, .comment-meta {
  font: .775rem/1.5 var(--mono);
  color: var(--muted);
}
.caption span { color: var(--accent); }
.img-card:hover .print { background: var(--hover); }
.folders, .media { grid-template-columns: repeat(auto-fit, minmax(min(20rem, 100%), 1fr)); }
.folder { font-weight: 500; gap: 1rem; min-height: 44px; }
.folder img { width: 5rem; height: 3.6rem; object-fit: contain; background: var(--surface); }
.folder svg, .folder span:last-child { color: var(--accent); }
.file { padding: .7rem 0; }
.file:focus-within { background: var(--hover); }
.file + .file { border-top: 1px solid var(--line); }
.file a { margin-right: auto; font-weight: 500; }
.file span { white-space: nowrap; }
.file .tag { text-transform: uppercase; min-width: 7ch; }
audio, video { width: 100%; }
video { max-height: 55vh; background: #111; }

.viewer, .viewer + .comments { max-width: 60rem; margin-inline: auto; }
.viewer-stage { margin-block: 1.65rem; overflow: auto; }
.zoom { display: block; width: 100%; cursor: zoom-in; }
.zoom:disabled { cursor: default; }
.zoom:focus-visible { outline: 3px solid var(--ink); outline-offset: -4px; box-shadow: inset 0 0 0 6px var(--bg); }
.zoom span, .comment-form label {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
}
.viewer-img { margin: auto; max-height: 70vh; }
.zoom[aria-pressed="true"] { cursor: zoom-out; }
.zoom[aria-pressed="true"] img { max-width: none; max-height: none; }
figcaption, .text-header { align-items: baseline; }
.viewer h1 { font-size: 2rem; }
.raw-link, .viewer-meta { font-size: .875rem; }
.raw-link { color: var(--accent); white-space: nowrap; }
.raw-link span { margin-left: .45rem; }
.viewer-nav { white-space: nowrap; }
.nav-btn.disabled { color: var(--muted); opacity: .6; }
.viewer-meta { margin-top: 1.5rem; border-top: 1px solid var(--line); padding-block: .5rem; }
.text-viewer, .text-viewer + .comments { max-width: 48rem; margin-inline: auto; }
.prose { font: 1.2rem/1.7 var(--serif); white-space: pre-wrap; margin-top: 2rem; }
.code-block { padding: 1rem; background: var(--surface); overflow: auto; margin-top: 1.5rem; tab-size: 2; }
code { font: .9rem/1.6 var(--mono); }

.comment-list li { border-bottom: 1px solid var(--line); padding: .9rem 0; }
.comment-list li:first-child { padding-top: 0; }
.comment-meta { display: block; margin-top: .25rem; }
.comment-form { display: flex; flex-wrap: wrap; gap: .7rem; max-width: 44rem; margin-top: 1.25rem; }
.comment-form input {
  background: var(--surface);
  border: 1px solid var(--line);
  padding: .6rem .85rem;
  flex: 1;
  min-width: 0;
}
.comment-form input::placeholder { color: var(--muted); }
.comment-form button { background: var(--ink); color: var(--bg); padding: .6rem 1.25rem; }
.comment-form button:hover { background: var(--strong); }
.turnstile-slot { order: 1; width: 100%; }
.turnstile-slot:empty, .comment-status:empty { display: none; }
.comment-status { margin-top: .75rem; font-size: .875rem; }

@media (min-width: 50rem) {
  .pair { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--gap); margin-block: 2.5rem; }
  .pair section { margin: 0; }
}
@media (max-width: 54rem) {
  .gallery { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .site-header { flex-wrap: wrap; column-gap: 1rem; row-gap: .25rem; }
  .breadcrumbs { max-width: calc(100% - 3rem); }
  .jump, .site-header .viewer-nav { order: 1; width: 100%; gap: 0 1.25rem; flex-wrap: wrap; }
  .site-header .viewer-nav { justify-content: space-between; }
}
@media (max-width: 40rem) {
  .gallery { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 1.3rem .8rem; }
  .caption { font-size: .875rem; gap: .5rem; margin-top: .45rem; }
  .caption span { font-size: .75rem; }
  .brand { font-size: 1.6rem; }
  .brand svg { width: 28px; }
  .site-header { min-height: 4rem; padding-block: .55rem; }
  .jump { font-size: .84rem; gap: 0 clamp(.6rem, 3vw, 1rem); }
  .jump a { padding-block: .55rem; }
  section { margin-block: 2rem; }
  .text-header, figcaption { flex-direction: column; gap: .65rem; }
  .text-header { margin-top: 1.8rem; }
  .viewer-meta { flex-direction: column; align-items: stretch; gap: 0; }
  .viewer-nav { justify-content: space-between; }
  .viewer-meta > a { align-self: center; }
  .viewer-stage { margin-block: 1.15rem; }
  .viewer-nav .nav-btn { padding-block: .75rem; }
  .file { font-size: .9rem; gap: .65rem; }
  .file span { font-size: .7rem; }
  .site-footer { margin-top: 1rem; }
  .code-block { white-space: pre-wrap; }
  .prose { font-size: 1.125rem; line-height: 1.6; margin-top: 1.4rem; }
}
`;
}

export function renderClientScript(): string {
  return `(() => {
  const appearance = document.getElementById("appearance");
  const system = matchMedia("(prefers-color-scheme: dark)");
  function setScheme(mode) {
    document.documentElement.dataset.scheme = mode;
    appearance.setAttribute("aria-pressed", String(mode === "dark"));
  }
  function syncScheme() {
    let mode;
    try { mode = localStorage.getItem("splorp-theme"); } catch {}
    setScheme(mode === "light" || mode === "dark" ? mode : system.matches ? "dark" : "light");
  }
  syncScheme();
  window.addEventListener("pageshow", syncScheme);
  system.addEventListener?.("change", syncScheme);
  appearance.hidden = false;
  appearance.addEventListener("click", () => {
    const mode = document.documentElement.dataset.scheme === "dark" ? "light" : "dark";
    setScheme(mode);
    try {
      if (system.matches === (mode === "dark")) localStorage.removeItem("splorp-theme");
      else localStorage.setItem("splorp-theme", mode);
    } catch {}
  });

  const viewer = document.querySelector("[data-back-href]");
  if (viewer) {
    document.addEventListener("keydown", (event) => {
      const tag = event.target && event.target.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.key === "ArrowLeft") {
        const prev = document.querySelector('a[data-nav="prev"]');
        if (prev) prev.click();
      } else if (event.key === "ArrowRight") {
        const next = document.querySelector('a[data-nav="next"]');
        if (next) next.click();
      } else if (event.key === "Escape") {
        const back = viewer.getAttribute("data-back-href");
        if (back) window.location.href = back;
      }
    });
  }

  const zoom = document.querySelector(".zoom");
  if (zoom) {
    zoom.disabled = false;
    zoom.addEventListener("click", () => {
      zoom.setAttribute("aria-pressed", String(zoom.getAttribute("aria-pressed") !== "true"));
    });
  }

  const section = document.querySelector("[data-comments-target]");
  if (!section) return;

  const target = section.getAttribute("data-comments-target");
  const siteKey = section.getAttribute("data-turnstile-sitekey");
  const list = section.querySelector(".comment-list");
  const form = section.querySelector(".comment-form");
  const input = form.querySelector('input[name="body"]');
  const status = section.querySelector(".comment-status");
  const turnstileSlot = form.querySelector(".turnstile-slot");

  const dates = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
  let widgetId;

  function appendComment(comment) {
    const li = document.createElement("li");
    const text = document.createElement("span");
    text.textContent = comment.body;
    const meta = document.createElement("time");
    meta.className = "comment-meta";
    meta.dateTime = comment.createdAt;
    const date = new Date(comment.createdAt);
    meta.textContent = Number.isNaN(date.getTime()) ? comment.createdAt : dates.format(date);
    li.appendChild(text);
    li.appendChild(meta);
    list.appendChild(li);
  }

  function renderTurnstileWhenReady(attempt) {
    if (!siteKey) return;
    if (window.turnstile) {
      widgetId = window.turnstile.render(turnstileSlot, { sitekey: siteKey });
    } else if (attempt < 100) {
      setTimeout(() => renderTurnstileWhenReady(attempt + 1), 100);
    }
  }

  fetch("/api/comments?target=" + encodeURIComponent(target))
    .then((res) => (res.ok ? res.json() : null))
    .then((data) => {
      if (!data || !data.enabled) return;
      section.hidden = false;
      for (const item of data.comments || []) appendComment(item);
      renderTurnstileWhenReady(0);
    })
    .catch(() => {});

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const body = input.value.trim();
    if (!body) return;
    status.textContent = "Posting...";
    const turnstileInput = form.querySelector('input[name="cf-turnstile-response"]');
    try {
      const res = await fetch("/api/comments", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          target,
          body,
          turnstileToken: turnstileInput ? turnstileInput.value : "",
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        status.textContent = data.error || "Could not post comment.";
        return;
      }
      appendComment(data.comment);
      input.value = "";
      status.textContent = "Comment added.";
    } catch {
      status.textContent = "Network error.";
    } finally {
      if (widgetId !== undefined) window.turnstile.reset(widgetId);
    }
  });
})();
`;
}
