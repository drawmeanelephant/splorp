import type { BlorpConfig, ThemeConfig } from "./config.ts";
import { encodePathSegments, formatBytes, stripExtension, type DirectoryNode, type FileEntry } from "./files.ts";
import { fileKindIcon, identityUrl, renderBrandMark, renderIcon, renderSignal } from "./identity.ts";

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
  const parts = relPath ? relPath.split("/").filter(Boolean) : [];
  const items: string[] = [];

  if (parts.length === 0) {
    items.push(
      linkCurrent ? `<a href="/">${escapeHtml(siteName)}</a>` : `<span aria-current="page">${escapeHtml(siteName)}</span>`,
    );
  } else {
    items.push(`<a href="/">${escapeHtml(siteName)}</a>`);
    let acc = "";
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      acc = acc ? `${acc}/${part}` : part;
      const isLast = i === parts.length - 1;
      if (isLast && !linkCurrent) {
        items.push(`<span aria-current="page">${escapeHtml(part)}</span>`);
      } else {
        items.push(`<a href="${dirHref(acc)}">${escapeHtml(part)}</a>`);
      }
    }
  }

  return `<nav class="breadcrumbs" aria-label="Breadcrumb">${items.join('<span class="sep">/</span>')}<span class="sep">/</span></nav>`;
}

function renderCommentsSection(config: BlorpConfig, targetKey: string): string {
  if (!config.comments.enabled) return "";
  // HTML input preprocessing normalizes CR/CRLF to LF in attribute values,
  // so a target containing CR could never round-trip back to the server.
  if (targetKey.includes("\r")) return "";
  const turnstileAttr = config.comments.turnstileSiteKey
    ? ` data-turnstile-sitekey="${escapeHtml(config.comments.turnstileSiteKey)}"`
    : "";
  return `
<section class="panel comments" data-comments-target="${escapeHtml(targetKey)}"${turnstileAttr} hidden>
  <h2>Comments</h2>
  <ul class="comment-list"></ul>
  <form class="comment-form">
    <input type="text" name="body" maxlength="400" placeholder="Add a comment..." autocomplete="off" required>
    <div class="turnstile-slot"></div>
    <button type="submit">Add</button>
  </form>
  <p class="comment-status" role="status" aria-live="polite"></p>
</section>`;
}

