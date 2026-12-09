import { mkdtemp, mkdir, writeFile, readdir, readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { buildSite } from "../src/build.ts";
for (const outDir of ["content", "content/sub", "../outside"]) {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "blorp-outtarget-"));
  const projectDir = path.join(tmp, "site");
  const contentDir = path.join(projectDir, "content");
  await mkdir(path.join(contentDir, "sub"), { recursive: true });
  await writeFile(path.join(contentDir, "keep.txt"), "IRREPLACEABLE CONTENT");
  await writeFile(path.join(projectDir, "blorp.config.json"), JSON.stringify({ contentDir: "content", outDir }));
  try { await buildSite(projectDir, { quiet: true }); console.log("outDir", JSON.stringify(outDir), "BUILD OK"); }
  catch (e) { console.log("outDir", JSON.stringify(outDir), "ERROR", (e as Error).code, (e as Error).message.slice(0, 100)); }
  const exists = async (p: string) => { try { await readdir(p); return true; } catch { return false; } };
  console.log("  projectDir", await exists(projectDir), "contentDir", await exists(contentDir), "keep", await (async () => { try { return await readFile(path.join(contentDir, "keep.txt"), "utf8"); } catch { return "MISSING"; } })());
  console.log("  tmp", tmp);
}
