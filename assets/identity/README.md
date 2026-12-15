# Splorp identity assets

These assets come from `splorp-identity-kit.zip` (SPLORPCORE / identity kit
0.1), supplied by the repository owner. The kit describes itself as a concept
kit, not a trademark registration.

The original kit is distributed with this repository under the same GPLv2
license as Splorp, as explicitly approved by the repository owner. Keep the
mark silhouette, droplets, and wordmark proportions intact when editing.

Contents:

- `fonts/`: Splorptype Regular 0.130 from Splorp Type & Signal, commit
  `d62050c`. The font is separate from the original kit and ships under
  [SIL OFL 1.1](fonts/OFL.txt). Update the WOFF2 and license together.
- `marks/`: favicon, primary mark, one-ink variants, wordmark, lockup, and
  optional Splorpstamp attribution.
- `icons/`: 32px line glyphs and the original symbol sprite. The build uses a
  small inline subset so icons inherit the active theme's accent color.
- `motion/ident.svg`: 2.4-second animated ident, reduced-motion aware.
- `tokens.css`: factory palette reference. Splorp's configurable theme remains
  the source of truth for generated pages.

The build copies this directory to `/_assets/identity/` and uses the favicon,
mark, stamp, icons, and ident. It does not copy the kit's example thumbnails
or Python generator; `src/dirart.ts` is the TypeScript equivalent.

Generated directory art uses the active site theme and a deterministic seed
from the repository-relative directory path. User-provided `.dir.jpg`,
`.dir.png`, `.dir.webp`, and `.dir.gif` thumbnails always take precedence.