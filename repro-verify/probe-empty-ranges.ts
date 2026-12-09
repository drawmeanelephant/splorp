import { serveRawAsset } from "../src/worker.ts";
const assets = (body: string) => ({ async fetch() { return new Response(body, { status: 200, headers: { "content-type": "application/octet-stream", "x-asset": "yes" } }); } });
for (const h of ["bytes=0-0", "bytes=0-", "bytes=1-2", "bytes=-1"]) {
  const res = await serveRawAsset(new Request("https://x/_raw/empty", { headers: { range: h } }), assets(""));
  console.log(h, "=> status", res.status, "content-range", res.headers.get("content-range"), "accept-ranges", res.headers.get("accept-ranges"), "bodyLength", (await res.arrayBuffer()).byteLength);
}
for (const h of ["Bytes=0-1", "BYTES=0-1", "bytes=0-1", "bYtEs=0-1"]) {
  const res = await serveRawAsset(new Request("https://x/_raw/f", { headers: { range: h } }), assets("0123456789"));
  console.log(h, "=> status", res.status, "content-range", res.headers.get("content-range"), "body", await res.text());
}
