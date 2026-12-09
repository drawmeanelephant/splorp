import { handleCommentsRequest } from "../src/worker.ts";
const rows: any[] = []; let seq = 1;
const db = { prepare(q: string) { return { bind(...v: unknown[]) { return {
  async all<T>() { return { results: [] as T[] }; },
  async first<T>() { const row = { id: seq++, target: String(v[0]), author_ip_hash: String(v[1]), masked_ip: String(v[2]), body: String(v[3]), created_at: "t" }; rows.push(row); return { id: row.id, maskedIp: row.masked_ip, body: row.body, createdAt: "t" } as T; },
}; } }; } };
const assets = { async fetch() { return new Response(JSON.stringify(["normal.png"]), { status: 200 }); } };
const pad = "😀".repeat(1500); // 6000 UTF-8 bytes, 3000 UTF-16 code units
const payload = JSON.stringify({ target: "normal.png", body: "hi", pad });
const bytes = new TextEncoder().encode(payload).byteLength;
console.log("payload utf8 bytes", bytes, "utf16 code units", payload.length);
for (const headers of [
  { "content-type": "application/json" },
  { "content-type": "application/json", "content-length": "0" },
  { "content-type": "application/json", "content-length": String(bytes) },
]) {
  const res = await handleCommentsRequest(new Request("https://x/api/comments", { method: "POST", headers: { ...headers, "cf-connecting-ip": "198.51.100.1" }, body: payload }), { COMMENTS_DB: db as any, ASSETS: assets });
  console.log("headers", JSON.stringify(headers), "status", res.status, JSON.stringify(await res.json()).slice(0, 120));
}
console.log("rows", rows.length);
