import { readFile } from "node:fs/promises";
import path from "node:path";

export interface ThemeConfig {
  bg: string;
  surface: string;
  surfaceHover: string;
  border: string;
  text: string;
  muted: string;
  accent: string;
  accentHover: string;
}

export interface ThumbnailConfig {
  enabled: boolean;
  height: number;
  maxWidth: number;
  quality: number;
}

export interface CommentsConfig {
  enabled: boolean;
  turnstileSiteKey: string;
}

export interface BlorpConfig {
  branding: boolean;
  siteName: string;
  defaultRootTitle: string;
  contentDir: string;
  outDir: string;
  copyright: string;
  theme: ThemeConfig;
  thumbnails: ThumbnailConfig;
  comments: CommentsConfig;
}

export const DEFAULT_CONFIG: BlorpConfig = {
  branding: true,
  siteName: "MySite",
  defaultRootTitle: "Welcome",
  contentDir: "content",
  outDir: "dist",
  copyright: "copyright (C) 2026 me",
  theme: {
    bg: "#08000f",
    surface: "#1c0829",
    surfaceHover: "#2b0d3d",
    border: "#3f1459",
    text: "#efefef",
    muted: "#b49ac6",
    accent: "#00df20",
    accentHover: "#3dff58",
  },
  thumbnails: {
    enabled: true,
    height: 180,
    maxWidth: 320,
    quality: 78,
  },
  comments: {
    enabled: true,
    turnstileSiteKey: "",
  },
};

const SAFE_CSS_COLOR = /^(#[0-9a-fA-F]{3,8}|(?:rgb|hsl)a?\([0-9.,%\s/]+\)|[a-zA-Z]{3,20})$/;

function sanitizeColor(value: unknown, fallback: string): string {
  return typeof value === "string" && SAFE_CSS_COLOR.test(value.trim()) ? value.trim() : fallback;
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.round(value)));
}

export async function loadConfig(rootDir: string, configFile = "splorp.config.json"): Promise<BlorpConfig> {
  const fullPath = path.resolve(rootDir, configFile);
  let raw: Record<string, unknown> = {};

  try {
    const content = await readFile(fullPath, "utf8");
    const parsed: unknown = JSON.parse(content);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      raw = parsed as Record<string, unknown>;
    }
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") {
      throw err;
    }
  }

  const rawTheme = (raw.theme && typeof raw.theme === "object" ? raw.theme : {}) as Record<string, unknown>;
  const rawThumbs = (raw.thumbnails && typeof raw.thumbnails === "object" ? raw.thumbnails : {}) as Record<
    string,
    unknown
  >;
  const rawComments = (raw.comments && typeof raw.comments === "object" ? raw.comments : {}) as Record<
    string,
    unknown
  >;

  return {
    branding: typeof raw.branding === "boolean" ? raw.branding : DEFAULT_CONFIG.branding,
    siteName: typeof raw.siteName === "string" && raw.siteName.trim() ? raw.siteName.trim() : DEFAULT_CONFIG.siteName,
    defaultRootTitle:
      typeof raw.defaultRootTitle === "string" && raw.defaultRootTitle.trim()
        ? raw.defaultRootTitle.trim()
        : DEFAULT_CONFIG.defaultRootTitle,
    contentDir:
      typeof raw.contentDir === "string" && raw.contentDir.trim() ? raw.contentDir.trim() : DEFAULT_CONFIG.contentDir,
    outDir: typeof raw.outDir === "string" && raw.outDir.trim() ? raw.outDir.trim() : DEFAULT_CONFIG.outDir,
    copyright: typeof raw.copyright === "string" ? raw.copyright : DEFAULT_CONFIG.copyright,
    theme: {
      bg: sanitizeColor(rawTheme.bg, DEFAULT_CONFIG.theme.bg),
      surface: sanitizeColor(rawTheme.surface, DEFAULT_CONFIG.theme.surface),
      surfaceHover: sanitizeColor(rawTheme.surfaceHover, DEFAULT_CONFIG.theme.surfaceHover),
      border: sanitizeColor(rawTheme.border, DEFAULT_CONFIG.theme.border),
      text: sanitizeColor(rawTheme.text, DEFAULT_CONFIG.theme.text),
      muted: sanitizeColor(rawTheme.muted, DEFAULT_CONFIG.theme.muted),
      accent: sanitizeColor(rawTheme.accent, DEFAULT_CONFIG.theme.accent),
      accentHover: sanitizeColor(rawTheme.accentHover, DEFAULT_CONFIG.theme.accentHover),
    },
    thumbnails: {
      enabled: typeof rawThumbs.enabled === "boolean" ? rawThumbs.enabled : DEFAULT_CONFIG.thumbnails.enabled,
      height: clampInt(rawThumbs.height, 40, 1200, DEFAULT_CONFIG.thumbnails.height),
      maxWidth: clampInt(rawThumbs.maxWidth, 40, 2000, DEFAULT_CONFIG.thumbnails.maxWidth),
      quality: clampInt(rawThumbs.quality, 10, 100, DEFAULT_CONFIG.thumbnails.quality),
    },
    comments: {
      enabled: typeof rawComments.enabled === "boolean" ? rawComments.enabled : DEFAULT_CONFIG.comments.enabled,
      turnstileSiteKey: typeof rawComments.turnstileSiteKey === "string" ? rawComments.turnstileSiteKey.trim() : "",
    },
  };
}
