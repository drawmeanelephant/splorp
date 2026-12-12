import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { it } from "node:test";
import { getPlatformProxy } from "wrangler";
import { handleCommentsRequest } from "./worker.ts";

it("enforces the comment window atomically in local D1 and retires old targets", async () => {
  const platform = await getPlatformProxy<Env>({ persist: false, remoteBindings: false });
  try {
    const db = platform.env.COMMENTS_DB;
    for (const name of (await readdir("migrations")).filter((name) => name.endsWith(".sql")).sort()) {
      const sql = await readFile("migrations/" + name, "utf8");
      for (const statement of sql.split(";").filter((s) => s.trim())) await db.prepare(statement).run();
    }
    const env = {
      COMMENTS_DB: db,
      ASSETS: {
        async fetch(req: Request) {
          return Response.json(req.url.endsWith("comments.json") ? { enabled: true } : [".index", "a.txt"]);
        },
      },
    };
    const url = "https://example.org/api/comments?target=.index";
    const post = (body: string, ip = "192.0.2.1", target = ".index") =>
      handleCommentsRequest(new Request(url, {
        method: "POST",
        headers: { "content-type": "application/json", "cf-connecting-ip": ip },
        body: JSON.stringify({ target, body }),
      }), env);
    const concurrent = await Promise.all(Array.from({ length: 6 }, (_, i) => post(String(i))));
    assert.deepEqual(concurrent.map((r) => r.status).sort(), [201, 201, 201, 429, 429, 429]);
    const duplicates = await Promise.all([post("same", "192.0.2.1", "a.txt"), post("same", "192.0.2.1", "a.txt")]);
    assert.deepEqual(duplicates.map((r) => r.status).sort(), [201, 409]);
    assert.equal((await post("other", "203.0.113.1")).status, 201);
    assert.equal((await post("still limited", "192.0.2.2")).status, 429);
    await db.prepare("UPDATE comments SET created_at = '2001-01-01T00:00:00Z'").run();
    assert.equal((await post("allowed again")).status, 201);
    const listed = await handleCommentsRequest(new Request(url), env);
    assert.equal(listed.status, 200);
    assert.doesNotMatch(await listed.text(), /maskedIp|192\.0\.2/);
    const retired = await handleCommentsRequest(new Request(url), {
      ...env, ASSETS: { async fetch(req) { return Response.json(req.url.endsWith("comments.json") ? { enabled: true } : []); } },
    });
    assert.equal(retired.status, 404);
    const missing = await handleCommentsRequest(new Request(url), {
      ...env, ASSETS: { async fetch() { return new Response(null, { status: 503 }); } },
    });
    assert.deepEqual(await missing.json(), { enabled: false, comments: [] });
  } finally {
    await platform.dispose();
  }
});
