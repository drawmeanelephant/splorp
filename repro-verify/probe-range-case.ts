import { parseRangeHeader } from "../src/range.ts";
import { serveRawAsset } from "../src/worker.ts";
const assets = { async fetch() { return new Response("0123456789", { status: 200, headers: { "content-type": "video/mp4" } }); } };
for (const header of ["bytes=0-1", "Bytes=0-1", "BYTES=0-1", "bYtEs=0-1", "bytes =0-1", "bytes=0 - 1"]) {
  const res = await serveRawAsset(new Request("https://x/_raw/clip.mp4", { headers: { range: header } }), assets);
  console.log(JSON.stringify(header), "parse=", JSON.stringify(parseRangeHeader(header, 10)), "http", res.status, "content-range", res.headers.get("content-range"), "body", JSON.stringify(await res.text()));
}
console.log("RFC 9110 section 14.1: All range unit names are case-insensitive.");
