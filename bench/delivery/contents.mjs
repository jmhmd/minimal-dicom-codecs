// What could a small file with every slice of a stack hold? Bytes per slice against the error on the screen, that is after window and level, at the size
// of the slice. Headers are not counted, because such a file needs them once.
//   node bench/delivery/contents.mjs [NAME SLICE...]     8 slices from each SLICE on; without arguments those of the research, for all three series
// dB alone misleads: at 2 KB a full-size lossy slice has the same as the quarter-size start of the lossless file, but looks smeared. See pictures.mjs.
import { apart, dataSize, decoder, each, encode, enlarge, series, shade, together } from "./common.mjs";

const d = await decoder(), [only, ...from] = process.argv.slice(2);
// Quantiser steps, in the unit of the pixels, for each way to code the slices.
const STEPS = {
  CT: { full: [128, 256, 512, 1024], half: [64, 128, 256, 512], quarter: [32, 64, 128], fullTogether: [128, 256, 512, 1024], halfTogether: [64, 128, 256, 512], quarterTogether: [32, 64], mean: [64, 128, 256] },
  MR: { full: [16, 32, 64, 128], half: [8, 16, 32, 64], quarter: [4, 16, 32], fullTogether: [16, 32, 64, 128], halfTogether: [8, 16, 32, 64], quarterTogether: [4, 8], mean: [16, 32] },
};
const SIZES = ["full", "half", "quarter"];

for (const [name, first] of only ? [[only, from.map(Number)]] : [["ct1mm", [40, 120, 200]], ["ctbody", [20, 60]], ["mr", [60, 140]]]) {
  const s = series(name), steps = STEPS[s.modality], rows = new Map();
  const full = (p, r) => enlarge(p, s.cols >> r, s.rows >> r, s.cols, s.rows, 1 << r);
  const add = (way, bytes, shown, original) => {
    let row = rows.get(way); if (!row) rows.set(way, (row = { bytes: 0, slices: 0, error: s.windows.map(() => 0) }));
    row.bytes += bytes; row.slices++;
    s.windows.forEach(([, c, w], k) => { let e = 0; for (let i = 0; i < original.length; i++) e += (shade(shown[i], c, w) - shade(original[i], c, w)) ** 2; row.error[k] += e / original.length; });
  };
  for (const start of first) {
    const slices = Array.from({ length: 8 }, (_, k) => s.slice(start + k)), at = [slices, [], []];  // at full, half and quarter size
    await each(slices, async (x, k) => {
      const b = await encode(x, s.cols, s.rows, s.coded), ends = d.breakpoints(b), head = b.length - dataSize(b);
      for (const r of [1, 2]) at[r][k] = d.decode(b, { reduce: r }).pixels.slice();
      for (const r of [1, 2, 3, 4]) add(`start of the lossless file, 1/${1 << r} size`, ends[r] - head, full(d.decode(b.subarray(0, ends[r]), { reduce: r }).pixels, r), x);
    });
    for (const [r, size] of SIZES.entries()) {
      const w = s.cols >> r, h = s.rows >> r;
      for (const q of steps[size]) await each(at[r], async (x, k) => { const b = await encode(x, w, h, s.coded, q); add(`one by one, ${size} size, step ${q}`, dataSize(b), full(d.decode(b).pixels, r), slices[k]); });
      for (const q of steps[`${size}Together`]) {
        const coded = await each(together(at[r]), (p) => encode(p, w, h, 16, q)), bytes = coded.reduce((a, b) => a + dataSize(b), 0) / 8;
        apart(coded.map((b) => d.decode(b).pixels.slice())).forEach((x, k) => add(`8 together, ${size} size, step ${q}`, bytes, full(x, r), slices[k]));
      }
    }
    for (const n of [4, 8]) for (const q of steps.mean) for (let g = 0; g < 8; g += n) {
      const mean = Uint16Array.from(slices[0], (_, i) => { let t = 0; for (let k = 0; k < n; k++) t += slices[g + k][i]; return Math.round(t / n); });
      const b = await encode(mean, s.cols, s.rows, s.coded, q), p = d.decode(b).pixels.slice(); for (let k = 0; k < n; k++) add(`mean of ${n} slices, step ${q}`, dataSize(b) / n, p, slices[g + k]);
    }
  }
  console.log(`${name}, ${first.length * 8} slices:  KB per slice, ${s.windows.map(([w]) => `dB in the ${w} window`).join(", ")}`);
  for (const [way, row] of [...rows].sort((a, b) => a[1].bytes / a[1].slices - b[1].bytes / b[1].slices))
    console.log(`${(row.bytes / row.slices / 1024).toFixed(2).padStart(8)}  ${row.error.map((e) => (10 * Math.log10(255 ** 2 / (e / row.slices))).toFixed(1).padStart(5)).join("  ")}   ${way}`);
}