function renderLayout(opts: {
  config: BlorpConfig;
  pageTitle: string;
  bodyHtml: string;
  includeTurnstile?: boolean;
}): string {
  const { branding } = opts.config;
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
  ${branding ? `<link rel="icon" href="${identityUrl("marks/favicon.svg")}" type="image/svg+xml">` : ""}
  <link rel="stylesheet" href="/_assets/style.css">
  ${turnstileScript}
</head>
<body>
  <header class="site-header">
    <a class="site-brand" href="/">${branding ? renderBrandMark() : ""}<span>${escapeHtml(opts.config.siteName)}</span></a>
    ${branding ? `<span class="site-tagline">Files in. Internet out.</span>` : ""}
  </header>
  <main class="container">
    ${opts.bodyHtml}
  </main>
  <footer class="site-footer">
    <span>${escapeHtml(opts.config.copyright)}</span>
    ${branding ? `<a class="splorp-stamp" href="https://splorp.filed.fyi/" target="_blank" rel="noopener">
      <img src="${identityUrl("marks/splorpstamp.svg")}" width="320" height="82" alt="This media has been Splorped." loading="lazy">
    </a>` : ""}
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
  const pageTitle = `${config.siteName} - ${dir.relPath || config.defaultRootTitle}`;

  const sections: string[] = [];
  const links: string[] = [];
  function collection(name: "Folders" | "Images" | "Audio" | "Video" | "Files", count: number, html: string) {
    const id = name.toLowerCase();
    links.push(`<a href="#${id}">${name} <span>${count}</span></a>`);
    sections.push(`<section class="collection" id="${id}"><h2>${name}</h2>${html}</section>`);
  }

  if (dir.subdirs.length > 0) {
    const cards = dir.subdirs
      .map((sub) => {
        const thumb = dirThumbs.get(sub.relPath);
        const imgTag = thumb
          ? `<img src="${thumb.url}" width="${thumb.width}" height="${thumb.height}" alt="" loading="lazy">`
          : `<div class="folder-icon">${renderIcon("folder")}</div>`;
        const title = sub.indexText?.title;
        return `<a class="card dir-card" href="${dirHref(sub.relPath)}">${imgTag}<span class="card-label">${escapeHtml(title || sub.name)}${title ? `<small>${escapeHtml(sub.name)}/</small>` : "/"}</span><span aria-hidden="true">&rarr;</span></a>`;
      })
      .join("\n");
    collection("Folders", dir.subdirs.length, `<div class="grid dir-grid">${cards}</div>`);
  }

  if (dir.images.length > 0) {
    const cards = dir.images
      .map((img) => {
        const label = img.meta?.title || stripExtension(img.name);
        const thumb = imageThumbs.get(img.relPath);
        const media = thumb
          ? `<img src="${thumb.url}" width="${thumb.width}" height="${thumb.height}" alt="" loading="lazy">`
          : config.thumbnails.enabled
            ? `<img src="${rawHref(img.relPath)}" alt="" loading="lazy">`
            : "";
        return `<a class="card img-card" href="${viewHref(img.relPath)}">${media}<span class="card-label">${escapeHtml(label)}</span></a>`;
      })
      .join("\n");
    collection("Images", dir.images.length, `<div class="grid img-grid">${cards}</div>`);
  }

  if (dir.audio.length > 0) {
    const rows = dir.audio
      .map(
        (file) => `
<li class="media-item">
  <div class="media-meta">
    <span class="tag">${renderIcon(fileKindIcon("audio"), "tag-icon")}AUDIO</span>
    <a href="${rawHref(file.relPath)}">${escapeHtml(file.name)}</a>
    <span class="size">${formatBytes(file.size)}</span>
  </div>
  <audio controls preload="none" src="${rawHref(file.relPath)}"></audio>
</li>`,
      )
      .join("\n");
    collection("Audio", dir.audio.length, `<ul class="media-list">${rows}</ul>`);
  }

  if (dir.video.length > 0) {
    const rows = dir.video
      .map(
        (file) => `
<li class="media-item">
  <div class="media-meta">
    <span class="tag">${renderIcon(fileKindIcon("video"), "tag-icon")}VIDEO</span>
    <a href="${rawHref(file.relPath)}">${escapeHtml(file.name)}</a>
    <span class="size">${formatBytes(file.size)}</span>
  </div>
  <video controls preload="metadata" playsinline src="${rawHref(file.relPath)}"></video>
</li>`,
      )
      .join("\n");
    collection("Video", dir.video.length, `<ul class="media-list">${rows}</ul>`);
  }

  const fileRows: string[] = [];
  for (const file of dir.texts) {
    fileRows.push(
      `<li><span class="tag">${renderIcon(fileKindIcon("text"), "tag-icon")}TEXT</span> <a href="${viewHref(file.relPath)}">${escapeHtml(stripExtension(file.name))}</a> <span class="size">${formatBytes(file.size)}</span></li>`,
    );
  }
  for (const file of dir.code) {
    fileRows.push(
      `<li><span class="tag">${renderIcon(fileKindIcon("code"), "tag-icon")}CODE</span> <a href="${viewHref(file.relPath)}">${escapeHtml(file.name)}</a> <span class="size">${formatBytes(file.size)}</span></li>`,
    );
  }
  for (const file of dir.downloads) {
    const url = rawHref(file.relPath);
    const name = escapeHtml(file.name);
    const pdf = file.kind === "pdf";
    const label = file.kind === "archive" ? "ARCH" : file.kind.toUpperCase();
    const icon = pdf ? "text" : file.kind === "font" ? "download" : "archive";
    const links = pdf
      ? `<a href="${url}">${name}</a> <a href="${url}" download aria-label="Download ${name}">${renderIcon("download")} Download</a>`
      : `<a href="${url}" download>${name}</a>`;
    fileRows.push(`<li><span class="tag">${renderIcon(icon, "tag-icon")}${label}</span> ${links} <span class="size">${formatBytes(file.size)}</span></li>`);
  }

  if (fileRows.length > 0) {
    collection("Files", fileRows.length, `<ul class="file-list">${fileRows.join("\n")}</ul>`);
  }

  sections.unshift(`
<section class="panel intro">
  ${dir.relPath ? renderBreadcrumbs(config.siteName, dir.relPath, false) : ""}
  <div class="headline"><h1>${escapeHtml(heading)}</h1>${config.branding ? renderSignal(dir.relPath) : ""}</div>
  ${dir.indexText?.body ? `<pre class="dir-note">${escapeHtml(dir.indexText.body)}</pre>` : ""}
  ${links.length > 1 ? `<nav class="jump" aria-label="On this page">${links.join("")}</nav>` : ""}
</section>`);

  if (!links.length) {
    sections.push(`<section class="panel empty-note">This directory is empty.</section>`);
  }

  if (!dir.noDirComments) {
    const commentTarget = dir.relPath ? `${dir.relPath}/.index` : ".index";
    sections.push(renderCommentsSection(config, commentTarget));
  }

  return renderLayout({
    config,
    pageTitle,
    bodyHtml: sections.join("\n"),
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
    ? `<a class="nav-btn" data-nav="prev" href="${viewHref(prev.relPath)}" title="Previous (Left Arrow)">&laquo; Prev</a>`
    : `<span class="nav-btn disabled">&laquo; Prev</span>`;
  const nextLink = next
    ? `<a class="nav-btn" data-nav="next" href="${viewHref(next.relPath)}" title="Next (Right Arrow)">Next &raquo;</a>`
    : `<span class="nav-btn disabled">Next &raquo;</span>`;

  const navBar = `
<nav class="viewer-nav" aria-label="Photos">
  ${prevLink}
  <span class="viewer-pos">${index + 1} / ${total}</span>
  ${nextLink}
</nav>`;

  const bodyHtml = `
<section class="panel viewer" data-back-href="${dirHref(dir.relPath)}">
  ${renderBreadcrumbs(config.siteName, dir.relPath, true)}
  ${navBar}
  <figure class="viewer-stage">
    <div id="photo" class="viewer-viewport" role="region" aria-label="Photo">
      <img class="viewer-img" src="${rawHref(image.relPath)}" alt="${escapeHtml(title)}">
    </div>
    <div class="viewer-meta">
      <button type="button" class="nav-btn zoom" hidden aria-controls="photo">Zoom in</button>
      <a href="${rawHref(image.relPath)}" target="_blank" rel="noopener">Original (${formatBytes(image.size)})</a>
      <a href="${rawHref(image.relPath)}" download>${renderIcon("download")} Download</a>
    </div>
    <figcaption class="image-caption">
      <h1>${escapeHtml(title)}</h1>
      ${image.meta?.body ? escapeHtml(image.meta.body).replace(/\n/g, "<br>") : ""}
    </figcaption>
  </figure>
</section>
${renderCommentsSection(config, image.relPath)}`;

  return renderLayout({
    config,
    pageTitle,
    bodyHtml,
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
<section class="panel text-viewer" data-back-href="${dirHref(dir.relPath)}">
  ${renderBreadcrumbs(config.siteName, dir.relPath, true)}
  <div class="text-header">
    <h1>${escapeHtml(displayName)}</h1>
    <a class="raw-link" href="${rawHref(file.relPath)}" download>Raw (${formatBytes(file.size)})</a>
  </div>
  <pre class="code-block"><code>${escapeHtml(content)}</code></pre>
</section>
${renderCommentsSection(config, file.relPath)}`;

  return renderLayout({
    config,
    pageTitle,
    bodyHtml,
    includeTurnstile: true,
  });
}

export function renderNotFoundPage(config: BlorpConfig): string {
  return renderLayout({
    config,
    pageTitle: `${config.siteName} - Not Found`,
    bodyHtml: `
<section class="panel intro not-found">
  ${config.branding ? `<img class="not-found-ident" src="${identityUrl("motion/ident.svg")}" width="640" height="360" alt="Splorp broadcast ident">` : ""}
  <h1>Not Found</h1>
  <p>That page or file does not exist. <a href="/">Return to ${escapeHtml(config.siteName)}</a>.</p>
</section>`,
  });
}

export function renderStylesheet(theme: ThemeConfig, branding: boolean): string {
  const font = branding ? `@font-face {
  font-family: Splorptype;
  src: url("${identityUrl("fonts/Splorptype-Regular.woff2")}") format("woff2");
  font-display: swap;
}` : "";
  return `${font}
:root {
  --sans: "Avenir Next", Avenir, "Segoe UI", sans-serif;
  --mono: "SFMono-Regular", Menlo, Consolas, monospace;
  --display: ${branding ? "Splorptype, " : ""}var(--sans);
  --bg: ${theme.bg};
  --surface: ${theme.surface};
  --surface-hover: ${theme.surfaceHover};
  --border: ${theme.border};
  --text: ${theme.text};
  --muted: ${theme.muted};
  --accent: ${theme.accent};
  --accent-hover: ${theme.accentHover};
}

*, *::before, *::after { box-sizing: border-box; }

body {
  margin: 0;
  min-height: 100vh;
  display: flex;
  flex-direction: column;
  background: radial-gradient(ellipse 85% 520px at 85% 0, var(--surface), transparent), var(--bg);
  color: var(--text);
  font-family: var(--sans);
  overflow-wrap: anywhere;
  line-height: 1.55;
}

a {
  color: var(--accent);
  text-decoration: none;
}
a:hover {
  color: var(--accent-hover);
  text-decoration: underline;
}

:focus-visible { outline: 3px solid var(--accent); outline-offset: 5px; }
.site-header, .container, .site-footer {
  width: min(1180px, 90%);
  margin-inline: auto;
}
.site-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 1rem;
  padding-block: 1.25rem;
  border-bottom: 1px solid var(--border);
}
.site-brand {
  display: inline-flex;
  align-items: center;
  gap: 0.55rem;
  font: 1.5rem/1.35 var(--display);
}
.site-brand-mark {
  width: 34px;
  height: 34px;
  color: var(--accent);
  flex: none;
}
.site-tagline {
  color: var(--muted);
  font: 0.75rem/1.6 var(--mono);
  text-align: right;
  letter-spacing: 0.12em;
  text-transform: uppercase;
}

.container {
  margin-block: clamp(1.5rem, 4vw, 3.5rem) 4rem;
  display: flex;
  flex-direction: column;
  gap: clamp(2rem, 4vw, 3.5rem);
  flex: 1;
}

.headline {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 3%;
}
.signal { width: 33%; flex: none; color: var(--accent); }
.not-found { text-align: center; }
.intro h1 {
  margin: 0;
  font: ${branding ? "400" : "700"} clamp(2rem, 6.45vw, 5.25rem)/1.16 var(--display);
  text-wrap: balance;
}
.jump {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
  margin-top: 1.5rem;
}
.jump a {
  padding: 0.6rem 1rem;
  border-radius: 2rem;
  border: 1px solid var(--border);
  background: var(--surface);
  color: var(--text);
  font-weight: 600;
}
.jump span {
  margin-left: 0.4rem;
  color: var(--accent);
  font: 0.85rem var(--mono);
}
.jump a:hover, .nav-btn:hover {
  background: var(--surface-hover);
  border-color: var(--accent);
  text-decoration: none;
}
.collection { scroll-margin-top: 1rem; }
.collection h2, .comments h2 {
  display: flex;
  align-items: center;
  gap: 1rem;
  margin: 0 0 1rem;
  font: 600 0.8rem/1.5 var(--mono);
  text-transform: uppercase;
  letter-spacing: 0.14em;
  color: var(--muted);
}
.collection h2::after, .comments h2::after {
  content: "";
  flex: 1;
  height: 1px;
  background: var(--border);
}

.breadcrumbs {
  font: 0.9rem/1.6 var(--mono);
  margin-bottom: 1rem;
  color: var(--muted);
  text-align: left;
  word-break: break-word;
}
.breadcrumbs .sep {
  margin: 0 0.25rem;
  opacity: 0.65;
}

.dir-note {
  margin: 1.5rem 0 0;
  padding-left: clamp(0.75rem, 1.5vw, 1.25rem);
  border-left: 2px solid var(--border);
  white-space: pre-wrap;
  max-width: 96ch;
  font: clamp(0.8125rem, 1.15vw, 0.9375rem)/1.65 var(--mono);
}

.grid {
  display: grid;
  gap: 1.25rem;
}
.dir-grid {
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 26rem), 1fr));
}
.img-grid {
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 17rem), 1fr));
  align-items: end;
}

