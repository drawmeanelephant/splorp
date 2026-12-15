## What changed

<!-- Keep it focused. Link any related issue. -->

## Why

<!-- The problem this solves, not a restatement of the diff. -->

## Verification

- [ ] `bun install --frozen-lockfile`
- [ ] `bun audit --audit-level=high`
- [ ] `bun run typecheck`
- [ ] `bun test`
- [ ] `bun run build`
- [ ] If deploy or schema changed: `bunx wrangler deploy --dry-run` and the
      relevant checks in [PRODUCTION.md](PRODUCTION.md)

## Risk

<!-- Note new public exposure, migrations, Worker routes, or security-sensitive
changes. Write "none" only if that is actually true. -->

- [ ] No secrets, account IDs, IPs, personal media, or generated `dist/` output
      are included.
- [ ] Agent-assisted changes were reviewed by the author before requesting
      review.