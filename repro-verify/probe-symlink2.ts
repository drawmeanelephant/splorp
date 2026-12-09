import { mkdtemp, mkdir, writeFile, symlink, readdir } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { buildSite } from "../src/build.ts";
const tmp = await mkdtemp(path.join(os.tmpdir(), "blorp-loop2-"));
const projectDir = path.join(tmp, "site");
const contentDir = path.join(projectDir, "content");
await mkdir(path.join(contentDir, "real"), { recursive: true });
await writeFile(path.join(contentDir, "real", "a.txt"), "hi");
await symlink(".", path.join(contentDir, "loop"));
const summary = await buildSite(projectDir, { quiet: true });
console.log("summary", JSON.stringify(summary));
const walk = async (d: string, depth: number, out: string[]) => {
  if (out.length > 20) return;
  for (const e of await readdir(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) { out.push(p.slice(projectDir.length + 1)); await walk(p, depth + 1, out); }
    else out.push(p.slice(projectDir.length + 1));
  }
};
const out: string[] = [];
await walk(path.join(projectDir, "dist"), 0, out);
console.log(out.slice(0, 30).join("\n"));
console.log("first entries count sample", out.length);
console.log("tmp", tmp);
