import { handleCommentsRequest } from "../src/worker.ts";
const rows: any[] = []; let seq = 1;
const db = { prepare(q: string) { return { bind(...v: unknown[]) { return {
  async all<T>() {
    if (q.includes("ORDER BY id ASC")) {
      const limit = Number(q.match(/LIMIT (\d+)/)![1]);
      return { results: rows.filter(r => r.target === v[0]).sort((a,b)=>a.id-b.id).slice(0, limit).map(r => ({ id: r.id, maskedIp: r.masked_ip, body: r.body, createdAt: r.created_at })) as T[] };
    }
    return { results: rows.filter(r => r.target === v[0]).slice(-Number(v[1])).reverse().map(r => ({ ipHash: r.author_ip_hash, body: r.body })) as T[] };
  },
  async first<T>() { const row = { id: seq++, target: String(v[0]), author_ip_hash: String(v[1]), masked_ip: String(v[2]), body: String(v[3]), created_at: "t" }; rows.push(row); return { id: row.id, maskedIp: row.masked_ip, body: row.body, createdAt: "t" } as T; },
}; } }; } };
const assets = { async fetch() { return new Response(JSON.stringify(["a.png"]), { status: 200 }); } };
for (let i = 0; i <= 200; i++) {
  const res = await handleCommentsRequest(new Request("https://x/api/comments", { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": `198.51.${Math.floor(i / 250)}.${(i % 250) + 1}` }, body: JSON.stringify({ target: "a.png", body: `comment-${i}` }) }), { COMMENTS_DB: db as any, ASSETS: assets });
  if (res.status !== 201) { console.log("post failed at", i, res.status, await res.text()); break; }
}
const res = await handleCommentsRequest(new Request("https://x/api/comments?target=a.png"), { COMMENTS_DB: db as any });
const data = await res.json() as any;
console.log("GET status", res.status, "count", data.comments.length, "first", data.comments[0]?.body, "last", data.comments.at(-1)?.body);
console.log("contains comment-200 (newly posted)?", data.comments.some((c: any) => c.body === "comment-200"));
console.log("stored rows", rows.length);