.card {
  display: flex;
  color: var(--text);
  font-weight: 600;
  gap: 0.7rem;
}
.dir-card {
  align-items: center;
  gap: clamp(0.75rem, 2vw, 1.6rem);
  padding: 0.65rem 1.4rem 0.65rem 0.65rem;
  border: 1px solid var(--border);
  border-radius: 1.25rem;
  background: linear-gradient(120deg, var(--surface-hover), var(--surface) 65%);
  font-size: clamp(1.15rem, 2vw, 1.65rem);
}
.dir-card small {
  display: block;
  color: var(--muted);
  font: 0.85rem/1.7 var(--mono);
}
.dir-card > span:last-child {
  margin-left: auto;
  color: var(--accent);
  font-size: 1.75rem;
}
.dir-card img, .folder-icon {
  width: 36%;
  flex: none;
  aspect-ratio: 16/9;
  height: auto;
  object-fit: cover;
  border-radius: 0.8rem;
}
.img-card { flex-direction: column; }
.card:hover {
  border-color: var(--accent);
  text-decoration: none;
}
.img-card img {
  width: 100%;
  height: auto;
  max-height: 24rem;
  border-radius: 0.7rem;
  object-fit: contain;
}
@media (prefers-reduced-motion: no-preference) {
  .signal g { transform-origin: center; animation: tune-in 850ms ease-out; }
  .card { transition: transform 180ms ease, border-color 180ms ease; }
  .card:hover { transform: translateY(-3px); }
}
@keyframes tune-in {
  from { transform: scaleY(0.55); opacity: 0.3; }
}
@media (max-width: 42rem) {
  .signal { width: 30%; }
  .signal g { stroke-width: 3; }
  .site-tagline { max-width: 8rem; font-size: 0.65rem; text-wrap: balance; }
  .intro h1 { font-size: clamp(1.5rem, 7.5vw, 3.25rem); }
  .dir-card { padding-right: 0.8rem; }
}
.folder-icon {
  display: grid;
  place-items: center;
  min-height: 90px;
  color: var(--accent);
}
.folder-icon .splorp-icon {
  width: 54px;
  height: 54px;
  opacity: 0.8;
}

