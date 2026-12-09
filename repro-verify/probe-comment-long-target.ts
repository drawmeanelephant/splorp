import { mkdtemp, mkdir, writeFile, readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { buildSite } from "../src/build.ts";
import { handleCommentsRequest } from "../src/worker.ts";
const tmp = await mkdtemp(path.join(os.tmpdir(), "blorp-longtarget-"));
const projectDir = path.join(tmp, "site");
const contentDir = path.join(projectDir, "content");
const deep = path.join(contentDir, "d".repeat(80), "e".repeat(80), "f".repeat(80));
await mkdir(deep, { recursive: true });
await writeFile(path.join(deep, "note.txt"), "deep file");
await buildSite(projectDir, { quiet: true });
const targets = JSON.parse(await readFile(path.join(projectDir, "dist", "_assets", "targets.json"), "utf8")) as string[];
const target = targets.find((t) => t.endsWith("note.txt"))!;
console.log("target chars", target.length, "utf8 bytes", Buffer.byteLength(target), "in manifest", targets.includes(target));
const rows: any[] = []; let seq = 1;
const db = { prepare(q: string) { return { bind(...v: unknown[]) { return {
  async all<T>() { if (q.includes("ORDER BY id ASC")) return { results: rows.filter(r => r.target === v[0]).map(r => ({ id: r.id, maskedIp: r.masked_ip, body: r.body, createdAt: r.created_at })) as T[] }; return { results: [] as T[] }; },
  async first<T>() { const row = { id: seq++, target: String(v[0]), author_ip_hash: String(v[1]), masked_ip: String(v[2]), body: String(v[3]), created_at: "t" }; rows.push(row); return { id: row.id, maskedIp: row.masked_ip, body: row.body, createdAt: "t" } as T; },
}; } }; } };
const assets = { async fetch() { return new Response(JSON.stringify(targets), { status: 200 }); } };
const get = await handleCommentsRequest(new Request("https://x/api/comments?target=" + encodeURIComponent(target)), { COMMENTS_DB: db as any });
console.log("GET =>", get.status, JSON.stringify(await get.json()));
const post = await handleCommentsRequest(new Request("https://x/api/comments", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ target, body: "deep comment" }) }), { COMMENTS_DB: db as any, ASSETS: assets });
console.log("POST =>", post.status, JSON.stringify(await post.json()));
console.log("tmp", tmp);
