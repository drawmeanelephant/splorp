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
  siteName: string;
  defaultRootTitle: string;
  contentDir: string;
  outDir: string;
  copyright: string;
  theme: ThemeConfig;
  lightTheme: ThemeConfig;
  thumbnails: ThumbnailConfig;
  comments: CommentsConfig;
}

export const DEFAULT_CONFIG: BlorpConfig = {
  siteName: "Splorp",
  defaultRootTitle: "Index",
  contentDir: "content",
  outDir: "dist",
  copyright: "© 2026 Splorp",
  theme: {
    bg: "#191a1b",
    surface: "#232426",
    surfaceHover: "#2c2e30",
    border: "#414245",
    text: "#f4efe5",
    muted: "#b6b3ac",
    accent: "#ff8968",
    accentHover: "#ffac93",
  },
  thumbnails: {
    enabled: true,
    height: 360,
    maxWidth: 560,
    quality: 82,
  },
  lightTheme: {
    bg: "#fbfaf6",
    surface: "#f1efe9",
    surfaceHover: "#eae8df",
    border: "#d7d5ce",
    text: "#212221",
    muted: "#686864",
    accent: "#b2351b",
    accentHover: "#86240f",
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

function readTheme(raw: unknown, defaults: ThemeConfig): ThemeConfig {
  const theme = { ...defaults };
  if (raw && typeof raw === "object") {
    for (const key of Object.keys(theme) as (keyof ThemeConfig)[]) {
      theme[key] = sanitizeColor((raw as Record<string, unknown>)[key], defaults[key]);
    }
  }
  return theme;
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

  if (raw.outDir !== undefined && raw.outDir !== "dist") {
    throw new Error('outDir must be "dist" to match Wrangler.');
  }

  const rawThumbs = (raw.thumbnails && typeof raw.thumbnails === "object" ? raw.thumbnails : {}) as Record<
    string,
    unknown
  >;
  const rawComments = (raw.comments && typeof raw.comments === "object" ? raw.comments : {}) as Record<
    string,
    unknown
  >;

  return {
    siteName: typeof raw.siteName === "string" && raw.siteName.trim() ? raw.siteName.trim() : DEFAULT_CONFIG.siteName,
    defaultRootTitle:
      typeof raw.defaultRootTitle === "string" && raw.defaultRootTitle.trim()
        ? raw.defaultRootTitle.trim()
        : DEFAULT_CONFIG.defaultRootTitle,
    contentDir:
      typeof raw.contentDir === "string" && raw.contentDir.trim() ? raw.contentDir.trim() : DEFAULT_CONFIG.contentDir,
    outDir: DEFAULT_CONFIG.outDir,
    copyright: typeof raw.copyright === "string" ? raw.copyright : DEFAULT_CONFIG.copyright,
    theme: readTheme(raw.theme, DEFAULT_CONFIG.theme),
    lightTheme: readTheme(raw.lightTheme, DEFAULT_CONFIG.lightTheme),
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
