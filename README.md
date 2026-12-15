# Splorp

A modern, secure rewrite of [Justin Frankel's BlorpScript](https://en.wikipedia.org/wiki/Justin_Frankel) (v1.7.12, 2001) — a zero-database media gallery driven entirely by directory conventions. Drop files and folders into `content/`, push to GitHub, and Cloudflare Workers serves it as a static site with optional live comments on free-tier D1 SQLite.

The original 2001 PHP sources (`index.phtml`, `DOTblorpconfig.php`, `setup.txt`, `change log.txt`) are preserved in this repo for reference. GPL, like the original. Splorp shares only its dotfile conventions — no original code.

## How it works

Everything is a file convention — there is no admin UI, no database schema for content, no CMS:

| You drop this in `content/` | You get |
| --- | --- |
| subdirectories | directory grid (with optional thumbnails) |
| `.jpg .jpeg .png .gif .webp .avif` | image grid and viewer with keyboard navigation and original downloads |
| `.mp3 .wav .ogg .flac .m4a .mp2` | inline audio players |
| `.mp4 .webm .mov .avi .mpg .mpeg` | inline video players |
| `.txt .md` | escaped text viewer pages |
| code files (`.ts .js .py .c .cpp .java` …) | escaped code viewer pages |
| `.zip .tar.gz .7z` … | download links |

In the photo viewer, use Left and Right to change photos. If the original is
larger than the viewing area, select a detail to enlarge it or use **Zoom in**
to start in the center. Scroll or use the arrow keys to pan. Escape fits the
photo first, then returns to the folder.

Dotfile conventions (same spirit as the 2001 original, extended slightly):

| File | Effect |
| --- | --- |
| `.index.txt` | directory title (line 1) + intro text (rest) |
| `.dir.jpg` / `.dir.png` / `.dir.webp` / `.dir.gif` | thumbnail for the directory card in its parent |
| `.<imagename>.txt` | image title (line 1) + caption shown in viewer |
| `.nodircomments` | empty file; disables comments for that directory listing |
| `.release` | empty file; publishes PDF documents and OTF, TTF and WOFF2 font downloads in this directory only |

Add `.release` beside the files you want to distribute. Check the entire
folder first: all non-hidden files with those extensions become public.
Subdirectories need their own marker. PDF titles open the original in the
browser, with a separate download link. Fonts are downloads, not site styles.
Include the license required for each font, for example `OFL.txt`.

Directories without a `.dir.*` image get a deterministic generated tile based
on their repository-relative path. The artwork uses the configured theme and
is cached like thumbnails. See [assets/identity](assets/identity) for the
identity kit and provenance.

Open the [Splorpmark graphic standards manual](docs/identity.html) locally for
clear space, minimum sizes, and downloadable artwork. The manual is separate
from the generated gallery.

Files and directories starting with `.` are never served. Symlinks escaping `content/` are skipped.

**Treat `content/` as a public export.** Supported files are copied verbatim and offered as downloads, including archives, code, SQL, configuration, and any embedded photo metadata. Review files before committing them. Player codec support depends on the browser.

## Local development

Requires [Bun](https://bun.com) 1.4.5 (`.bun-version` is the pinned version).

```sh
bun install         # or: bun install --frozen-lockfile for the committed versions
bun run build       # scans content/ -> dist/ (thumbnails cached in .splorp-cache/)
bun run preview     # build + serve dist/ at http://localhost:8787
```

`bun run preview` uses a small dependency-free server ([src/preview.ts](src/preview.ts)) with Range-request support, so you can verify video seeking locally. It binds to `127.0.0.1` by default; set `HOST=0.0.0.0` only when you intentionally want the preview reachable from your network.

You can also use `bun run dev` (wrangler dev, closer to production semantics including the D1 binding). Before the first dev session, apply the schema to the local database (once per machine):

```sh
bunx wrangler d1 migrations apply splorp-comments --local
```

Without it `/api/comments` returns 500 locally. `bun run preview` intentionally has no database — comments report themselves disabled there.

Tests and typecheck:

```sh
bun test            # bun:test, includes a disposable in-memory SQLite comments database
bun run typecheck   # bun check (TypeScript)
bun run cf-typegen  # regenerate worker-configuration.d.ts after editing wrangler.jsonc
```

## Deploying to Cloudflare (free tier)

Static asset requests are **free and unlimited**; Worker invocations are free up to 100k/day; D1 is free within generous daily limits. No credit card required for any of it.

Before the first deploy, [plan the production checks](PRODUCTION.md) so you can verify whether Wrangler creates the D1 database.

### Option A — GitHub integration (push-to-deploy)

1. Push this repo to GitHub with your own media in `content/` and your settings in `splorp.config.json`.
2. Cloudflare dashboard → **Workers & Pages → Create → Import a repository**.
3. Build command: `bun run build` — Deploy command: `bunx wrangler deploy`.
4. Every push to your production branch rebuilds and redeploys. PR branches get preview URLs.

### Option B — direct CLI deploy

```sh
bunx wrangler login
bun run deploy     # builds, then wrangler deploys to <name>.workers.dev
```

### D1 setup and upgrades (both options)

The first deploy auto-provisions the `splorp-comments` D1 database, but the schema is **not** applied automatically — until it is, `/api/comments` returns 500. Run once after the first deploy (requires `bunx wrangler login` locally, even for Option A):

```sh
bunx wrangler d1 migrations apply splorp-comments --remote
```

For an existing site, rerun the command before deploying this update. Migration `0002_comments_author_created_at.sql` adds an index for the hourly limit without changing existing comments. If you use `bun run dev`, rerun the command with `--local` instead of `--remote` for your local database.

### Comments

Comments are anonymous. The gallery masks IP addresses and escapes comment text in the browser. Each network (IPv4 /24 or IPv6 /48) can post up to 12 comments across the gallery in any rolling hour. Each file or directory also limits the same network to three consecutive comments and rejects duplicates among the last three. Rejected posts don't count toward the hourly limit. To harden posting against bots, add free [Cloudflare Turnstile](https://www.cloudflare.com/products/turnstile/):

1. Create a Turnstile widget in the Cloudflare dashboard; copy the site key into `splorp.config.json` (`comments.turnstileSiteKey`), then rebuild **and deploy** (or push and let the GitHub integration deploy).
2. Only then store the secret key: `bunx wrangler secret put TURNSTILE_SECRET_KEY` — doing it before the widget is live makes every post fail verification.

To disable comments entirely, remove the `d1_databases` block from `wrangler.jsonc` (or set `comments.enabled: false` in `splorp.config.json`) — the comment UI stays hidden automatically.

#### Remove a comment

`--remote` targets the live D1 database, not your local copy. Check your Cloudflare account before you start.

1. Find the comment by its target, timestamp, and text. For older comments, increase `OFFSET` by 20 at a time.

   ```sh
   bunx wrangler d1 execute splorp-comments --remote --json --command 'SELECT id, target, created_at, body FROM comments ORDER BY id DESC LIMIT 20 OFFSET 0;'
   ```

2. Preview the row. Replace `NULL` with the numeric `id` only, never the target or comment text.

   ```sh
   bunx wrangler d1 execute splorp-comments --remote --json --command 'SELECT id, target, created_at, body FROM comments WHERE id = NULL;'
   ```

3. **Stop unless the preview shows exactly the comment you intend to delete.** Replace `NULL` with the same ID to delete that row. As written, the command deletes nothing.

   ```sh
   bunx wrangler d1 execute splorp-comments --remote --command 'DELETE FROM comments WHERE id = NULL;'
   ```

4. Rerun the preview with the same ID. Check that `results` is empty.

## Limits worth knowing (free tier)

- **25 MiB max per file**, 20,000 files per deploy — the build fails early with a clear error if you exceed these.
- `/_raw/*` media is routed through the Worker to support HTTP Range requests (needed for video/audio seeking, especially Safari). Those requests count against the 100k Worker invocations/day free quota, as do the `GET /api/comments` calls each commentable page makes on load. Pages, thumbnails and other assets are served statically for free. 100k invocations/day is generous for a personal gallery, but on a high-traffic site you can disable comments (`comments.enabled: false` in `splorp.config.json`) to drop the per-pageview API calls.
- Deploy `_raw/` and `_assets/sizes.json` from the same build. Without an asset `Content-Length`, the Worker uses the manifest for range headers and `416` responses. It checks for EOF only when a range reaches the declared last byte. Shorter ranges stop early, so size errors in the unread tail can go unnoticed. If the Worker detects a mismatch, it aborts the body. The client may already have received the `206` headers.
- Video files committed to git get slow fast past a few hundred MB — if you outgrow that, host oversized media externally (R2 has 10 GB free) and link to it from a `.index.txt` or text file. Symlinks escaping `content/` are intentionally skipped by the build, so external media can't be symlinked in.

## Configuration

All user-facing settings live in [splorp.config.json](splorp.config.json): site name, theme colors, thumbnail dimensions, copyright line, comments toggle. No TypeScript knowledge needed.

Set `"branding": false` and rebuild to omit the Splorp mark, tagline, stamp,
favicon, broadcast artwork and display font. Your site name, colors, media
icons and generated directory covers still work. The default theme serves
Splorptype locally with its [font license](assets/identity/fonts/OFL.txt).

## Contributing and security

Changes go through pull requests with CI. Agent-authored changes need the same
review as any other change. See [AGENTS.md](AGENTS.md) for repo rules and
[SECURITY.md](SECURITY.md) for private vulnerability reporting.

## License

GPLv2 — see [LICENSE](LICENSE). The original BlorpScript was distributed under the GNU General Public License by Justin Frankel (copyright 2000–2001). Splorp is a clean-room rewrite sharing no code, but it is distributed under the same license in the original's spirit.
