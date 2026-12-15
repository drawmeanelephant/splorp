# Security policy

Splorp is a small static gallery with an optional anonymous comment API. It is
not a hosted service, and you are responsible for what you deploy.

## Reporting a vulnerability

Please report privately rather than opening a public issue. Use
[GitHub private vulnerability reporting](https://github.com/drawmeanelephant/splorp/security/advisories/new).

Include the affected file or endpoint, a minimal reproduction, and the impact.
Do not include secrets, account IDs, IP addresses, or private media. There is
no bug bounty. Reports are reviewed on a best-effort basis.

## Scope

Useful reports include:

- Path traversal or symlink escapes out of `content/`.
- Stored or reflected XSS in generated pages, raw media responses, or comments.
- SQL injection or rate-limit bypasses in the comment API.
- Build output that exposes files that should not be published.

The following are expected behaviour or operational responsibilities, not
vulnerabilities:

- Files under `content/` are public. The build copies supported files verbatim.
- Comments are anonymous and rate-limited, not authenticated or private.
- The repository owner is responsible for Cloudflare credentials, D1 contents,
  deployed media, and Turnstile configuration.

## Handling

Do not run unreviewed agent changes against production. Deploys and remote D1
migrations require explicit approval from the repository owner. See
[PRODUCTION.md](PRODUCTION.md) for verification steps.