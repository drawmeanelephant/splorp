import { mkdtemp, mkdir, writeFile, readdir } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { scanTree } from "../src/files.ts";
const tmp = await mkdtemp(path.join(os.tmpdir(), "blorp-sort-ties-"));
const sets = [
  ["x1.png", "x01.png", "file2.png", "file02.png", "café.png", "cafe.png", "resume.png", "résumé.png"],
  ["file02.png", "resume.png", "x01.png", "cafe.png", "file2.png", "café.png", "x1.png", "résumé.png"],
];
for (let i = 0; i < sets.length; i++) {
  const d = path.join(tmp, `d${i}`);
  await mkdir(d);
  for (const n of sets[i]) await writeFile(path.join(d, n), "1");
  const tree = await scanTree(d);
  console.log(`dir ${i} readdir:`, (await readdir(d)).join(" | "));
  console.log(`dir ${i} scanned:`, tree.images.map((f) => f.name).join(" | "));
}
const cmp = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" }).compare;
const input = sets[0];
console.log("sort input order: ", [...input].sort(cmp).join(" | "));
console.log("sort rotated order:", [...input.slice(2), ...input.slice(0, 2)].sort(cmp).join(" | "));
console.log("tie cmp:", ["x1.png","x01.png","file2.png","file02.png","café.png","cafe.png","resume.png","résumé.png"].map((n,i,a)=> i%2===0 ? `${a[i]} vs ${a[i+1]} = ${cmp(a[i],a[i+1])}` : null).filter(Boolean).join("; "));
console.log("tmp", tmp);
