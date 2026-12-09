import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { buildSite } from "../src/build.ts";
for (const dirName of ["index.html", "404.html", "_headers"]) {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "blorp-reserved-"));
  const projectDir = path.join(tmp, "site");
  const contentDir = path.join(projectDir, "content");
  await mkdir(path.join(contentDir, dirName), { recursive: true });
  await writeFile(path.join(contentDir, dirName, "note.txt"), "hello");
  try { await buildSite(projectDir, { quiet: true }); console.log(dirName, "BUILD OK"); }
  catch (e) { console.log(dirName, "BUILD FAILED", (e as Error).code, (e as Error).message); }
}
