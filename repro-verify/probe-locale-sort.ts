import { scanTree } from "../src/files.ts";
import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
const tmp = await mkdtemp(path.join(os.tmpdir(), "blorp-locale-"));
for (const n of ["ä.png", "z.png", "a.png", "ö.png", "å.png", "A.png", "é.png", "e.png"]) await writeFile(path.join(tmp, n), "x");
const tree = await scanTree(tmp);
console.log("default locale", new Intl.Collator(undefined, { numeric: true, sensitivity: "base" }).resolvedOptions().locale);
console.log("order", tree.images.map(i => i.name).join(" | "));
for (const loc of ["en-US", "de-DE", "sv-SE", "fi-FI"]) {
  const cmp = new Intl.Collator(loc, { numeric: true, sensitivity: "base" }).compare;
  console.log(loc, [...tree.images.map(i => i.name)].sort(cmp).join(" | "));
}
console.log("tmp", tmp);
