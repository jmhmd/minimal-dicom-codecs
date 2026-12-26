// How many bytes each size of a frame takes, how long it takes to decode, and how much of the file the decoder needs before it knows all offsets.
//   node bench/delivery/offsets.mjs [FILE.j2c...]     without FILE: a CT slice, lossless and lossy, an MR slice and a mammogram
import { readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { KB, MAMMOGRAM, WORK, decoder, encode, series } from "./common.mjs";

const d = await decoder(), files = process.argv.slice(2).map((f) => [basename(f), readFileSync(f)]);
if (!files.length) {
  const coded = (f) => readFileSync(join(WORK, "coded", f)), mr = series("mr");
  files.push(["CT, lossless", coded("lossless/120.j2c")], ["CT, small version", coded("small/120.j2c")], ["MR, lossless", await encode(mr.raw(100), mr.cols, mr.rows, mr.stored)], ["mammogram", readFileSync(MAMMOGRAM)]);
}
for (const [name, bytes] of files) {
  const ends = d.breakpoints(bytes); let known;
  for (let n = 40; n <= 4096 && !known; n += 8) try { const e = d.breakpoints(bytes.subarray(0, n)); if (ends.every((x, i) => x === e[i])) known = n; } catch { /* the header is not complete yet */ }
  const at = bytes.subarray(0, 400).indexOf(Buffer.from([0xff, 0x55]));
  console.log(`${name}, ${KB(bytes.length)} KB: ${at > 0 ? "with" : "no"} TLM marker, all offsets known after ${known ?? "more than 4096"} bytes`);
  for (let reduce = ends.length - 1; reduce >= 0; reduce--) {
    const part = bytes.subarray(0, ends[reduce]), rounds = bytes.length > 1e6 ? 8 : 60; let r;
    for (let i = 0; i < rounds / 2; i++) r = d.decode(part, { reduce });
    const t = performance.now(); for (let i = 0; i < rounds; i++) d.decode(part, { reduce });
    console.log(`  ${`${r.width}x${r.height}`.padEnd(10)} ${KB(ends[reduce]).padStart(8)} KB  ${((performance.now() - t) / rounds).toFixed(2).padStart(6)} ms`);
  }
}
