import { mkdtemp, mkdir, writeFile, readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { buildSite } from "../src/build.ts";
import { handleCommentsRequest } from "../src/worker.ts";
const tmp = await mkdtemp(path.join(os.tmpdir(), "blorp-misroute-"));
const projectDir = path.join(tmp, "site");
const contentDir = path.join(projectDir, "content");
await mkdir(contentDir, { recursive: true });
for (const f of ["leading.png", " leading.png", "trailing.png", "trailing.png ", "dots..inside.png"]) {
  await sharp({ create: { width: 10, height: 10, channels: 3, background: { r: 1, g: 2, b: 3 } } }).png().toFile(path.join(contentDir, f));
}
await buildSite(projectDir, { quiet: true });
const targets = JSON.parse(await readFile(path.join(projectDir, "dist", "_assets", "targets.json"), "utf8")) as string[];
const rows: any[] = []; let seq = 1;
const db = { prepare(q: string) { return { bind(...v: unknown[]) { return {
  async all<T>() { if (q.includes("ORDER BY id ASC")) return { results: rows.filter(r => r.target === v[0]).map(r => ({ id: r.id, maskedIp: r.masked_ip, body: r.body, createdAt: r.created_at })) as T[] }; return { results: rows.filter(r => r.target === v[0]).slice(-Number(v[1])).reverse().map(r => ({ ipHash: r.author_ip_hash, body: r.body })) as T[] }; },
  async first<T>() { const row = { id: seq++, target: String(v[0]), author_ip_hash: String(v[1]), masked_ip: String(v[2]), body: String(v[3]), created_at: "t" }; rows.push(row); return { id: row.id, maskedIp: row.masked_ip, body: row.body, createdAt: "t" } as T; },
}; } }; } };
const assets = { async fetch() { return new Response(JSON.stringify(targets), { status: 200 }); } };
const post = async (target: string, body: string) => {
  const res = await handleCommentsRequest(new Request("https://x/api/comments", { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": "198.51.100.1" }, body: JSON.stringify({ target, body }) }), { COMMENTS_DB: db as any, ASSETS: assets });
  console.log("POST target", JSON.stringify(target), "status", res.status, JSON.stringify(await res.json()));
};
const get = async (target: string) => {
  const res = await handleCommentsRequest(new Request("https://x/api/comments?target=" + encodeURIComponent(target)), { COMMENTS_DB: db as any });
  const data = await res.json() as any;
  console.log("GET target", JSON.stringify(target), "status", res.status, "comments", JSON.stringify(data.comments?.map((c: any) => c.body)));
};
console.log("manifest", JSON.stringify(targets));
await post("leading.png", "plain-file comment");
await post(" leading.png", "space-file comment");
await get(" leading.png");
await get("leading.png");
await post("trailing.png ", "trailing-space comment");
await get("trailing.png ");
await post("dots..inside.png", "dotdot file comment");
console.log("stored rows", JSON.stringify(rows.map(r => ({ target: r.target, body: r.body }))));
console.log("tmp", tmp);
