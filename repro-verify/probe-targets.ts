import { normalizeTarget } from "../src/worker.ts";
const cases = [" foo.png", "foo.png ", "foo..png", "my..file.txt", "a\\b.png", "a\tb.png", "a\nb.png", "/album/01.png", "  .index", "x".repeat(256), "x".repeat(257)];
for (const c of cases) console.log(JSON.stringify(c), "->", JSON.stringify(normalizeTarget(c)));
