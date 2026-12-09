import { mkdtemp, mkdir, writeFile, symlink } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { buildSite } from "../src/build.ts";
const tmp = await mkdtemp(path.join(os.tmpdir(), "blorp-loop-"));
const projectDir = path.join(tmp, "site");
const contentDir = path.join(projectDir, "content");
await mkdir(path.join(contentDir, "real"), { recursive: true });
await writeFile(path.join(contentDir, "real", "a.txt"), "hi");
await symlink(".", path.join(contentDir, "loop"));
console.log("built at", projectDir);
try { await buildSite(projectDir, { quiet: true }); console.log("BUILD OK"); } catch (e) { console.log("ERR", (e as Error).code, (e as Error).message.slice(0, 300)); }
