import { mkdtemp, mkdir, writeFile, readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { buildSite } from "../src/build.ts";
import { handleCommentsRequest } from "../src/worker.ts";
const tmp = await mkdtemp(path.join(os.tmpdir(), "blorp-disabled-"));
const projectDir = path.join(tmp, "site");
const contentDir = path.join(projectDir, "content");
await mkdir(contentDir, { recursive: true });
await writeFile(path.join(contentDir, "notes.txt"), "hello");
await writeFile(path.join(projectDir, "blorp.config.json"), JSON.stringify({ comments: { enabled: false } }));
await buildSite(projectDir, { quiet: true });
const html = await readFile(path.join(projectDir, "dist", "index.html"), "utf8");
const targets = JSON.parse(await readFile(path.join(projectDir, "dist", "_assets", "targets.json"), "utf8")) as string[];
console.log("comments UI in HTML?", html.includes("data-comments-target"), "manifest", JSON.stringify(targets));
const rows: any[] = []; let seq = 1;
const db = { prepare(q: string) { return { bind(...v: unknown[]) { return {
  async all<T>() { if (q.includes("ORDER BY id ASC")) return { results: rows.filter(r => r.target === v[0]).map(r => ({ id: r.id, maskedIp: r.masked_ip, body: r.body, createdAt: r.created_at })) as T[] }; return { results: rows.filter(r => r.target === v[0]).slice(-Number(v[1])).reverse().map(r => ({ ipHash: r.author_ip_hash, body: r.body })) as T[] }; },
  async first<T>() { const row = { id: seq++, target: String(v[0]), author_ip_hash: String(v[1]), masked_ip: String(v[2]), body: String(v[3]), created_at: "t" }; rows.push(row); return { id: row.id, maskedIp: row.masked_ip, body: row.body, createdAt: "t" } as T; },
}; } }; } };
const assets = { async fetch() { return new Response(JSON.stringify(targets), { status: 200 }); } };
const post = await handleCommentsRequest(new Request("https://x/api/comments", { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": "198.51.100.1" }, body: JSON.stringify({ target: "notes.txt", body: "comment while disabled" }) }), { COMMENTS_DB: db as any, ASSETS: assets });
console.log("POST while comments.enabled=false =>", post.status, JSON.stringify(await post.json()));
const get = await handleCommentsRequest(new Request("https://x/api/comments?target=notes.txt"), { COMMENTS_DB: db as any });
console.log("GET =>", get.status, JSON.stringify(await get.json()));
console.log("tmp", tmp);
