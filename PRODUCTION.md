# Verify a Splorp deployment on Cloudflare

Use an authorized deployment with disposable test content. The migration changes remote D1, and successful posts publish comments. Record the hostname, deployment version, UTC time, and observed result for each check. Redact account IDs, IPs, cookies, tokens, and secrets.

## 1. Check whether Wrangler creates D1

Before the first deploy, confirm that `wrangler.jsonc` has no `database_id`. Record whether `splorp-comments` already exists in the target account. After the deploy, compare the deploy log with the D1 dashboard and the Worker's bindings.

Look for a new `splorp-comments` database and `COMMENTS_DB` bound to that database. Save the Wrangler version and creation and binding evidence. An existing database or a binding alone does not prove creation. If you cannot confirm the binding and account, stop before any writes.

## 2. Apply pending D1 migrations

From the deployed revision, inspect the pending migrations.

```sh
bunx wrangler d1 migrations list splorp-comments --remote
```

Compare the list with [migrations](migrations/) in the deployed revision. A new database should list every migration, starting with `0001_comments.sql`. Stop if the list differs from what you expect. Review the SQL before you apply the pending migrations and check again.

```sh
bunx wrangler d1 migrations apply splorp-comments --remote
bunx wrangler d1 migrations list splorp-comments --remote
```

Save the initial list, the successful migration output or error, and the final list. Expect no pending migrations afterward. If none were pending initially, record that instead of claiming a fresh apply.

## 3. Post, list, and reject comments

Set `BASE` to the deployed HTTPS origin without a trailing slash. Pick a comment-enabled page with no comments. Replace `demo/neon-grid.png` with the page's `data-comments-target` value, not the page URL. Confirm the key appears in `/_assets/targets.json`. Only POST checks membership.

```sh
curl -siG "$BASE/api/comments" --data-urlencode 'target=demo/neon-grid.png'
```

Expect `200` with `{"enabled":true,"comments":[]}`. Use a test network that hasn't posted anywhere in the gallery in the past hour. Watch the browser's Network panel as you submit these bodies through the form on the same page. Stay on that network with no intervening posts. If Turnstile is active, complete a fresh challenge for each attempt.

| Body, in order | Expected POST status |
| --- | --- |
| `check A` | `201` with a `comment` |
| `check A` | `409` duplicate |
| `check B`, then `check C` | `201` each |
| `check D` | `429` |

Repeat the GET. Save the status sequence and the three returned IDs and bodies in order. The per-target limit applies when all three most recent comments on that target came from the same IPv4 `/24` or IPv6 `/48`. Waiting does not reset this limit.

## 4. Seek in Safari

Play a real Safari-compatible MP4 in the gallery. Copy the video's `/_raw/` URL into `VIDEO`. With the cache disabled in Web Inspector, seek beyond the buffered portion, then back. Expect playback to resume at both positions.

```sh
curl -sS -D - -o /dev/null -w 'bytes=%{size_download}\n' -H 'Range: bytes=0-1' "$VIDEO"
```

Expect `206`, `Accept-Ranges: bytes`, `Content-Range: bytes 0-1/N` with the file's full byte count `N`, and two downloaded bytes. Save the Safari and OS versions, seek results, browser range requests, and curl output.

## 5. Inspect the asset binding's `Content-Length`

In an authorized diagnostic build, inspect `assetRes` immediately after `assets.fetch(request)` in `serveRawAsset` in [src/worker.ts](src/worker.ts). Run `curl -sS -o /dev/null "$VIDEO"`, then repeat the range GET. For each request, record the binding status and `assetRes.headers.get("content-length")` before the Worker changes the response. Remove temporary diagnostics afterward.

For a binding `200`, compare a positive length with the full file size. On a range GET with a `200` body and no usable length, the Worker checks `/_assets/sizes.json`. A binding `206` already contains a partial response. Neither a client `Content-Length` nor a successful seek tells you which path ran. Without a binding observation, leave this check open.

## 6. Verify Turnstile enforcement

Use a different empty target on a host with a real widget. Confirm the deployed page uses `comments.turnstileSiteKey` and the Worker has the matching `TURNSTILE_SECRET_KEY`. Substitute that target for `.index` if needed.

```sh
curl -si "$BASE/api/comments" -H 'Content-Type: application/json' \
  --data '{"target":".index","body":"verification without token"}'
```

Expect `403` with `Verification failed. Please retry.` for the missing `turnstileToken`. Complete the widget and submit a different body through the form. Expect `201` and the new comment after reload. Save both statuses, the error text, and the new ID, not the request payload.

## 7. Check nested missing pages

```sh
curl -si "$BASE/demo/missing/deep/page"
curl -si "$BASE/demo/missing/deep/"
```

Use paths that do not exist. Save both statuses and the matching HTML excerpt. Expect `404` with the generated `Not Found` heading and a return link to `/`. Stay outside the Worker-first routes `/api/*` and `/_raw/*` to test `404-page` handling.
