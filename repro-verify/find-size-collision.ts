import sharp from "sharp";
const bySize = new Map<number, { w: number; h: number; color: [number, number, number] }>();
for (let w = 1; w <= 80; w++) {
  for (const h of [w, w + 1, Math.max(1, w - 1)]) {
    const color: [number, number, number] = [0, 0, 0];
    const buf = await sharp({ create: { width: w, height: h, channels: 3, background: { r: color[0], g: color[1], b: color[2] } } }).png().toBuffer();
    const prior = bySize.get(buf.length);
    if (prior && (prior.w !== w || prior.h !== h)) {
      console.log("COLLISION", JSON.stringify(prior), "and", JSON.stringify({ w, h, color }), "bytes", buf.length);
      const a = await sharp({ create: { width: prior.w, height: prior.h, channels: 3, background: { r: 0, g: 0, b: 0 } } }).png().toBuffer();
      const b = await sharp({ create: { width: w, height: h, channels: 3, background: { r: 0, g: 0, b: 0 } } }).png().toBuffer();
      await Bun.write(new URL("./collision-a.png", import.meta.url), a);
      await Bun.write(new URL("./collision-b.png", import.meta.url), b);
      process.exit(0);
    }
    bySize.set(buf.length, { w, h, color });
  }
}
console.log("no collision");
