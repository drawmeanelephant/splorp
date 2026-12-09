import { parseRangeHeader } from "../src/range.ts";
type Ref = { kind: "range"; start: number; end: number } | { kind: "unsatisfiable" } | { kind: "invalid" };
function reference(header: string, size: number): Ref {
  const m = /^bytes=(.*)$/.exec(header.trim());
  if (!m) return { kind: "invalid" };
  const spec = m[1];
  if (spec.includes(",")) return { kind: "invalid" };
  const dm = /^(\d*)-(\d*)$/.exec(spec);
  if (!dm) return { kind: "invalid" };
  const [, s, e] = dm;
  if (s === "" && e === "") return { kind: "invalid" };
  if (s === "") {
    const suffix = Number(e);
    if (suffix === 0) return { kind: "invalid" };
    if (size === 0) return { kind: "unsatisfiable" };
    const len = Math.min(suffix, size);
    return { kind: "range", start: size - len, end: size - 1 };
  }
  const start = Number(s);
  if (!Number.isSafeInteger(start)) return { kind: "unsatisfiable" };
  if (start >= size) return { kind: "unsatisfiable" };
  if (e === "") return { kind: "range", start, end: size - 1 };
  let end = Number(e);
  if (!Number.isSafeInteger(end)) end = size - 1;
  if (end < start) return { kind: "unsatisfiable" };
  return { kind: "range", start, end: Math.min(end, size - 1) };
}
const atoms = ["", "0", "1", "2", "9", "10", "99", "100", "999", "999999999999999999999", "0005", " 1", "1 ", "+1", "-1", "1.0", "0x10", "١"];
let mismatches = 0;
for (const size of [0, 1, 2, 10, 100]) {
  for (const a of atoms) for (const b of atoms) {
    for (const header of [`bytes=${a}-${b}`, `bytes=${a}-${b} `, ` ${`bytes=${a}-${b}`}`, `Bytes=${a}-${b}`, `bytes =${a}-${b}`, `bytes=${a}-${b},${a}-${b}`]) {
      const got = parseRangeHeader(header, size);
      const want = reference(header, size);
      const same = got.kind === want.kind && (got.kind !== "range" || (want.kind === "range" && got.start === want.start && got.end === want.end));
      if (!same) { console.log("MISMATCH", JSON.stringify(header), "size", size, "got", JSON.stringify(got), "ref", JSON.stringify(want)); if (++mismatches >= 15) process.exit(0); }
    }
  }
}
console.log("mismatches", mismatches);