.media-list, .file-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 0.65rem;
}

.media-item {
  display: flex;
  flex-direction: column;
  gap: 0.4rem;
}
.media-meta, .file-list li {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  flex-wrap: wrap;
}
.file-list li { padding-block: 0.45rem; }
.media-item audio {
  width: 100%;
  max-width: 520px;
}
.media-item video {
  width: 100%;
  max-width: 720px;
  max-height: 480px;
  background: #000;
  border-radius: 4px;
}

.tag {
  display: inline-flex;
  align-items: center;
  gap: 0.3rem;
  font-size: 0.75rem;
  font-weight: 700;
  padding: 0.05rem 0.35rem;
  border: 1px solid var(--border);
  border-radius: 3px;
  color: var(--muted);
}
.splorp-icon {
  width: 1.4em;
  height: 1.4em;
  vertical-align: middle;
  color: var(--accent);
  flex: none;
}
.tag-icon {
  width: 1em;
  height: 1em;
}
.size {
  margin-left: auto;
  font-family: var(--mono);
  color: var(--muted);
  font-size: 0.85rem;
}

.viewer { text-align: center; }
.viewer-nav, .viewer-meta {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.25rem clamp(0.5rem, 2vw, 1.5rem);
  margin-block: 0.75rem;
  flex-wrap: wrap;
}
.viewer-pos {
  flex: 1;
  color: var(--muted);
  font: 0.9rem var(--mono);
}
.nav-btn:not([hidden]) {
  display: inline-block;
  min-width: 5rem;
  min-height: 44px;
  padding: 0.6rem 0.75rem;
  border: 1px solid var(--border);
  border-radius: 2rem;
  background: var(--surface);
}
.nav-btn:not(.disabled):active { transform: translateY(1px); }
.zoom { color: var(--accent); cursor: pointer; font: inherit; width: 6rem; }
.nav-btn.disabled {
  opacity: 0.35;
  pointer-events: none;
}

