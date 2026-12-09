import { mkdtemp, mkdir, writeFile, readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { buildSite } from "../src/build.ts";
const invalidUtf8 = Buffer.from([0x66, 0x6f, 0x6f, 0xff, 0xfe, 0x0a, 0x62, 0x61, 0x72]);
for (const [label, file, data] of [["text", "notes.txt", invalidUtf8], ["code", "script.ts", invalidUtf8], ["index", ".index.txt", invalidUtf8], ["image-meta", ".photo.png.txt", invalidUtf8]] as const) {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "blorp-utf8-"));
  const projectDir = path.join(tmp, "site");
  const contentDir = path.join(projectDir, "content");
  await mkdir(contentDir, { recursive: true });
  if (label === "image-meta") {
    await writeFile(path.join(contentDir, "photo.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  }
  await writeFile(path.join(contentDir, file), data);
  try {
    await buildSite(projectDir, { quiet: true });
    const out = label === "index" ? path.join(projectDir, "dist", "index.html")
      : label === "image-meta" ? path.join(projectDir, "dist", "_view", "photo.png.html")
      : path.join(projectDir, "dist", "_view", file + ".html");
    const html = await readFile(out, "utf8");
    console.log(label, "BUILD OK", JSON.stringify(html.match(/<h1>([^<]*)|class="code-block"><code>([^<]*)|class="image-caption">([^<]*)/)?.[0]));
  } catch (e) { console.log(label, "ERROR", (e as Error).code, (e as Error).message); }
}
