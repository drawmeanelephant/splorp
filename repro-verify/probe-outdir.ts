import { mkdtemp, mkdir, writeFile, readdir } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { buildSite } from "../src/build.ts";
const tmp = await mkdtemp(path.join(os.tmpdir(), "blorp-outdir-"));
const projectDir = path.join(tmp, "site");
const contentDir = path.join(projectDir, "content");
await mkdir(contentDir, { recursive: true });
await writeFile(path.join(contentDir, "note.txt"), "gallery content");
await writeFile(path.join(projectDir, "keep-me.txt"), "unrelated project file");
await writeFile(path.join(projectDir, "blorp.config.json"), JSON.stringify({ outDir: ".", contentDir: "content" }));
console.log("before", (await readdir(projectDir)).sort().join(" | "));
try { await buildSite(projectDir, { quiet: true }); console.log("BUILD OK"); }
catch (e) { console.log("ERROR", (e as Error).code, (e as Error).message); }
try { console.log("after", (await readdir(projectDir)).sort().join(" | ")); } catch (e) { console.log("project dir gone", (e as Error).code); }
try { console.log("content", (await readdir(contentDir)).join(" | ")); } catch (e) { console.log("content gone", (e as Error).code); }
console.log("tmp", tmp);
