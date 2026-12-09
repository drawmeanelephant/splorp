import { mkdtemp, mkdir, writeFile, readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { buildSite } from "../src/build.ts";
import { handleCommentsRequest } from "../src/worker.ts";
const tmp = await mkdtemp(path.join(os.tmpdir(), "blorp-ctarget-"));
const projectDir = path.join(tmp, "site");
const contentDir = path.join(projectDir, "content");
await mkdir(contentDir, { recursive: true });
const files = [" leading.png", "trailing.png ", "dots..inside.png", "back\\slash.png", "normal.png"];
for (const f of files) {
  await sharp({ create: { width: 10, height: 10, channels: 3, background: { r: 1, g: 2, b: 3 } } }).png().toFile(path.join(contentDir, f));
}
await buildSite(projectDir, { quiet: true });
const targets = JSON.parse(await readFile(path.join(projectDir, "dist", "_assets", "targets.json"), "utf8")) as string[];
const rows: any[] = []; let seq = 1;
const db = { prepare(q: string) { return { bind(...v: unknown[]) { return {
  async all<T>() { if (q.includes("ORDER BY id ASC")) return { results: rows.filter(r => r.target === v[0]).map(r => ({ id: r.id, maskedIp: r.masked_ip, body: r.body, createdAt: r.created_at })) as T[] }; return { results: rows.filter(r => r.target === v[0]).slice(-Number(v[1])).reverse().map(r => ({ ipHash: r.author_ip_hash, body: r.body })) as T[] }; },
  async first<T>() { const row = { id: seq++, target: String(v[0]), author_ip_hash: String(v[1]), masked_ip: String(v[2]), body: String(v[3]), created_at: "2026-12-09T00:00:00Z" }; rows.push(row); return { id: row.id, maskedIp: row.masked_ip, body: row.body, createdAt: row.created_at } as T; },
}; } }; } };
const assets = { async fetch() { return new Response(JSON.stringify(targets), { status: 200 }); } };
for (const f of files) {
  const target = f;
  const req = () => new Request("https://x/api/comments", { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": "198.51.100.1" }, body: JSON.stringify({ target, body: "hello" }) });
  const res = await handleCommentsRequest(req(), { COMMENTS_DB: db as any, ASSETS: assets });
  console.log("POST", JSON.stringify(f), "inManifest=", targets.includes(f), "status", res.status, JSON.stringify(await res.json()));
}
console.log("tmp", tmp);
