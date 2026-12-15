import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { ThemeConfig } from "./config.ts";

export const DIR_ART_VERSION = 1;
export const DIR_ART_WIDTH = 320;
export const DIR_ART_HEIGHT = 220;

const CELL_COLORS = ["accent", "border", "muted", "surfaceHover"] as const;
const CELL_OPACITIES = [0.45, 0.7, 1] as const;
const CELL_WIDTHS = [9, 18, 29] as const;
const CELL_HEIGHTS = [5, 10, 17] as const;

function rngFromSeed(seed: string): () => number {
  let state = createHash("sha256").update(`splorp-dirart-v${DIR_ART_VERSION}:${seed}`).digest();
  return () => {
    const value = state.readUInt32BE(0);
    state = createHash("sha256").update(state).digest();
    return value / 0x1_0000_0000;
  };
}

function pick<T>(rng: () => number, values: readonly T[]): T {
  return values[Math.floor(rng() * values.length)];
}

function xmlText(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")
    .replace(/[\r\n]+/g, " ");
}

export interface DirectoryArt {
  svg: string;
  width: number;
  height: number;
}

export function renderDirectoryArt(relPath: string, theme: ThemeConfig): DirectoryArt {
  const key = relPath.replace(/\\/g, "/");
  const rng = rngFromSeed(key);
  const colors: Record<(typeof CELL_COLORS)[number], string> = {
    accent: theme.accent,
    border: theme.border,
    muted: theme.muted,
    surfaceHover: theme.surfaceHover,
  };

  const cells: string[] = [];
  for (let row = 0; row < 6; row++) {
    for (let col = 0; col < 8; col++) {
      if (rng() >= 0.68) continue;
      const x = 24 + col * 35;
      const y = 22 + row * 22;
      const width = pick(rng, CELL_WIDTHS);
      const height = pick(rng, CELL_HEIGHTS);
      const fill = colors[pick(rng, CELL_COLORS)];
      const opacity = pick(rng, CELL_OPACITIES);
      cells.push(`<rect x="${x}" y="${y}" width="${width}" height="${height}" fill="${fill}" opacity="${opacity}"/>`);
    }
  }

  const wave = Array.from({ length: 13 }, (_, i) => {
    const x = 24 + i * 22.6;
    const y = 45 + Math.floor(rng() * 101);
    return `${x.toFixed(1)},${y}`;
  }).join(" ");

  const rawLabel = key.replace(/\/+$/, "").split("/").pop() || "root";
  const label = rawLabel.length > 26 ? `${rawLabel.slice(0, 26)}…` : rawLabel;
  const digest = createHash("sha256")
    .update(`splorp-dirart-v${DIR_ART_VERSION}:${key}`)
    .digest("hex")
    .slice(0, 8)
    .toUpperCase();

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${DIR_ART_WIDTH} ${DIR_ART_HEIGHT}" role="img" aria-label="${xmlText(`Directory ${key}`)}">
<title>${xmlText(`Directory ${key}`)}</title>
<rect width="${DIR_ART_WIDTH}" height="${DIR_ART_HEIGHT}" fill="${theme.bg}"/><rect x="10" y="10" width="300" height="200" rx="4" fill="${theme.surface}" stroke="${theme.border}"/>
<g>${cells.join("")}</g><polyline points="${wave}" stroke="${theme.accent}" stroke-width="2.5" fill="none" stroke-linejoin="round"/>
<rect x="11" y="166" width="298" height="43" fill="${theme.bg}"/><path d="M22 178h9l4 4h13v15H22Z" fill="none" stroke="${theme.accent}" stroke-width="1.5"/>
<text x="57" y="185" font-size="12" font-family="monospace" fill="${theme.text}">${xmlText(label)}</text>
<text x="57" y="199" font-size="9" font-family="monospace" fill="${theme.muted}">DIR / ${digest}</text>
</svg>
`;
  return { svg, width: DIR_ART_WIDTH, height: DIR_ART_HEIGHT };
}

export async function writeDirectoryArt(
  relPath: string,
  outPath: string,
  cacheDir: string,
  theme: ThemeConfig,
): Promise<{ width: number; height: number; fromCache: boolean }> {
  const cacheKey = createHash("sha256")
    .update(`${DIR_ART_VERSION}|${relPath}|${JSON.stringify(theme)}`)
    .digest("hex")
    .slice(0, 32);
  const cachedSvg = path.join(cacheDir, `${cacheKey}.svg`);
  const cachedMeta = path.join(cacheDir, `${cacheKey}.json`);

  await mkdir(path.dirname(outPath), { recursive: true });
  await mkdir(cacheDir, { recursive: true });

  try {
    const meta = JSON.parse(await readFile(cachedMeta, "utf8")) as { width: number; height: number };
    const svg = await readFile(cachedSvg, "utf8");
    await writeFile(outPath, svg);
    return { width: meta.width, height: meta.height, fromCache: true };
  } catch {
    // Cache miss.
  }

  const art = renderDirectoryArt(relPath, theme);
  await writeFile(outPath, art.svg, "utf8");
  await writeFile(cachedSvg, art.svg, "utf8");
  await writeFile(cachedMeta, JSON.stringify({ width: art.width, height: art.height }));
  return { width: art.width, height: art.height, fromCache: false };
}