import { parseRangeHeader, sliceByteStream } from "./range.ts";

export interface CommentRecord {
  id: number;
  body: string;
  createdAt: string;
}

export interface CommentsDbLike {
  prepare(query: string): {
    bind(...values: unknown[]): {
      all<T>(): Promise<{ results: T[] }>;
      first<T>(): Promise<T | null>;
    };
  };
}

export interface AssetsLike {
  fetch(request: Request): Promise<Response>;
}

export type WorkerEnv = Env;

const MAX_BODY_CHARS = 400;
const MAX_TARGET_CHARS = 1024;
const MAX_JSON_BYTES = 4096;
const MAX_POSTS_PER_MINUTE = 3;
const TARGETS_MANIFEST_PATH = "/_assets/targets.json";

export function expandIpv6(ip: string): string[] | null {
  let input = ip.trim().toLowerCase();
  if (!input.includes(":")) return null;

  let embeddedV4: string | null = null;
  const lastGroup = input.split(":").pop() || "";
  if (lastGroup.includes(".")) {
    const octets = lastGroup.split(".");
    if (octets.length !== 4 || octets.some((o) => !/^\d{1,3}$/.test(o) || Number(o) > 255)) return null;
    embeddedV4 =
      ((Number(octets[0]) << 8) | Number(octets[1])).toString(16) +
      ":" +
      ((Number(octets[2]) << 8) | Number(octets[3])).toString(16);
    input = input.slice(0, input.length - lastGroup.length) + embeddedV4;
  }

  const doubleColon = input.indexOf("::");
  let groups: string[];
  if (doubleColon === -1) {
    groups = input.split(":");
    if (groups.length !== 8) return null;
  } else {
    const left = input.slice(0, doubleColon).split(":").filter(Boolean);
    const right = input.slice(doubleColon + 2).split(":").filter(Boolean);
    const missing = 8 - left.length - right.length;
    if (missing < 1) return null;
    groups = [...left, ...Array(missing).fill("0"), ...right];
  }

  if (groups.length !== 8 || groups.some((g) => !/^[0-9a-f]{1,4}$/.test(g))) return null;
  return groups.map((g) => g.replace(/^0+(?=[0-9a-f])/, ""));
}

function ipv4Octets(ip: string): string[] | null {
  const octets = ip.trim().split(".");
  if (octets.length !== 4 || octets.some((o) => !/^\d{1,3}$/.test(o) || Number(o) > 255)) return null;
  return octets;
}

function embeddedV4Mapped(ip: string): string | null {
  const lower = ip.trim().toLowerCase();
  if (!lower.startsWith("::ffff:")) return null;
  const tail = lower.slice("::ffff:".length);
  return ipv4Octets(tail) ? tail : null;
}

export function ipKey(ip: string): string {
  const trimmed = ip.trim();
  const v4mapped = embeddedV4Mapped(trimmed);
  const v4 = ipv4Octets(v4mapped ?? trimmed);
  if (v4) return `${v4[0]}.${v4[1]}.${v4[2]}.0/24`;

  const hextets = expandIpv6(trimmed);
  if (hextets) return `${hextets[0]}:${hextets[1]}:${hextets[2]}::/48`;

  return "unknown";
}

export function normalizeTarget(raw: string | null): string | null {
  // Targets are pure database keys — they never touch the filesystem — so the
  // only requirements are non-empty and bounded length. Exact manifest
  // membership is what distinguishes real targets.
  if (!raw || raw.length > MAX_TARGET_CHARS) return null;
  return raw;
}

export function validateCommentBody(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const cleaned = raw
    .replace(/[\r\n\t]+/g, " ")
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .trim();
  if (!cleaned || cleaned.length > MAX_BODY_CHARS) return null;
  return cleaned;
}