.image-caption {
  color: var(--muted);
  margin-inline: auto;
  max-width: 62ch;
  text-wrap: pretty;
}
.image-caption h1 {
  margin: 0 0 0.25rem;
  color: var(--text);
  font: 600 1.2rem/1.35 var(--sans);
}

.viewer-stage { margin: 0; }
.viewer-viewport {
  display: flex;
  height: 68vh;
  height: 68svh;
  overflow: auto;
  background: var(--surface);
  border-radius: 6px;
}
.viewer-img {
  flex: none;
  margin: auto;
  max-width: 100%;
  max-height: 100%;
}
.viewer-viewport.can-zoom img { cursor: zoom-in; }
.viewer-viewport.zoomed img {
  max-width: none;
  max-height: none;
  cursor: zoom-out;
}

.viewer-meta { font-size: 0.9rem; }
.viewer-meta a {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  min-height: 44px;
}

.text-header {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: 1rem;
  flex-wrap: wrap;
  margin: 0.75rem 0;
}
.text-header h1 {
  margin: 0;
  font-size: 1.35rem;
}
.code-block {
  margin: 0;
  padding: 1rem;
  background: rgba(0, 0, 0, 0.35);
  border: 1px solid var(--border);
  border-radius: 4px;
  overflow-x: auto;
  white-space: pre;
  tab-size: 2;
  line-height: 1.45;
}

