# AGENTS.md

Rules for humans and coding agents working on Splorp. Keep this file short and
true; delete rules that stop matching the code.

## What this repo is

Splorp is a static gallery generator: `src/build.ts` scans `content/` into
`dist/`, and `src/worker.ts` is a Cloudflare Worker that serves raw media with
HTTP Range support plus optional anonymous comments backed by D1.

- `content/` is user data. Do not commit personal media, secrets, or test
  fixtures there; use a temporary directory in tests instead.
- `dist/`, `.splorp-cache/`, `.wrangler/`, and `node_modules/` are generated
  and git-ignored. Never commit them.
- The PHP files at the repo root (`index.phtml`, `DOTblorpconfig.php`,
  `setup.txt`, `change log.txt`) are a read-only historical reference. Do not
  "modernise" them.

## Verified commands

Run from the repo root with Bun 1.4.5 (`.bun-version` is the pin). This repo is
Bun-native; do not add a Node-only dependency or `node:*` import to the runtime
path just because a package's README assumes Node.

- `bun install` once (CI/clones: `bun install --frozen-lockfile`).
- `bun run build` — rebuild `dist/` from `content/`.
- `bun test` — `bun:test` with a disposable in-memory `bun:sqlite` comments DB.
- `bun run typecheck` — `bun check` (reads `tsconfig.json`).
- `bun run preview` — build and serve on loopback (no D1; comments report disabled).
- `bun run dev` — build and `bunx wrangler dev` with the D1 binding.

Before finishing any change, run all three checks:
`bun test`, `bun run typecheck`, and `bun run build`.

If `npm` on a machine is a Bun shim, `npm test` may fail because the script is
named for Bun's runner. Use `bun` directly; this is a machine issue, not a repo
issue.

## Architecture rules

- Keep the split: `files.ts` scans, `build.ts` writes, `templates.ts` renders,
  `worker.ts` handles requests. Request handlers must stay dependency-free and
  runnable on Workers (no `node:*` imports in `worker.ts`, `range.ts`, or
  `templates.ts`).
- Parse untrusted input at the boundary and keep internal functions typed.
  Comment targets are opaque database keys; membership in
  `dist/_assets/targets.json` is the authorisation check.
- Escape at the render boundary with `escapeHtml`. Never interpolate raw
  content, config, or filenames into HTML or attributes.
- Treat everything under `content/` as public: the build copies supported
  files verbatim. Any path that serves `/_raw/*` must keep the
  active-content protections in `safeAssetHeaders`.
- Preserve symlink containment (`realpath` checks in `files.ts`) and the
  `outDir` overlap guard in `build.ts`. Both have regression tests; do not
  remove a test to make a refactor pass.

## Comments and D1

- Never edit an applied migration. Add a new numbered `migrations/NNNN_*.sql`
  file; `0001_comments.sql` is immutable once shipped.
- The SQL in `worker.ts` is exercised against `bun:sqlite` in
  `src/splorp.test.ts`, including all migrations. Keep it portable SQL.
- Rate-limit identity is the IPv4 `/24` or IPv6 `/48`, hashed. Do not store or
  log raw IPs.

## Git workflow

- Work on a branch; do not commit directly to `main`. This repo's history uses
  squash-merged PRs.
- Keep changes small and focused. Add tests for new behaviour and bug fixes.
- `origin/t3/qualify-splorp-architecture` is an unmerged, divergent rewrite
  with a different feature set. Do not merge it or cherry-pick blindly; decide
  explicitly whether to replace `main` with it or delete the branch.

## Deploy safety

- `wrangler.jsonc` targets the real custom domain `splorp.filed.fyi`. Do not
  run `bun run deploy` or remote D1 migrations without explicit user approval.
- Follow `PRODUCTION.md` for verification, and never paste secrets, account
  IDs, IPs, or tokens into docs or commits.