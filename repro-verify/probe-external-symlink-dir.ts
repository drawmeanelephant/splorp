import { mkdtemp, mkdir, writeFile, symlink, readdir } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { buildSite } from "../src/build.ts";
const tmp = await mkdtemp(path.join(os.tmpdir(), "blorp-extdir-"));
const projectDir = path.join(tmp, "site");
const contentDir = path.join(projectDir, "content");
const outside = path.join(tmp, "outside");
await mkdir(contentDir, { recursive: true });
await mkdir(outside, { recursive: true });
await writeFile(path.join(outside, "secret.txt"), "OUTSIDE DIRECTORY SECRET");
await symlink(outside, path.join(contentDir, "linked"));
const summary = await buildSite(projectDir, { quiet: true });
console.log("summary", JSON.stringify(summary));
console.log("dist", (await readdir(path.join(projectDir, "dist"))).join(" | "));
try { console.log("copied", await readdir(path.join(projectDir, "dist", "_raw", "linked"))); } catch (e) { console.log("linked not copied", (e as Error).code); }
console.log("tmp", tmp);