async function hashKey(key: string): Promise<string> {
  const data = new TextEncoder().encode(key);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function verifyTurnstile(secret: string, token: string, ip: string): Promise<boolean> {
  if (!token) return false;
  const form = new URLSearchParams();
  form.set("secret", secret);
  form.set("response", token);
  if (ip) form.set("remoteip", ip);

  const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
    method: "POST",
    body: form,
  });
  if (!res.ok) return false;
  const data = (await res.json()) as { success?: boolean };
  return data.success === true;
}

const targetCache = new WeakMap<AssetsLike, Set<string>>();

async function isValidCommentTarget(target: string, assets: AssetsLike): Promise<boolean> {
  let targets = targetCache.get(assets);
  if (!targets) {
    const res = await assets.fetch(new Request(`https://assets.local${TARGETS_MANIFEST_PATH}`));
    if (!res.ok) throw new Error(`targets manifest unavailable (status ${res.status})`);
    const data: unknown = await res.json();
    if (!Array.isArray(data)) throw new Error("Invalid comment targets");
    targets = new Set(data);
    targetCache.set(assets, targets);
  }
  return targets.has(target);
}

async function readBodyWithLimit(request: Request, limit: number): Promise<string | null> {
  if (!request.body) return "";
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > limit) {
        void reader.cancel().catch(() => {});
        return null;
      }
      chunks.push(value);
    }
  } catch {
    return null;
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(merged);
}

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}

const RECENT = `target = ? AND author_ip_hash = ?
  AND created_at > strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-1 minute')`;

const INSERT_COMMENT_SQL = `INSERT INTO comments (target, author_ip_hash, masked_ip, body)
SELECT ?, ?, '', ?
WHERE NOT EXISTS (SELECT 1 FROM comments WHERE ${RECENT} AND body = ?)
AND (SELECT COUNT(*) FROM comments WHERE ${RECENT}) < ${MAX_POSTS_PER_MINUTE}
RETURNING id, body, created_at AS createdAt`;

const DIAGNOSE_SQL = `SELECT COUNT(*) AS dupes FROM comments WHERE ${RECENT} AND body = ?`;

