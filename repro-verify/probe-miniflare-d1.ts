import { Miniflare } from "miniflare";
import { handleCommentsRequest } from "../src/worker.ts";
const mf = new Miniflare({
  workers: [{
    config: {
      name: "test-worker",
      compatibilityDate: "2026-11-29",
      d1Databases: { COMMENTS_DB: "test-db" },
    },
    modules: true,
    script: `export default { fetch() { return new Response("ok"); } }`,
  } as any],
});
try {
  const db = await mf.getD1Database("COMMENTS_DB");
  await db.exec(`CREATE TABLE IF NOT EXISTS comments (id INTEGER PRIMARY KEY AUTOINCREMENT, target TEXT NOT NULL, author_ip_hash TEXT NOT NULL, masked_ip TEXT NOT NULL, body TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))); CREATE INDEX IF NOT EXISTS idx_comments_target_id ON comments (target, id);`);
  const env = {
    COMMENTS_DB: db as any,
    ASSETS: { async fetch() { return new Response(JSON.stringify(["a.png"]), { status: 200 }); } },
  };
  const post = (body: string) => handleCommentsRequest(new Request("https://x/api/comments", {
    method: "POST",
    headers: { "content-type": "application/json", "cf-connecting-ip": "198.51.100.7" },
    body: JSON.stringify({ target: "a.png", body }),
  }), env);
  const results = await Promise.all(Array.from({ length: 5 }, (_, i) => post(`concurrent-${i}`)));
  console.log("concurrent statuses", results.map(r => r.status).join(", "));
  for (const r of results) console.log(await r.clone().text());
  const dup = await Promise.all([post("same"), post("same")]);
  console.log("duplicate statuses", dup.map(r => r.status).join(", "));
  const { results: rows } = await db.prepare("SELECT id, body FROM comments ORDER BY id ASC").all<{ id: number; body: string }>();
  console.log("stored rows", JSON.stringify(rows));
} finally {
  await mf.dispose();
}
