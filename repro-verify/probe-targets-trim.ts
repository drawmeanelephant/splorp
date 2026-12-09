import { normalizeTarget } from "../src/worker.ts";
const cases = [" leading.png ", " leading.png", "leading.png ", "  leading.png", "\tleading.png", "trailing.png ", "trailing.png  ", " trailing.png "];
for (const c of cases) console.log(JSON.stringify(c), "=>", JSON.stringify(normalizeTarget(c)));
