const cmp = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" }).compare;
const groups = [
  ["resume.png", "résumé.png"],
  ["cafe.png", "café.png"],
  ["file2.png", "file02.png"],
  ["A.png", "a.png"],
];
for (const [x, y] of groups) {
  console.log(`${x} vs ${y}: cmp=${cmp(x, y)}, cmp reverse=${cmp(y, x)}`);
  for (const input of [[x,y],[y,x]]) console.log("  sort", JSON.stringify(input), "=>", JSON.stringify([...input].sort(cmp)));
}
const input = groups.flat();
console.log("all input", input.join(" | "));
console.log("all sorted", [...input].sort(cmp).join(" | "));
