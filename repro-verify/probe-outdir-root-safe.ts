import { mkdtemp, mkdir, writeFile, readdir } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { buildSite } from "../src/build.ts";
const tmp = await mkdtemp(path.join(os.tmpdir(), "blorp-outsame-"));
const projectDir = path.join(tmp, "site");
const contentDir = path.join(projectDir, "content");
await mkdir(contentDir, { recursive: true });
await writeFile(path.join(contentDir, "note.txt"), "gallery");
await writeFile(path.join(projectDir, "keep-me.txt"), "unrelated");
await writeFile(path.join(projectDir, "blorp.config.json"), JSON.stringify({ outDir: ".", contentDir: "content/sub" }));
await mkdir(path.join(contentDir, "sub"), { recursive: true });
console.log("before", (await readdir(projectDir)).sort().join(" | "));
try { await buildSite(projectDir, { quiet: true }); console.log("BUILD OK"); } catch (e) { console.log("ERROR", (e as Error).code, (e as Error).message); }
try { console.log("after project", (await readdir(projectDir)).sort().join(" | ")); } catch (e) { console.log("project gone", (e as Error).code); }
try { console.log("after original content", (await readdir(contentDir)).join(" | ")); } catch (e) { console.log("original content gone", (e as Error).code); }
console.log("tmp", tmp);
