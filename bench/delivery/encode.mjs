// Codes what the browser tests load, from the chest CT, into build/delivery/coded. setup.sh runs it.
//   lossless/000.j2c   as an archive has it: RPCL, a tile-part for each size, their lengths in the header
//   small/000.j2c      lossy at full size, with a quantiser step of 128 HU
//   overview.json      quarter size, lossy: `one` has every slice alone, `eight` has 8 neighbours together
// A file of `overview` keeps the header that all its pictures share once, and each picture from its first SOT marker on.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { KB, WORK, apart, decoder, each, encode, pad, series, together } from "./common.mjs";

const ct = series("ct1mm"), all = Array.from({ length: ct.n }, (_, i) => i), dir = (d) => join(WORK, "coded", d), d = await decoder();
for (const x of ["lossless", "small"]) mkdirSync(dir(x), { recursive: true });
const mean = (l) => l.reduce((a, b) => a + b, 0) / l.length;

const lossless = await each(all, async (i) => { const b = await encode(ct.raw(i), ct.cols, ct.rows, 16); writeFileSync(dir(`lossless/${pad(i)}.j2c`), b); return b; });
const small = await each(all, async (i) => { const b = await encode(ct.slice(i), ct.cols, ct.rows, ct.coded, 128); writeFileSync(dir(`small/${pad(i)}.j2c`), b); return b; });
console.log(`lossless ${KB(mean(lossless.map((b) => b.length)))} KB per slice, small ${KB(mean(small.map((b) => b.length)))} KB`);

const W = ct.cols / 4, H = ct.rows / 4, quarter = lossless.map((b) => Uint16Array.from(d.decode(b, { reduce: 2 }).pixels, (v) => Math.max(v, 0)));
const SOT = Buffer.from([0xff, 0x90]);
function pack(pictures) {
  const at = (b) => b.indexOf(SOT), head = pictures[0].subarray(0, at(pictures[0]));
  for (const b of pictures) if (!b.subarray(0, at(b)).equals(head)) throw new Error("headers differ");
  return { head, body: pictures.map((b) => b.subarray(at(b))) };
}
const one = pack(await each(quarter, (p) => encode(p, W, H, ct.coded, 32)));
const groups = Array.from({ length: Math.floor(ct.n / 8) }, (_, g) => together(quarter.slice(8 * g, 8 * g + 8)));
const eight = pack(await each(groups.flat(), (p) => encode(p, W, H, 16, 64)));

// How far they are off, in HU, against the quarter-size pictures of the lossless slices.
const picture = (file, i) => d.decode(Buffer.concat([file.head, file.body[i]])).pixels.slice(), off = [0, 0]; let n = 0;
for (const g of [3, 14, 25]) apart([0, 1, 2, 3, 4, 5, 6, 7].map((k) => picture(eight, 8 * g + k))).forEach((p, k) => {
  const i = 8 * g + k, alone = picture(one, i); n += p.length;
  quarter[i].forEach((v, j) => { off[0] += (alone[j] - v) ** 2; off[1] += (p[j] - v) ** 2; });
});
const perSlice = (file, count) => file.body.reduce((a, b) => a + b.length, 0) / count, starts = lossless.map((b) => { const ends = d.breakpoints(b); return [ends[2], ends[1]]; });
console.log(`quarter size: start of the lossless file ${KB(mean(starts.map((s) => s[0])))} KB per slice`);
console.log(`  one by one ${KB(perSlice(one, ct.n))} KB, off by ${Math.sqrt(off[0] / n).toFixed(1)} HU rms | 8 together ${KB(perSlice(eight, 8 * groups.length))} KB, off by ${Math.sqrt(off[1] / n).toFixed(1)} HU rms`);
const text = (file) => ({ head: file.head.toString("base64"), body: file.body.map((b) => b.toString("base64")) });
writeFileSync(dir("overview.json"), JSON.stringify({ starts, one: text(one), eight: text(eight) }));
