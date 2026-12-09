const cmp = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" }).compare;
const pairs = [["a&b.png","ab.png"],["café.png","cafe.png"],["A.png","a.png"],["a b.png","ab.png"],["a-b.png","ab.png"],["file2.png","file10.png"],["x1.png","x01.png"],["😀.png","a.png"],["ä.png","z.png"],["a.png","B.png"],["2.png","١.png"]];
for (const [a,b] of pairs) console.log(JSON.stringify(a), "vs", JSON.stringify(b), "=>", cmp(a,b));
const files = ["a&b.png","ab.png","a-b.png","a b.png","A.png","a.png","café.png","cafe.png","file10.png","file2.png","😀.png","ä.png","z.png"];
console.log("sorted", [...files].sort(cmp).join(" | "));
console.log("reverse-input sorted", [...files].reverse().sort(cmp).join(" | "));
