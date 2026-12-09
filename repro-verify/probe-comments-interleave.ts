import { handleCommentsRequest } from "../src/worker.ts";
const rows: any[] = []; let seq = 1;
const db = { prepare(q: string) { return { bind(...v: unknown[]) { return {
  async all<T>() { if (q.includes("ORDER BY id ASC")) return { results: rows.filter(r => r.target === v[0]).map(r => ({ id: r.id, maskedIp: r.masked_ip, body: r.body, createdAt: r.created_at })) as T[] }; return { results: rows.filter(r => r.target === v[0]).slice(-Number(v[1])).reverse().map(r => ({ ipHash: r.author_ip_hash, body: r.body })) as T[] }; },
  async first<T>() { const row = { id: seq++, target: String(v[0]), author_ip_hash: String(v[1]), masked_ip: String(v[2]), body: String(v[3]), created_at: "t" }; rows.push(row); return { id: row.id, maskedIp: row.masked_ip, body: row.body, createdAt: "t" } as T; },
}; } }; } };
const assets = { async fetch() { return new Response(JSON.stringify(["a.png"]), { status: 200 }); } };
const post = async (body: string, ip: string) => {
  const res = await handleCommentsRequest(new Request("https://x/api/comments", { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": ip }, body: JSON.stringify({ target: "a.png", body }) }), { COMMENTS_DB: db as any, ASSETS: assets });
  console.log("POST", ip, JSON.stringify(body), "=>", res.status, JSON.stringify(await res.json()));
};
await post("hello", "198.51.100.7");
await post("intervening comment", "203.0.113.9");
await post("hello", "198.51.100.7");
console.log("stored", JSON.stringify(rows.map(r => ({ ip: r.author_ip_hash.slice(0, 6), body: r.body }))));
console.log("last 3", JSON.stringify(rows.slice(-3).map(r => ({ ip: r.author_ip_hash.slice(0, 6), body: r.body }))));
