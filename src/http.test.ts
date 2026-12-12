import assert from "node:assert/strict";
import { it } from "node:test";
import { serveRawAsset } from "./worker.ts";

it("evaluates validators before slicing media", async () => {
  const get = async (headers: Record<string, string>) => {
    const request = new Request("https://example.org/_raw/file.mp4", { headers: { range: "bytes=1-2", ...headers } });
    return serveRawAsset(request, {
      async fetch() {
        return new Response("01234", { headers: { etag: '"new"', "content-length": "5" } });
      },
    });
  };
  for (const tag of ['"old"', 'W/"new"', "Tue, 01 Jan 2019 00:00:00 GMT"]) {
    const full = await get({ "if-range": tag });
    assert.equal(full.status, 200);
    assert.equal(await full.text(), "01234");
  }
  const partial = await get({ "if-range": '"new"' });
  assert.equal(partial.status, 206);
  assert.equal(await partial.text(), "12");
  assert.equal((await get({ "if-match": '"old"' })).status, 412);
  assert.equal((await get({ "if-match": 'W/"new"' })).status, 412);
  assert.equal((await get({ "if-match": '"old", "new"' })).status, 206);
  assert.equal((await get({ "if-none-match": 'W/"new"' })).status, 304);
  assert.equal((await get({ "if-none-match": "*" })).status, 304);
});

it("retries the size manifest after a transient failure", async () => {
  let attempts = 0;
  const assets = {
    async fetch(req: Request) {
      if (!req.url.endsWith("sizes.json")) return new Response("01234");
      if (++attempts === 1) return new Response(null, { status: 503 });
      return Response.json({ "file.mp4": 5 });
    },
  };
  const get = () => serveRawAsset(new Request("https://example.org/_raw/file.mp4", {
    headers: { range: "bytes=1-2" },
  }), assets);
  assert.equal((await get()).status, 200);
  assert.equal(await (await get()).text(), "12");
});