.comment-list {
  list-style: none;
  margin: 0 0 0.85rem;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 0.45rem;
}
.comment-list li {
  padding: 0.4rem 0.6rem;
  background: rgba(0, 0, 0, 0.22);
  border-radius: 4px;
  word-break: break-word;
}
.comment-meta {
  color: var(--muted);
  font-size: 0.8rem;
  margin-left: 0.4rem;
}
.comment-form {
  display: flex;
  gap: 0.5rem;
  flex-wrap: wrap;
  align-items: center;
}
.comment-form input[type="text"] {
  flex: 1;
  min-width: 220px;
  padding: 0.45rem 0.65rem;
  border: 1px solid var(--border);
  border-radius: 4px;
  background: var(--bg);
  color: var(--text);
  font-family: inherit;
  font-size: inherit;
}
.comment-form button {
  padding: 0.45rem 0.9rem;
  border: 1px solid var(--border);
  border-radius: 4px;
  background: var(--surface-hover);
  color: var(--accent);
  font-family: inherit;
  font-weight: 700;
  cursor: pointer;
}
.comment-form button:hover {
  border-color: var(--accent);
}
.comment-status {
  margin: 0.5rem 0 0;
  font-size: 0.85rem;
  color: var(--muted);
}

.empty-note {
  text-align: center;
  color: var(--muted);
}

