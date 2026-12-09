import { parseRangeHeader } from "../src/range.ts";
import { serveRawAsset } from "../src/worker.ts";
const assets = (body: string) => ({ async fetch() { return new Response(body, { status: 200, headers: { "content-type": "application/octet-stream" } }); } });
for (const h of ["Bytes=0-1", "BYTES=0-1", "bytes=-0", "bytes=0-0", "bytes=-1", "bytes=0-"]) {
  for (const size of [10, 0]) {
    const res = await serveRawAsset(new Request("https://x/_raw/f", { headers: { range: h } }), assets("0123456789".slice(0, size)));
    console.log(JSON.stringify(h), "size", size, "parse=", JSON.stringify(parseRangeHeader(h, size)), "status", res.status, "content-range", res.headers.get("content-range"), "len", (await res.arrayBuffer()).byteLength);
  }
}