export async function handleCommentsRequest(
  request: Request,
  env: {
    COMMENTS_DB?: CommentsDbLike;
    TURNSTILE_SECRET_KEY?: string;
    ASSETS?: AssetsLike;
  },
): Promise<Response> {
  const db = env.COMMENTS_DB;
  const url = new URL(request.url);

  if (request.method === "GET") {
    if (!db) {
      return jsonResponse({ enabled: false, comments: [] });
    }
    if (!env.ASSETS || !(await commentsEnabled(env.ASSETS))) {
      return jsonResponse({ enabled: false, comments: [] });
    }
    const target = normalizeTarget(url.searchParams.get("target"));
    if (!target) {
      return jsonResponse({ error: "Invalid target." }, 400);
    }

    if (!(await isValidCommentTarget(target, env.ASSETS))) {
      return jsonResponse({ error: "Unknown comment target." }, 404);
    }

    const { results } = await db
      .prepare(
        "SELECT id, body, created_at AS createdAt FROM comments WHERE target = ? ORDER BY id DESC LIMIT 200",
      )
      .bind(target)
      .all<CommentRecord>();

    results.reverse();
    return jsonResponse({ enabled: true, comments: results });
  }

  if (request.method === "POST") {
    if (!db) {
      return jsonResponse({ error: "Comments are not enabled." }, 503);
    }
    if (!env.ASSETS || !(await commentsEnabled(env.ASSETS))) {
      return jsonResponse({ error: "Comments are disabled for this site." }, 403);
    }

    const contentType = (request.headers.get("content-type") || "").toLowerCase();
    if (contentType.split(";")[0].trim() !== "application/json") {
      return jsonResponse({ error: "Expected application/json." }, 415);
    }

    const contentLength = Number(request.headers.get("content-length") || "0");
    if (contentLength > MAX_JSON_BYTES) {
      return jsonResponse({ error: "Request too large." }, 413);
    }

    const rawText = await readBodyWithLimit(request, MAX_JSON_BYTES);
    if (rawText === null) {
      return jsonResponse({ error: "Request too large." }, 413);
    }

    let payload: Record<string, unknown>;
    try {
      const parsed: unknown = JSON.parse(rawText);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        return jsonResponse({ error: "Invalid JSON body." }, 400);
      }
      payload = parsed as Record<string, unknown>;
    } catch {
      return jsonResponse({ error: "Invalid JSON body." }, 400);
    }

    const target = normalizeTarget(typeof payload.target === "string" ? payload.target : null);
    if (!target) {
      return jsonResponse({ error: "Invalid target." }, 400);
    }

    if (!(await isValidCommentTarget(target, env.ASSETS))) {
      return jsonResponse({ error: "Unknown comment target." }, 400);
    }

    const body = validateCommentBody(payload.body);
    if (!body) {
      return jsonResponse({ error: `Comment must be 1-${MAX_BODY_CHARS} characters.` }, 400);
    }

    const clientIp = request.headers.get("cf-connecting-ip") || "127.0.0.1";

    if (env.TURNSTILE_SECRET_KEY) {
      const token = typeof payload.turnstileToken === "string" ? payload.turnstileToken : "";
      const valid = await verifyTurnstile(env.TURNSTILE_SECRET_KEY, token, clientIp);
      if (!valid) {
        return jsonResponse({ error: "Verification failed. Please retry." }, 403);
      }
    }

    const ipHash = await hashKey(JSON.stringify([target, ipKey(clientIp)]));

    const inserted = await db
      .prepare(INSERT_COMMENT_SQL)
      .bind(target, ipHash, body, target, ipHash, body, target, ipHash)
      .first<CommentRecord>();

    if (inserted) {
      return jsonResponse({ comment: inserted }, 201);
    }

    const diagnosis = await db
      .prepare(DIAGNOSE_SQL)
      .bind(target, ipHash, body)
      .first<{ dupes: number }>();

    if (diagnosis && diagnosis.dupes > 0) {
      return jsonResponse({ error: "Duplicate comment ignored." }, 409);
    }
    return jsonResponse({ error: "Please wait a minute before posting more comments here." }, 429);
  }

  return jsonResponse({ error: "Method not allowed." }, 405);
}

const ACTIVE_CONTENT_TYPES = ["text/html", "application/xhtml+xml", "image/svg+xml", "text/xml", "application/xml"];

function safeAssetHeaders(assetHeaders: Headers): Headers {
  const headers = new Headers(assetHeaders);
  headers.set("accept-ranges", "bytes");
  headers.set("x-content-type-options", "nosniff");
  const contentType = (assetHeaders.get("content-type") || "").toLowerCase();
  if (ACTIVE_CONTENT_TYPES.some((t) => contentType.startsWith(t))) {
    headers.set("content-type", "text/plain; charset=utf-8");
  }
  return headers;
}

const commentsEnabledCache = new WeakMap<AssetsLike, boolean>();

async function commentsEnabled(assets: AssetsLike): Promise<boolean> {
  const cached = commentsEnabledCache.get(assets);
  if (cached !== undefined) return cached;
  try {
    const res = await assets.fetch(new Request("https://assets.local/_assets/comments.json"));
    if (!res.ok) return false;
    const data = (await res.json()) as { enabled?: boolean };
    if (typeof data.enabled !== "boolean") return false;
    commentsEnabledCache.set(assets, data.enabled);
    return data.enabled;
  } catch {
    return false;
  }
}

const sizesCache = new WeakMap<AssetsLike, Record<string, number>>();

async function assetSizes(assets: AssetsLike): Promise<Record<string, number>> {
  const cached = sizesCache.get(assets);
  if (cached) return cached;
  try {
    const res = await assets.fetch(new Request("https://assets.local/_assets/sizes.json"));
    if (!res.ok) return {};
    const sizes = (await res.json()) as Record<string, number>;
    if (!sizes || typeof sizes !== "object" || Array.isArray(sizes)) return {};
    sizesCache.set(assets, sizes);
    return sizes;
  } catch {
    return {};
  }
}

