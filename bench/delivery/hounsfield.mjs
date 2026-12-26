// How far the HU values of the small version (lossy, full size, 9 KB per slice) are off in soft tissue: single pixels, and means over 16x16 pixels, which
// are 11 mm wide.
//   node bench/delivery/hounsfield.mjs
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { WORK, decoder, pad, series } from "./common.mjs";

const d = await decoder(), { n: slices, cols: N } = series("ct1mm"), B = 16, rms = (sum, n) => Math.sqrt(sum / n);
const read = (kind, i) => d.decode(readFileSync(join(WORK, `coded/${kind}/${pad(i)}.j2c`))).pixels.slice();
let regions = 0, looked = 0, noise = 0, pixel = 0, region = 0, worst = 0, worstPixel = 0;
for (let i = 2; i < slices; i += 6) {
  const a = read("lossless", i), b = read("small", i); looked++;
  for (let y = 0; y + B <= N; y += B) for (let x = 0; x + B <= N; x += B) {
    let sum = 0, off = 0, squares = 0, offSquares = 0, most = 0;
    for (let j = 0; j < B * B; j++) { const k = (y + Math.floor(j / B)) * N + x + (j % B), hu = Math.max(a[k], 0) - 1024, e = b[k] - 1024 - hu; sum += hu; squares += hu * hu; off += e; offSquares += e * e; most = Math.max(most, Math.abs(e)); }
    const mean = sum / B / B, variance = squares / B / B - mean * mean; if (mean < -150 || mean > 200 || variance > 60 * 60) continue;  // only even soft tissue
    regions++; noise += variance; pixel += offSquares; region += (off / B / B) ** 2; worst = Math.max(worst, Math.abs(off / B / B)); worstPixel = Math.max(worstPixel, most);
  }
}
console.log(`${regions} regions in ${looked} slices, with ${rms(noise, regions).toFixed(1)} HU of noise in the image`);
console.log(`single pixels are off by ${rms(pixel, regions * B * B).toFixed(1)} HU rms, at worst ${worstPixel}; means by ${rms(region, regions).toFixed(2)} HU rms, at worst ${worst.toFixed(1)}`);
