import path from "node:path";

export const IDENTITY_ASSET_DIR = path.join("assets", "identity");
export const IDENTITY_URL_BASE = "/_assets/identity";

export function identityUrl(relativePath: string): string {
  const normalized = relativePath.replace(/^\/+/, "");
  if (normalized.split("/").includes("..")) {
    throw new Error(`identity asset path escapes its root: ${relativePath}`);
  }
  return `${IDENTITY_URL_BASE}/${normalized}`;
}

export type IconName =
  | "folder"
  | "image"
  | "audio"
  | "video"
  | "text"
  | "code"
  | "archive"
  | "download"
  | "link"
  | "comments"
  | "parent"
  | "unknown";

type IconShape = { tag: "path" | "circle" | "rect"; attrs: Record<string, string> };

const ICON_SHAPES: Record<IconName, IconShape[]> = {
  folder: [
    { tag: "path", attrs: { d: "M3 9V7a1 1 0 0 1 1-1h8l4 4h12a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1Z" } },
    { tag: "path", attrs: { d: "M3 13h26" } },
  ],
  image: [
    { tag: "rect", attrs: { x: "4", y: "5", width: "24", height: "22", rx: "2" } },
    { tag: "circle", attrs: { cx: "11", cy: "12", r: "2.5" } },
    { tag: "path", attrs: { d: "m4 23 8-7 5 4 4-6 7 8" } },
  ],
  audio: [
    { tag: "path", attrs: { d: "M3 16h3m3-5v10m4-16v22m6-18v14m4-10v6m3-3h3" } },
  ],
  video: [
    { tag: "rect", attrs: { x: "3", y: "6", width: "26", height: "20", rx: "2" } },
    { tag: "path", attrs: { d: "m13 11 9 5-9 5Z", fill: "currentColor", stroke: "none" } },
  ],
  text: [
    { tag: "path", attrs: { d: "M8 3h11l5 5v21H8Z M19 3v6h5M12 14h8m-8 5h8m-8 5h5" } },
  ],
  code: [
    { tag: "path", attrs: { d: "m11 9-8 7 8 7m10-14 8 7-8 7m-3-17-4 20" } },
  ],
  archive: [
    { tag: "path", attrs: { d: "M4 11h24v16H4Z M3 5h26v6H3Z M12 16h8" } },
  ],
  download: [
    { tag: "path", attrs: { d: "M16 3v17m-7-7 7 7 7-7M5 22v5h22v-5" } },
  ],
  link: [
    {
      tag: "path",
      attrs: {
        d: "M13 20l6-8m-8 8-2 2a5 5 0 0 1-7-7l5-5a5 5 0 0 1 7 0m7 2 2-2a5 5 0 0 1 7 7l-5 5a5 5 0 0 1-7 0",
        transform: "translate(1 0) scale(.94 1)",
      },
    },
  ],
  comments: [
    { tag: "path", attrs: { d: "M4 5h24v18H13l-7 5v-5H4Z M9 11h14m-14 6h10" } },
  ],
  parent: [
    { tag: "path", attrs: { d: "M6 25V14h20M6 14l8-8M6 14l8 8" } },
  ],
  unknown: [
    { tag: "rect", attrs: { x: "5", y: "5", width: "22", height: "22", rx: "2" } },
    { tag: "path", attrs: { d: "M12 12a4 4 0 1 1 6 4l-2 2v2m0 3h.01" } },
  ],
};

function renderIconShape(shape: IconShape): string {
  const attrs = Object.entries({ ...shape.attrs })
    .map(([name, value]) => ` ${name}="${value}"`)
    .join("");
  return `<${shape.tag}${attrs}/>`;
}

export function renderIcon(name: IconName, className = "splorp-icon"): string {
  return `<svg class="${className}" viewBox="0 0 32 32" aria-hidden="true" focusable="false"><g stroke="currentColor" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICON_SHAPES[name]
    .map(renderIconShape)
    .join("")}</g></svg>`;
}

export function renderBrandMark(className = "site-brand-mark"): string {
  return `<svg class="${className}" viewBox="0 0 104 96" role="img" aria-label="Splorp" focusable="false"><title>Splorp</title><path d="M12 28 Q12 23 17 23 H35 L44 32 H85 Q90 32 90 37 V78 Q90 84 84 84 H18 Q12 84 12 78Z" fill="currentColor" fill-opacity="0.18" stroke="currentColor" stroke-width="3.4" stroke-linejoin="round"/><path d="M24 59 C15 51 20 39 31 40 C34 26 47 24 54 37 C65 23 82 29 80 43 C96 46 96 61 82 67 C80 80 62 80 54 70 C43 85 27 78 30 67 C24 66 21 63 24 59Z" fill="currentColor"/><circle cx="83" cy="14" r="5" fill="currentColor"/><circle cx="94" cy="22" r="2.6" fill="currentColor"/></svg>`;
}

export function renderSignal(directory = ""): string {
  // Shift the phase per directory; taper both ends to the same fine thread.
  let seed = 0;
  for (const char of directory) seed = (Math.imul(seed, 31) + char.codePointAt(0)!) >>> 0;
  const rings = Array.from({ length: 37 }, (_, i) => {
    const t = Math.PI * i / 36;
    const phase = 3 * t + (120 + seed % 360) * Math.PI / 180;
    const pulse = Math.sin(t) ** 0.65;
    const x = 40 + i * 10;
    const y = 100 + Math.round(22 * pulse * Math.cos(phase));
    const radius = 5 + Math.round(pulse * (50 + 32 * Math.sin(phase)));
    const tilt = Math.round(32 * Math.cos(phase));
    return `<ellipse cx="${x}" cy="${y}" rx="${Math.round(radius * 0.42)}" ry="${radius}" transform="rotate(${tilt} ${x} ${y})"/>`;
  });
  return `<svg class="signal" aria-hidden="true" focusable="false" viewBox="0 0 440 200">
    <linearGradient id="spectrum" gradientUnits="userSpaceOnUse" x2="440"><stop stop-color="var(--muted)"/><stop offset=".52" stop-color="currentColor"/><stop offset="1" stop-color="var(--accent-hover)"/></linearGradient>
    <path d="M0 100H440" stroke="currentColor" stroke-dasharray="2 6" opacity=".55"/>
    <g fill="none" stroke="url(#spectrum)" stroke-width="2">${rings.join("")}</g>
    <circle cx="432" cy="100" r="6" fill="currentColor"/>
  </svg>`;
}

export function fileKindIcon(kind: string): IconName {
  switch (kind) {
    case "image":
    case "audio":
    case "video":
    case "text":
    case "code":
    case "archive":
      return kind;
    default:
      return "unknown";
  }
}