function matchesTag(list: string, etag: string | null, weak: boolean): boolean {
  if (list.trim() === "*") return true;
  if (!etag || (!weak && etag.startsWith("W/"))) return false;
  const tags = list.match(/(?:W\/)?"[^"]*"/g) ?? [];
  return tags.some((tag) => weak ? tag.replace(/^W\//, "") === etag.replace(/^W\//, "") : tag === etag);
}

export async function serveRawAsset(request: Request, assets: AssetsLike): Promise<Response> {
  const pathname = new URL(request.url).pathname;
  // Evaluate conditions against one full representation before slicing it.
  const upstream = new Headers(request.headers);
  if (upstream.has("if-none-match")) upstream.delete("if-modified-since");
  if (upstream.has("if-match")) upstream.delete("if-unmodified-since");
  for (const name of ["range", "if-range", "if-match", "if-none-match"]) upstream.delete(name);
  const assetRes = await assets.fetch(new Request(request, { headers: upstream }));
  const headers = safeAssetHeaders(assetRes.headers);
  const full = () => new Response(assetRes.body, { status: assetRes.status, headers });
  if (assetRes.status !== 200 || !["GET", "HEAD"].includes(request.method)) return full();

  const etag = headers.get("etag");
  const match = request.headers.get("if-match");
  const none = request.headers.get("if-none-match");
  const failed = match !== null && !matchesTag(match, etag, false);
  if (failed || (none !== null && matchesTag(none, etag, true))) {
    void assetRes.body?.cancel();
    headers.delete("content-length");
    return new Response(null, { status: failed ? 412 : 304, headers });
  }
  const rangeHeader = request.headers.get("range");
  const resume = request.headers.get("if-range");
  if (!rangeHeader || request.method === "HEAD" || !assetRes.body) return full();
  if (resume !== null && (!etag?.startsWith('"') || resume !== etag)) return full();

  // Asset-server responses inside the Worker are streamed without content-length,
  // so fall back to the build-time manifest of exact file sizes.
  let size = Number(assetRes.headers.get("content-length") ?? "");
  if (!Number.isFinite(size) || size <= 0) {
    let rel = "";
    try {
      rel = decodeURIComponent(pathname.slice("/_raw/".length));
    } catch {
      rel = "";
    }
    size = (await assetSizes(assets))[rel] ?? NaN;
  }

  if (!Number.isFinite(size) || size <= 0) return full();
  const parsed = parseRangeHeader(rangeHeader, size);
  if (parsed.kind === "invalid") return full();
  if (parsed.kind === "unsatisfiable") {
    void assetRes.body.cancel();
    return new Response("Range Not Satisfiable", {
      status: 416,
      headers: {
        "content-range": `bytes */${size}`,
        "accept-ranges": "bytes",
      },
    });
  }

  headers.set("content-range", `bytes ${parsed.start}-${parsed.end}/${size}`);
  headers.set("content-length", String(parsed.end - parsed.start + 1));
  const body = sliceByteStream(assetRes.body as ReadableStream<Uint8Array>, parsed.start, parsed.end);
  return new Response(body, { status: 206, headers });
}

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/api/comments") {
      try {
        return await handleCommentsRequest(request, env);
      } catch (err) {
        console.error(JSON.stringify({ event: "comments_error", message: String(err) }));
        return jsonResponse({ error: "Internal server error." }, 500);
      }
    }

    if (url.pathname.startsWith("/_raw/")) {
      try {
        return await serveRawAsset(request, env.ASSETS);
      } catch (err) {
        console.error(JSON.stringify({ event: "raw_asset_error", message: String(err) }));
        return new Response("Internal server error", { status: 500 });
      }
    }

    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<WorkerEnv>;
