import { mkdtemp, mkdir, writeFile, symlink } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { buildSite } from "../src/build.ts";
const tmp = await mkdtemp(path.join(os.tmpdir(), "blorp-loopfail-"));
const projectDir = path.join(tmp, "site");
const contentDir = path.join(projectDir, "content");
await mkdir(contentDir, { recursive: true });
await writeFile(path.join(contentDir, "note.txt"), "hello");
await symlink(".", path.join(contentDir, "l"));
console.log("content", ["note.txt", "l -> . (symlink to content root)"]);
try {
  const summary = await buildSite(projectDir, { quiet: true });
  console.log("BUILD OK", JSON.stringify(summary));
} catch (e) {
  const err = e as NodeJS.ErrnoException;
  console.log("BUILD FAILED", err.code, err.message);
}
console.log("tmp", tmp);
