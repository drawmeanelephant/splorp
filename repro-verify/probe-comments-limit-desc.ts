import { handleCommentsRequest } from "../src/worker.ts";
const rows: any[] = []; let seq = 1;
const db = { prepare(q: string) { return { bind(...v: unknown[]) { return {
  async all<T>() {
    if (q.includes("ORDER BY id ASC")) return { results: rows.filter(r => r.target === v[0]).sort((a,b)=>a.id-b.id).slice(0,200).map(r => ({ id: r.id, maskedIp: r.masked_ip, body: r.body, createdAt: r.created_at })) as T[] };
    return { results: rows.filter(r => r.target === v[0]).slice(-Number(v[1])).reverse().map(r => ({ ipHash: r.author_ip_hash, body: r.body })) as T[] };
  },
  async first<T>() { const row = { id: seq++, target: String(v[0]), author_ip_hash: String(v[1]), masked_ip: String(v[2]), body: String(v[3]), created_at: `2026-12-09T00:${String(seq).padStart(2,"0")}:00Z` }; rows.push(row); return { id: row.id, maskedIp: row.masked_ip, body: row.body, createdAt: row.created_at } as T; },
}; } }; } };
const assets = { async fetch() { return new Response(JSON.stringify(["a.png"]), { status: 200 }); } };
for (let i = 1; i <= 205; i++) {
  await handleCommentsRequest(new Request("https://x/api/comments", { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": `10.${Math.floor(i/250)}.${Math.floor(i/25)%250}.${i%250+1}` }, body: JSON.stringify({ target: "a.png", body: `comment-${i}` }) }), { COMMENTS_DB: db as any, ASSETS: assets });
}
const res = await handleCommentsRequest(new Request("https://x/api/comments?target=a.png"), { COMMENTS_DB: db as any });
const data = await res.json() as any;
console.log("stored", rows.length, "returned", data.comments.length);
console.log("returned ids", data.comments[0].id, "..", data.comments.at(-1).id);
console.log("last five returned", data.comments.slice(-5).map((c: any) => c.body).join(", "));
console.log("newest stored", rows.slice(-5).map(r => r.body).join(", "));
console.log("contains newest?", data.comments.some((c: any) => c.body === "comment-205"));
