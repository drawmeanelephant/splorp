import { mock } from "bun:test";
import * as realFs from "node:fs/promises";
import path from "node:path";
const tmp = await realFs.mkdtemp(path.join((await import("node:os")).tmpdir(), "blorp-sortmock-"));
const names = ["resume.png", "résumé.png", "café.png", "cafe.png", "A.png", "a.png", "file2.png", "file02.png"];
for (const n of names) await realFs.writeFile(path.join(tmp, n), "x");
async function scanWith(order: string[]) {
  mock.module("node:fs/promises", () => ({
    ...realFs,
    readdir: async (dir: string, opts?: any) => {
      if (dir === tmp) {
        return order.map((name) => ({ name, isDirectory: () => false, isFile: () => true }));
      }
      return realFs.readdir(dir, opts);
    },
  }));
  const mod = await import(`../src/files.ts?order=${Math.random()}`);
  return (await mod.scanTree(tmp)).images.map((i: any) => i.name);
}
console.log("order A input ", names.join(" | "));
console.log("order A scanned", (await scanWith(names)).join(" | "));
const reversed = [...names].reverse();
console.log("order B input ", reversed.join(" | "));
console.log("order B scanned", (await scanWith(reversed)).join(" | "));
console.log("tmp", tmp);
