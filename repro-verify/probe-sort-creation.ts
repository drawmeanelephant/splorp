import { mkdtemp, mkdir, writeFile, readdir } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { scanTree } from "../src/files.ts";
const tmp = await mkdtemp(path.join(os.tmpdir(), "blorp-sortcreate-"));
const orders = [
  ["resume.png", "résumé.png", "cafe.png", "café.png", "file2.png", "file02.png"],
  ["file02.png", "file2.png", "café.png", "cafe.png", "résumé.png", "resume.png"],
];
for (let i = 0; i < orders.length; i++) {
  const d = path.join(tmp, `d${i}`);
  await mkdir(d);
  for (const n of orders[i]) await writeFile(path.join(d, n), "x");
  console.log(`dir${i} creation:`, orders[i].join(" | "));
  console.log(`dir${i} readdir :`, (await readdir(d)).join(" | "));
  console.log(`dir${i} ls -U   :`, execFileSync("ls", ["-U", d], { encoding: "utf8" }).trim().split("\n").join(" | "));
  console.log(`dir${i} scanned :`, (await scanTree(d)).images.map(f => f.name).join(" | "));
}
console.log("tmp", tmp);
