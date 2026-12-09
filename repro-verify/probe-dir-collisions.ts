import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { buildSite } from "../src/build.ts";
for (const dirName of ["404.html", "_headers", "_assets", "_thumbs", "_view", "_raw"]) {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "blorp-dircoll-"));
  const projectDir = path.join(tmp, "site");
  const contentDir = path.join(projectDir, "content");
  await mkdir(path.join(contentDir, dirName), { recursive: true });
  await writeFile(path.join(contentDir, dirName, "note.txt"), "hello");
  try { const s = await buildSite(projectDir, { quiet: true }); console.log(JSON.stringify(dirName), "BUILD OK", JSON.stringify(s)); }
  catch (e) { console.log(JSON.stringify(dirName), "ERROR", (e as Error).code, (e as Error).message); }
}
