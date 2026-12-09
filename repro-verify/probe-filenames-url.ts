import { mkdtemp, mkdir, writeFile, readFile, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { buildSite } from "../src/build.ts";
const tmp = await mkdtemp(path.join(os.tmpdir(), "blorp-url-"));
const projectDir = path.join(tmp, "site");
const contentDir = path.join(projectDir, "content");
await mkdir(contentDir, { recursive: true });
const names = ["100% real.txt", "hash#fragment.txt", "question?query.txt", "both?and#.txt", "emoji-😀.txt", "semi;colon.txt", "colon:at@&.txt", "comma,plus+.txt", "slash name .txt", "amp&amp;.txt", "percent%2Fencoded.txt"];
for (const n of names) await writeFile(path.join(contentDir, n), "CONTENT OF " + n);
await buildSite(projectDir, { quiet: true });
const html = await readFile(path.join(projectDir, "dist", "index.html"), "utf8");
const hrefs = [...html.matchAll(/href="([^"]+)"/g)].map(m => m[1]);
for (const url of hrefs) {
  if (!url.startsWith("/_view/")) continue;
  const resolvedPath = path.join(projectDir, "dist", decodeURIComponent(url));
  let ok = true; try { await stat(resolvedPath); } catch { ok = false; }
  const rawUrl = "/_raw/" + url.slice("/_view/".length).replace(/\.html$/, "");
  const rawPath = path.join(projectDir, "dist", decodeURIComponent(rawUrl));
  let rawOk = true; try { await stat(rawPath); } catch { rawOk = false; }
  console.log(ok && rawOk ? "OK" : "BROKEN", JSON.stringify(url), "view", ok, "raw", rawOk, "=>", decodeURIComponent(rawUrl));
}
console.log("tmp", tmp);
