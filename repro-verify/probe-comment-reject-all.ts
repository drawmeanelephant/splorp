import { mkdtemp, mkdir, writeFile, readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { buildSite } from "../src/build.ts";
import { handleCommentsRequest } from "../src/worker.ts";
const tmp = await mkdtemp(path.join(os.tmpdir(), "blorp-rejectall-"));
const projectDir = path.join(tmp, "site");
const contentDir = path.join(projectDir, "content");
await mkdir(contentDir, { recursive: true });
const files = ["dots..inside.png", "back\\slash.png", "line\nbreak.png"];
for (const f of files) await sharp({ create: { width: 10, height: 10, channels: 3, background: { r: 1, g: 2, b: 3 } } }).png().toFile(path.join(contentDir, f));
await buildSite(projectDir, { quiet: true });
const targets = JSON.parse(await readFile(path.join(projectDir, "dist", "_assets", "targets.json"), "utf8")) as string[];
const db = { prepare() { return { bind() { return { async all<T>() { return { results: [] as T[] }; }, async first<T>() { return { id: 1, maskedIp: "x", body: "x", createdAt: "t" } as T; } }; } }; } };
const assets = { async fetch() { return new Response(JSON.stringify(targets), { status: 200 }); } };
for (const target of files) {
  const get = await handleCommentsRequest(new Request("https://x/api/comments?target=" + encodeURIComponent(target)), { COMMENTS_DB: db as any });
  const post = await handleCommentsRequest(new Request("https://x/api/comments", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ target, body: "hi" }) }), { COMMENTS_DB: db as any, ASSETS: assets });
  console.log(JSON.stringify(target), "in manifest:", targets.includes(target), "GET", get.status, JSON.stringify(await get.json()), "POST", post.status, JSON.stringify(await post.json()));
}
console.log("tmp", tmp);
