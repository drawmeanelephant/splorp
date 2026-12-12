# Splorp

Splorp builds a static media gallery from a directory of files. It preserves the browsing conventions of Justin Frankel's BlorpScript 1.7.12 (2001). The gallery works without a database or client-side JavaScript. The included Cloudflare Worker handles media seeking and optional anonymous comments on D1.

The original PHP sources, configuration, setup guide and change log remain here for reference. Splorp uses natural numeric ordering, responsive images and escaped text. Old PHP query links, manual thumbnail trees and flat-file comments are not imported.

## How it works

Everything is a file convention — there is no admin UI, no database schema for content, no CMS:

| You drop this in `content/` | You get |
| --- | --- |
| subdirectories | directory grid (with optional thumbnails) |
| `.jpg .jpeg .png .gif .webp .avif` | image grid + viewer (keyboard nav, click to zoom) |
| `.mp3 .wav .ogg .flac .m4a .mp2` | inline audio players |
| `.mp4 .webm .mov .avi .mpg .mpeg` | inline video players |
| `.txt .md` | escaped text viewer pages |
| code files (`.ts .js .py .c .cpp .java` …) | escaped code viewer pages |
| `.zip .tar.gz .7z` … | download links |

Dotfile conventions (same spirit as the 2001 original, extended slightly):

| File | Effect |
| --- | --- |
| `.index.txt` | directory title (line 1) + intro text (rest) |
| `.dir.jpg` / `.dir.png` / `.dir.webp` / `.dir.gif` | thumbnail for the directory card in its parent |
| `.<imagename>.txt` | image title (line 1) + caption shown in viewer |
| `.nodircomments` | empty file; disables comments for that directory listing |

**Treat `content/` as a public export.** Supported files are copied verbatim, including PHP, SQL, configuration files, archives and photo metadata. Review them before publishing. Raw code downloads have an extra `.txt` suffix and use the original filename when saved from the viewer. The scanner skips symlinks and hidden names except for the conventions above. Players depend on the browser's codec support.

The sample sketchbook uses ordinary WebP images and caption files. Replace them and the two directory notes with your own material. The layout has no special cases for the samples.

## Browsing

Use the section links to jump through a mixed directory. In the image viewer, Left and Right move between images and Escape returns to the directory. Click the picture or focus it and press Enter or Space to toggle zoom.

The site follows the device color scheme. The button in the header remembers a different choice in this browser. In `splorp.config.json`, `theme` sets the dark colors and `lightTheme` sets the light colors. Both use the same keys.

## Local development

Use Node.js 22.18 or newer with native TypeScript support. Install with Bun for the committed dependency versions. The package scripts run with Node.

```sh
bun install --frozen-lockfile
npm test
npm run typecheck
npm run preview
```

Preview builds the gallery and serves it on [loopback](http://127.0.0.1:8787). It supports single byte ranges on raw files, buffers files in memory and disables comments. For Cloudflare routing, headers and live local comments, run the following instead.

```sh
npx wrangler d1 migrations apply splorp-comments --local
npm run dev
```

The test suite includes temporary galleries and a disposable local D1 database. It does not use your development database. Regenerate bindings with `npm run cf-typegen` after editing Wrangler configuration.

## Building and upgrading

Edit [splorp.config.json](splorp.config.json) to choose the content directory, site name, colors, thumbnail dimensions and comment settings. Run `npm run build` to publish the local output.

- The input directory must exist. Build output is fixed to `dist/` to match Wrangler. Remove custom `outDir` overrides. Keep originals outside `dist/` and `.splorp-cache/`.
- **First build after upgrading** — if an older nonempty `dist/` has no Splorp marker, inspect it and move it aside. Future builds replace the entire marked directory. A failed render leaves the last good build in place. The thumbnail cache is disposable.
- Reserved top-level directory names are `_raw`, `_view`, `_thumbs`, `_assets`, `_headers`, `_redirects`, `404.html` and `api`. Avoid directories named `index.html` at any depth. Leave room for generated suffixes and avoid conflicting names such as `page.js` and `page.js.txt`.
- Serve the output at the domain root. On a static host without the Worker, disable comments and configure the host to serve text as plain text, revalidate changed files and support media ranges.

## Deploying to Cloudflare

Use `npx wrangler login` followed by `npm run deploy`. For Git integration, use `bun install --frozen-lockfile && npm run build` as the build command and `npx wrangler deploy` as the deploy command.

The Wrangler configuration requests a D1 binding. After the first deploy and on upgrades with new migrations, apply the schema separately. The first migration creates the comments table. The second adds the index for the posting limit.

```sh
npx wrangler d1 migrations apply splorp-comments --remote
```

### Comments and moderation

Set `comments.enabled` to `false` and rebuild to turn off reads, writes and browser API calls. To omit D1 altogether, also remove the binding. For public posting, configure both the [Turnstile](https://www.cloudflare.com/products/turnstile/) site key in `comments.turnstileSiteKey` and the secret with `npx wrangler secret put TURNSTILE_SECRET_KEY`. The secret enables server-side verification.

Each thread allows three posts per minute per IPv4 /24 or IPv6 /48. Identical posts from that network in the same minute-long window are rejected. Shared networks share a budget. This is a basic limit, not comprehensive spam prevention.

The public API returns the last 200 messages without network labels. D1 retains the text, timestamp, path and a hash of the path and network prefix until you delete the row. Hashes are pseudonymous. Older rows may still contain masked prefixes. Removing a path hides its thread. Reusing the path restores it. In the D1 console, review recent posts and delete individual messages by verified ID.

```sql
SELECT id, target, created_at, body FROM comments ORDER BY id DESC LIMIT 50;
-- Replace 123 with the reviewed ID before running this statement.
DELETE FROM comments WHERE id = 123;
```

### Free tier

The build checks for a maximum of 25 MiB per file and 20,000 output files before replacing the gallery. A typical photo uses three files. Shrink large media or host it separately. External symlinks are skipped.

Static pages and thumbnails are free. Raw requests, including additional seeks, and comment API calls count toward the 100,000 daily Worker requests. D1 also has daily row limits. See [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/), [asset limits](https://developers.cloudflare.com/workers/platform/limits/) and [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/).

## License

GPL — the original BlorpScript was distributed under the GNU General Public License by Justin Frankel (copyright 2000–2001), and this rewrite inherits that license.
