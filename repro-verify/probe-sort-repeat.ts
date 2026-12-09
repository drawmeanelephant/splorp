import { mkdtemp, mkdir, writeFile, readdir } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { scanTree } from "../src/files.ts";
const tmp = await mkdtemp(path.join(os.tmpdir(), "blorp-sort-repeat-"));
const names = ["x1.png", "x01.png", "file2.png", "file02.png", "cafe.png", "café.png", "resume.png", "résumé.png", "a b.png", "ab.png", "a-b.png", "a.png", "a..png", "a_.png"];
const orders = new Map<string, number>();
const scanOrders = new Map<string, number>();
for (let i = 0; i < 40; i++) {
  const d = path.join(tmp, `d${i}`);
  await mkdir(d);
  const input = [...names].sort(() => Math.random() - 0.5);
  for (const n of input) await writeFile(path.join(d, n), "1");
  const rd = (await readdir(d)).join("|");
  const scanned = (await scanTree(d)).images.map((f) => f.name).join("|");
  orders.set(rd, (orders.get(rd) || 0) + 1);
  scanOrders.set(scanned, (scanOrders.get(scanned) || 0) + 1);
}
console.log("distinct readdir orders", orders.size);
for (const [order, count] of orders) console.log("readdir", count, order);
console.log("distinct scanned orders", scanOrders.size);
for (const [order, count] of scanOrders) console.log("scanned", count, order);
console.log("tmp", tmp);
