// Pictures to judge by eye what an overview file could hold: a cut of one slice as the screen shows it, in build/delivery/pictures.
//   node bench/delivery/pictures.mjs [NAME]     ct1mm, ctbody, mr or mammogram; without NAME all of them
// CT and MR are enlarged to the size of the slice. The mammogram is at the size that fills a screen, at 1:1.
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { KB, MAMMOGRAM, WORK, apart, dataSize, decoder, each, encode, enlarge, series, shade, together, writePng } from "./common.mjs";

const d = await decoder(), dir = join(WORK, "pictures"), only = process.argv[2]; mkdirSync(dir, { recursive: true });
const report = (name, tiles) => { console.log(`${name}.png`); tiles.forEach(([what, bytes], i) => console.log(`  row ${1 + Math.floor(i / 3)}, ${["left", "middle", "right"][i % 3]}: ${what}, ${KB(bytes)} KB`)); };

// The slice, and where the cut begins. `start` is the lossless file up to a size, `alone` a lossy slice, `joint` 8 slices coded together, with sizes as
// how often they are halved, and quantiser steps.
const CUTS = {
  ct1mm: { slice: 42, x: 60, y: 110, tiles: [["start", 0], ["start", 2], ["alone", 0, 512], ["alone", 2, 32], ["joint", 2, 64], ["joint", 1, 128]] },
  ctbody: { slice: 45, x: 80, y: 120, tiles: [["start", 0], ["start", 2], ["alone", 0, 512], ["alone", 2, 32], ["joint", 2, 64], ["joint", 1, 128]] },
  mr: { slice: 100, x: 30, y: 60, tiles: [["start", 0], ["start", 2], ["start", 1], ["joint", 2, 8], ["joint", 1, 16], ["joint", 1, 32]] },
};
for (const [name, cut] of Object.entries(CUTS)) {
  if (only && only !== name) continue;
  const s = series(name), first = cut.slice - (cut.slice % 8), k = cut.slice % 8, [, centre, width] = s.windows[0], size = (r) => ["full size", "half size", "quarter size"][r];
  const files = await each([0, 1, 2, 3, 4, 5, 6, 7], (i) => encode(s.slice(first + i), s.cols, s.rows, s.coded)), ends = d.breakpoints(files[k]);
  const at = [0, 1, 2].map((r) => files.map((b) => d.decode(b, { reduce: r }).pixels.slice())), full = (p, r) => enlarge(p, s.cols >> r, s.rows >> r, s.cols, s.rows, 1 << r);
  const make = {
    start: (r) => [r ? `start of the lossless file, ${size(r)}` : "lossless", r ? ends[r] : files[k].length, full(at[r][k], r)],
    async alone(r, step) { const b = await encode(at[r][k], s.cols >> r, s.rows >> r, s.coded, step); return [`lossy, ${size(r)}, step ${step}`, dataSize(b), full(d.decode(b).pixels, r)]; },
    async joint(r, step) {
      const coded = await each(together(at[r]), (p) => encode(p, s.cols >> r, s.rows >> r, 16, step));
      return [`8 together, ${size(r)}, step ${step}`, coded.reduce((a, b) => a + dataSize(b), 0) / 8, full(apart(coded.map((b) => d.decode(b).pixels.slice()))[k], r)];
    },
  };
  const tiles = []; for (const [how, ...rest] of cut.tiles) tiles.push(await make[how](...rest));
  writePng(join(dir, `${name}.png`), tiles.map(([, , p]) => (x, y) => shade(p[(y + cut.y) * s.cols + x + cut.x], centre, width))); report(name, tiles);
}

if (!only || only === "mammogram") {
  const W = 330, H = 270, file = readFileSync(MAMMOGRAM), { width, height, bits, pixels } = d.decode(file, { reduce: 2 }), whole = pixels.slice();
  // The cut with the most to see: where the values vary most, inside the breast.
  const middle = Float64Array.from(whole).sort()[Math.floor(whole.length * 0.6)]; let best = -1, X = 0, Y = 0;
  for (let y = 0; y + H <= height; y += 30) for (let x = 0; x + W <= width; x += 30) {
    let n = 0, sum = 0, squares = 0; for (let j = 0; j < H; j += 6) for (let i = 0; i < W; i += 6) { const v = whole[(y + j) * width + x + i]; n++; sum += v; squares += v * v; }
    const spread = sum / n > middle ? Math.sqrt(squares / n - (sum / n) ** 2) : 0; if (spread > best) [best, X, Y] = [spread, x, y];
  }
  const cut = Float64Array.from({ length: W * H }, (_, i) => whole[(Y + Math.floor(i / W)) * width + X + (i % W)]).sort(), low = cut[Math.floor(cut.length * 0.01)], high = cut[Math.floor(cut.length * 0.995)];
  const tiles = [[`start of the lossless file, ${width}x${height}`, d.breakpoints(file)[2], whole]];
  for (const step of [32, 64]) { const b = await encode(whole, width, height, bits, step); tiles.push([`lossy, ${width}x${height}, step ${step}`, b.length, d.decode(b).pixels.slice()]); }
  writePng(join(dir, "mammogram.png"), tiles.map(([, , p]) => (x, y) => shade(p[(Y + y) * width + X + x], (low + high) / 2, high - low))); report("mammogram", tiles);
}
