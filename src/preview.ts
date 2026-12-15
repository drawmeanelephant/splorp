import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { loadConfig } from "./config.ts";
import { parseRangeHeader } from "./range.ts";
import { handleCommentsRequest } from "./worker.ts";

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
  ".woff2": "font/woff2",
  ".otf": "font/otf",
  ".ttf": "font/ttf",
  ".pdf": "application/pdf",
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
const hostname = process.env.HOST || "127.0.0.1";

const SECURITY_HEADERS = {
  "x-content-type-options": "nosniff",
  "referrer-policy": "same-origin",
  "x-frame-options": "DENY",
};

const server = createServer(async (req, res) => {
  const url = new URL(req.url || "/", `http://localhost:${port}`);

  if (url.pathname === "/api/comments") {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    const webReq = new Request(url.toString(), {
      method: req.method,
      headers: req.headers as Record<string, string>,
      body: req.method === "GET" || req.method === "HEAD" ? undefined : Buffer.concat(chunks),
    });
    const webRes = await handleCommentsRequest(webReq, {});
    res.writeHead(webRes.status, {
      ...SECURITY_HEADERS,
      ...Object.fromEntries(webRes.headers.entries()),
    });
    res.end(Buffer.from(await webRes.arrayBuffer()));
    return;
  }

  let decodedPath: string;
  try {
    decodedPath = decodeURIComponent(url.pathname);
  } catch {
    res.writeHead(400).end("Bad Request");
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
    let contentType = MIME_TYPES[ext] || "application/octet-stream";
    if (decodedPath.startsWith("/_raw/") && [".html", ".htm", ".svg", ".xml", ".xhtml", ".xht"].includes(ext)) {
      contentType = "text/plain; charset=utf-8";
    }
    const data = await readFile(filePath);

    const rangeHeader = req.headers.range;
    if (rangeHeader && req.method === "GET" && data.length > 0) {
      const parsed = parseRangeHeader(rangeHeader, data.length);
      if (parsed.kind === "unsatisfiable") {
        res.writeHead(416, {
          ...SECURITY_HEADERS,
          "content-range": `bytes */${data.length}`,
          "accept-ranges": "bytes",
        });
        res.end();
        return;
      }
      if (parsed.kind === "range") {
        res.writeHead(206, {
          ...SECURITY_HEADERS,
          "content-type": contentType,
          "content-range": `bytes ${parsed.start}-${parsed.end}/${data.length}`,
          "content-length": parsed.end - parsed.start + 1,
          "accept-ranges": "bytes",
        });
        res.end(data.subarray(parsed.start, parsed.end + 1));
        return;
      }
    }

    res.writeHead(200, { ...SECURITY_HEADERS, "content-type": contentType, "accept-ranges": "bytes" });
    res.end(data);
  } catch {
    const notFound = await readFile(path.join(outDir, "404.html")).catch(() => Buffer.from("Not Found"));
    res.writeHead(404, { ...SECURITY_HEADERS, "content-type": "text/html; charset=utf-8" });
    res.end(notFound);
  }
});

server.listen(port, hostname, () => {
  console.log(`Splorp preview listening at http://${hostname}:${port} (serving ${config.outDir}/)`);
});