.site-footer {
  display: flex;
  border-top: 1px solid var(--border);
  justify-content: space-between;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.65rem;
  padding: 1.5rem 0;
  font: 0.8rem/1.6 var(--mono);
  color: var(--muted);
}
.splorp-stamp {
  display: inline-block;
  width: min(100%, 155px);
  border-radius: 5px;
}
.splorp-stamp:hover {
  outline: 2px solid var(--accent);
  outline-offset: 4px;
}
.splorp-stamp img {
  display: block;
  width: 100%;
  height: auto;
}
.not-found-ident {
  display: block;
  width: min(100%, 640px);
  height: auto;
  margin: 0 auto 1rem;
  border: 1px solid var(--border);
  border-radius: 4px;
}
`;
}

export function renderClientScript(): string {
  return `(() => {
  const viewer = document.querySelector("[data-back-href]");
  const viewport = document.querySelector(".viewer-viewport");
  const img = document.querySelector(".viewer-img");
  const zoom = document.querySelector(".zoom");
  if (viewport && img && zoom) {
    function fit() {
      viewport.classList.remove("zoomed");
      viewport.removeAttribute("tabindex");
      zoom.textContent = "Zoom in";
    }

    function updateZoom() {
      const canZoom = img.naturalWidth > viewport.offsetWidth || img.naturalHeight > viewport.offsetHeight;
      if (!canZoom && viewport.classList.contains("zoomed")) fit();
      viewport.classList.toggle("can-zoom", canZoom);
      zoom.hidden = !canZoom;
    }

    function toggleZoom(event) {
      if (zoom.hidden) return;
      if (viewport.classList.contains("zoomed")) {
        fit();
        zoom.focus({ preventScroll: true });
        return;
      }
      // Center the tapped detail, or the middle of the photo for button activation.
      const rect = img.getBoundingClientRect();
      const x = event.currentTarget === img ? (event.clientX - rect.left) / rect.width : 0.5;
      const y = event.currentTarget === img ? (event.clientY - rect.top) / rect.height : 0.5;
      viewport.classList.add("zoomed");
      viewport.scrollLeft = x * img.offsetWidth - viewport.clientWidth / 2;
      viewport.scrollTop = y * img.offsetHeight - viewport.clientHeight / 2;
      viewport.tabIndex = 0;
      viewport.focus({ preventScroll: true });
      zoom.textContent = "Fit";
    }

    img.addEventListener("load", updateZoom);
    window.addEventListener("resize", updateZoom);
    img.addEventListener("click", toggleZoom);
    zoom.addEventListener("click", toggleZoom);
    updateZoom();
  }
  if (viewer) {
    document.addEventListener("keydown", (event) => {
      const tag = event.target && event.target.tagName;
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || event.target.isContentEditable) return;
      if (viewport?.classList.contains("zoomed")) {
        if (event.key === "Escape") zoom.click();
        return;
      }
      if (event.repeat) return;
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

  const section = document.querySelector("[data-comments-target]");
  if (!section) return;

  const target = section.getAttribute("data-comments-target");
  const siteKey = section.getAttribute("data-turnstile-sitekey");
  const list = section.querySelector(".comment-list");
  const form = section.querySelector(".comment-form");
  const input = form.querySelector('input[name="body"]');
  const status = section.querySelector(".comment-status");
  const turnstileSlot = form.querySelector(".turnstile-slot");

  function appendComment(comment) {
    const li = document.createElement("li");
    const text = document.createElement("span");
    text.textContent = comment.body;
    const meta = document.createElement("span");
    meta.className = "comment-meta";
    meta.textContent = "(" + comment.maskedIp + " " + comment.createdAt + ")";
    li.appendChild(text);
    li.appendChild(meta);
    list.appendChild(li);
  }

  let turnstileWidgetId = null;
  function renderTurnstileWhenReady(attempt) {
    if (!siteKey) return;
    if (window.turnstile) {
      if (turnstileWidgetId === null) {
        turnstileWidgetId = window.turnstile.render(turnstileSlot, { sitekey: siteKey });
      }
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
      // Turnstile tokens are single-use: reset the widget after every
      // submission so the next attempt obtains a fresh token.
      if (window.turnstile && turnstileWidgetId !== null) {
        window.turnstile.reset(turnstileWidgetId);
      }
    }
  });
})();
`;
}
