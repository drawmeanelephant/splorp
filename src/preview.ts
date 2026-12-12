import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { loadConfig } from "./config.ts";
import { handleCommentsRequest, serveRawAsset } from "./worker.ts";

const MIME_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webp": "image/webp",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".avif": "image/avif",
  ".svg": "image/svg+xml",
  ".txt": "text/plain; charset=utf-8",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".ogg": "audio/ogg",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
};

const config = await loadConfig(process.cwd());
const outDir = path.resolve(process.cwd(), config.outDir);
const port = Number(process.env.PORT || "8787");

const server = createServer(async (req, res) => {
  res.setHeader("x-content-type-options", "nosniff");
  res.setHeader("cache-control", "no-cache");
  let url: URL;
  let decodedPath: string;
  try {
    url = new URL(req.url || "/", `http://localhost:${port}`);
    decodedPath = decodeURIComponent(url.pathname);
  } catch {
    res.writeHead(400).end("Bad Request");
    return;
  }
  if (url.pathname === "/api/comments") {
    const webRes = await handleCommentsRequest(new Request(url, { method: req.method }), {});
    res.writeHead(webRes.status, Object.fromEntries(webRes.headers));
    res.end(await webRes.text());
    return;
  }
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.writeHead(405).end();
    return;
  }

  let filePath = path.resolve(outDir, "." + decodedPath);
  if (filePath !== outDir && !filePath.startsWith(outDir + path.sep)) {
    res.writeHead(403).end("Forbidden");
    return;
  }

  try {
    const info = await stat(filePath);
    if (info.isDirectory()) {
      filePath = path.join(filePath, "index.html");
    }
    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] || "application/octet-stream";
    const data = await readFile(filePath);
    if (path.relative(outDir, filePath).split(path.sep)[0].toLowerCase() === "_raw") {
      const request = new Request(url, { method: req.method, headers: req.headers as Record<string, string> });
      const raw = await serveRawAsset(request, {
        async fetch() {
          return new Response(req.method === "HEAD" ? null : data, {
            headers: {
              "content-type": contentType,
              "content-length": String(data.length),
              etag: '"' + createHash("sha256").update(data).digest("hex") + '"',
            },
          });
        },
      });
      res.writeHead(raw.status, Object.fromEntries(raw.headers));
      res.end(Buffer.from(await raw.arrayBuffer()));
      return;
    }
    res.writeHead(200, { "content-type": contentType });
    res.end(data);
  } catch {
    const notFound = await readFile(path.join(outDir, "404.html")).catch(() => Buffer.from("Not Found"));
    res.writeHead(404, { "content-type": "text/html; charset=utf-8" });
    res.end(notFound);
  }
});

server.listen(port, "127.0.0.1", () => {
  console.log(`Splorp preview listening at http://127.0.0.1:${port} (serving ${config.outDir}/)`);
});
