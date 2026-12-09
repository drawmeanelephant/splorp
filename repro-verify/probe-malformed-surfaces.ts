import { mkdtemp, mkdir, writeFile, readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { buildSite } from "../src/build.ts";
const tmp = await mkdtemp(path.join(os.tmpdir(), "blorp-malformed-"));
const projectDir = path.join(tmp, "site");
const contentDir = path.join(projectDir, "content");
await mkdir(contentDir, { recursive: true });
await writeFile(path.join(contentDir, ".index.txt"), "\n\n\n");
await writeFile(path.join(contentDir, "empty.txt"), "");
await writeFile(path.join(contentDir, "onlynewline.txt"), "\n");
await writeFile(path.join(contentDir, "crlf.txt"), "Title\r\nBody\r\n");
await writeFile(path.join(contentDir, "cr.txt"), "Title\rBody\r");
await buildSite(projectDir, { quiet: true });
const root = await readFile(path.join(projectDir, "dist", "index.html"), "utf8");
console.log("root heading", JSON.stringify(root.match(/<h1>([^<]*)<\/h1>/)?.[1]), "note", JSON.stringify(root.match(/<pre class="dir-note">([^<]*)/)));
for (const f of ["empty.txt", "onlynewline.txt", "crlf.txt", "cr.txt"]) {
  const html = await readFile(path.join(projectDir, "dist", "_view", f + ".html"), "utf8");
  const content = html.match(/<pre class="code-block"><code>([\s\S]*?)<\/code><\/pre>/)?.[1];
  console.log(f, "content", JSON.stringify(content));
}
console.log("tmp", tmp);
