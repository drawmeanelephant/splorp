import { parseRangeHeader } from "./range.ts";

export interface CommentRecord {
  id: number;
  maskedIp: string;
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
const MAX_TARGET_CHARS = 256;
const MAX_JSON_BYTES = 4096;
const MAX_CONSECUTIVE_PER_IP = 3;
const TARGETS_MANIFEST_PATH = "/_assets/targets.json";

export function maskIp(ip: string): string {
  const trimmed = ip.trim();
  if (!trimmed) return "unknown";
  if (trimmed.includes(":")) {
    const parts = trimmed.split(":").filter(Boolean);
    return parts.length >= 2 ? `${parts.slice(0, 3).join(":")}::x` : "::x";
  }
  const octets = trimmed.split(".");
  if (octets.length === 4) {
    return `${octets[0]}.${octets[1]}.${octets[2]}.x`;
  }
  return "unknown";
}

export function normalizeTarget(raw: string | null): string | null {
  if (!raw) return null;
  const target = raw.trim().replace(/^\/+/, "");
  if (!target || target.length > MAX_TARGET_CHARS) return null;
  if (target.includes("..") || target.includes("\\") || /[\r\n\0]/.test(target)) return null;
  return target;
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

async function hashIp(ip: string): Promise<string> {
  const data = new TextEncoder().encode(ip);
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

async function isValidCommentTarget(target: string, assets: AssetsLike): Promise<boolean> {
  const res = await assets.fetch(new Request(`https://assets.local${TARGETS_MANIFEST_PATH}`));
  if (!res.ok) {
    throw new Error(`targets manifest unavailable (status ${res.status})`);
  }
  const targets: unknown = await res.json();
  return Array.isArray(targets) && targets.includes(target);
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
    const target = normalizeTarget(url.searchParams.get("target"));
    if (!target) {
      return jsonResponse({ error: "Invalid target." }, 400);
    }

    const { results } = await db
      .prepare(
        "SELECT id, masked_ip AS maskedIp, body, created_at AS createdAt FROM comments WHERE target = ? ORDER BY id ASC LIMIT 200",
      )
      .bind(target)
      .all<CommentRecord>();

    return jsonResponse({ enabled: true, comments: results });
  }

  if (request.method === "POST") {
    if (!db) {
      return jsonResponse({ error: "Comments are not enabled." }, 503);
    }

    const contentLength = Number(request.headers.get("content-length") || "0");
    if (contentLength > MAX_JSON_BYTES) {
      return jsonResponse({ error: "Request too large." }, 413);
    }

    let payload: Record<string, unknown>;
    try {
      const rawText = await request.text();
      if (rawText.length > MAX_JSON_BYTES) {
        return jsonResponse({ error: "Request too large." }, 413);
      }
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

    if (env.ASSETS) {
      if (!(await isValidCommentTarget(target, env.ASSETS))) {
        return jsonResponse({ error: "Unknown comment target." }, 400);
      }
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

    const ipHash = await hashIp(clientIp);
    const maskedIp = maskIp(clientIp);

    const recent = await db
      .prepare("SELECT author_ip_hash AS ipHash, body FROM comments WHERE target = ? ORDER BY id DESC LIMIT ?")
      .bind(target, MAX_CONSECUTIVE_PER_IP)
      .all<{ ipHash: string; body: string }>();

    let consecutive = 0;
    for (const row of recent.results) {
      if (row.ipHash === ipHash && row.body === body) {
        return jsonResponse({ error: "Duplicate comment ignored." }, 409);
      }
      if (row.ipHash === ipHash) consecutive++;
      else break;
    }

    if (consecutive >= MAX_CONSECUTIVE_PER_IP) {
      return jsonResponse({ error: "Please wait before posting more comments here." }, 429);
    }

    const inserted = await db
      .prepare(
        "INSERT INTO comments (target, author_ip_hash, masked_ip, body) VALUES (?, ?, ?, ?) RETURNING id, masked_ip AS maskedIp, body, created_at AS createdAt",
      )
      .bind(target, ipHash, maskedIp, body)
      .first<CommentRecord>();

    if (!inserted) {
      return jsonResponse({ error: "Failed to save comment." }, 500);
    }

    return jsonResponse({ comment: inserted }, 201);
  }

  return jsonResponse({ error: "Method not allowed." }, 405);
}

function passthroughWithAcceptRanges(assetRes: Response): Response {
  const headers = new Headers(assetRes.headers);
  headers.set("accept-ranges", "bytes");
  return new Response(assetRes.body, {
    status: assetRes.status,
    statusText: assetRes.statusText,
    headers,
  });
}

export async function serveRawAsset(request: Request, assets: AssetsLike): Promise<Response> {
  const assetRes = await assets.fetch(request);
  if (assetRes.status !== 200 || request.method !== "GET") {
    return passthroughWithAcceptRanges(assetRes);
  }

  const rangeHeader = request.headers.get("range");
  if (!rangeHeader) {
    return passthroughWithAcceptRanges(assetRes);
  }

  const buf = await assetRes.arrayBuffer();
  const size = buf.byteLength;
  if (size === 0) {
    return passthroughWithAcceptRanges(new Response(buf, { status: 200, headers: assetRes.headers }));
  }

  const parsed = parseRangeHeader(rangeHeader, size);
  if (parsed.kind === "invalid") {
    return passthroughWithAcceptRanges(new Response(buf, { status: 200, headers: assetRes.headers }));
  }
  if (parsed.kind === "unsatisfiable") {
    return new Response("Range Not Satisfiable", {
      status: 416,
      headers: {
        "content-range": `bytes */${size}`,
        "accept-ranges": "bytes",
      },
    });
  }

  const headers = new Headers(assetRes.headers);
  headers.set("content-range", `bytes ${parsed.start}-${parsed.end}/${size}`);
  headers.set("content-length", String(parsed.end - parsed.start + 1));
  headers.set("accept-ranges", "bytes");
  return new Response(buf.slice(parsed.start, parsed.end + 1), { status: 206, headers });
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
