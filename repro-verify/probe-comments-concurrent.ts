import { handleCommentsRequest } from "../src/worker.ts";
const rows: any[] = []; let seq = 1;
let waiting = 0;
let release: (() => void) | null = null;
let barrier = new Promise<void>((r) => { release = r; });
const N = 5;
const db = { prepare(q: string) { return { bind(...v: unknown[]) { return {
  async all<T>() {
    if (q.includes("ORDER BY id DESC")) {
      waiting++;
      if (waiting === N) { release!(); }
      await barrier;
      const results = rows.filter(r => r.target === v[0]).slice(-Number(v[1])).reverse().map(r => ({ ipHash: r.author_ip_hash, body: r.body }));
      return { results: results as T[] };
    }
    return { results: [] as T[] };
  },
  async first<T>() { const row = { id: seq++, target: String(v[0]), author_ip_hash: String(v[1]), masked_ip: String(v[2]), body: String(v[3]), created_at: "t" }; rows.push(row); return { id: row.id, maskedIp: row.masked_ip, body: row.body, createdAt: "t" } as T; },
}; } }; } };
const assets = { async fetch() { return new Response(JSON.stringify(["a.png"]), { status: 200 }); } };
const post = (body: string) => handleCommentsRequest(new Request("https://x/api/comments", { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": "198.51.100.7" }, body: JSON.stringify({ target: "a.png", body }) }), { COMMENTS_DB: db as any, ASSETS: assets });
const results = await Promise.all(Array.from({ length: N }, (_, i) => post(`concurrent-${i}`)));
console.log("statuses", results.map(r => r.status).join(", "));
console.log("bodies", JSON.stringify(rows.map(r => r.body)));
console.log("stored count", rows.length, "(rate limit intent: at most 3 consecutive per IP)");
const dupRows: any[] = []; let dupSeq = 1; let w2 = 0; let rel2: (()=>void)|null = null; let bar2 = new Promise<void>(r => rel2 = r);
const db2 = { prepare(q: string) { return { bind(...v: unknown[]) { return {
  async all<T>() { if (q.includes("ORDER BY id DESC")) { w2++; if (w2 === 2) rel2!(); await bar2; return { results: dupRows.filter(r => r.target === v[0]).slice(-Number(v[1])).reverse().map(r => ({ ipHash: r.author_ip_hash, body: r.body })) as T[] }; } return { results: [] as T[] }; },
  async first<T>() { const row = { id: dupSeq++, target: String(v[0]), author_ip_hash: String(v[1]), masked_ip: String(v[2]), body: String(v[3]), created_at: "t" }; dupRows.push(row); return { id: row.id, maskedIp: row.masked_ip, body: row.body, createdAt: "t" } as T; },
}; } }; } };
const postDup = () => handleCommentsRequest(new Request("https://x/api/comments", { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": "198.51.100.7" }, body: JSON.stringify({ target: "a.png", body: "same exact text" }) }), { COMMENTS_DB: db2 as any, ASSETS: assets });
const dupRes = await Promise.all([postDup(), postDup()]);
console.log("duplicate statuses", dupRes.map(r => r.status).join(", "), "stored", dupRows.length);
