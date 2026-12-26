// What the scripts in this folder share: paths, this decoder, OpenJPH's encoder, the transform over 8 slices, and pictures to look at.
import { execFile } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import zlib from "node:zlib";
import { createDecoder } from "../../web/htj2k.mjs";

export const HERE = dirname(fileURLToPath(import.meta.url)), ROOT = join(HERE, "../.."), WORK = join(ROOT, "build/delivery");
export const DECODER = { js: join(ROOT, "web/htj2k.mjs"), wasm: join(ROOT, "build/dist/htj2k.wasm") };
export const MAMMOGRAM = join(ROOT, ".tools/refs/openjphjs/test/fixtures/j2c/MG1.j2c");
const COMPRESS = join(ROOT, ".tools/ojph-dump-src/b/src/apps/ojph_compress/ojph_compress"), run = promisify(execFile);

export const pad = (i) => String(i).padStart(3, "0"), KB = (bytes) => (bytes / 1024).toFixed(1);
export const decoder = () => createDecoder(readFileSync(DECODER.wasm));

/** Works on all items, four at a time, and keeps their order. */
export async function each(items, work, lanes = 4) {
  const out = []; let next = 0;
  await Promise.all(Array.from({ length: lanes }, async () => { while (next < items.length) { const i = next++; out[i] = await work(items[i], i); } }));
  return out;
}

/** A series that setup.sh has fetched. `raw(i)` is a slice as stored, `slice(i)` the same as unsigned values: from -1024 HU up for CT. */
export function series(name) {
  const s = JSON.parse(readFileSync(join(WORK, `frames/${name}.json`))), floor = s.modality === "CT" ? -1024 : 0;
  const raw = (i) => { const b = new Uint8Array(readFileSync(join(WORK, `frames/${name}/${pad(i)}.raw`))); return s.signed ? new Int16Array(b.buffer) : new Uint16Array(b.buffer); };
  // Windows that a reader would use, in values of `slice`: centre and width.
  const windows = floor ? [["soft", 40 - floor, 400], ["lung", -600 - floor, 1500]] : [["MR", 105, 276]];
  return { ...s, name, windows, coded: floor ? 13 : 12, raw, slice: (i) => Uint16Array.from(raw(i), (v) => Math.max(v * s.slope + s.intercept, floor) - floor) };
}

/** HTJ2K in RPCL order. Without `step` it is lossless, with a tile-part for each size and their lengths in the header (TLM). */
export async function encode(pixels, width, height, bits, step = 0) {
  const dir = mkdtempSync(join(tmpdir(), "delivery-")), signed = pixels instanceof Int16Array;
  try {
    writeFileSync(join(dir, "a.raw"), new Uint8Array(pixels.buffer, pixels.byteOffset, pixels.byteLength));
    const how = step ? ["-reversible", "false", "-qstep", String(step / 2 ** bits)] : ["-reversible", "true", "-tileparts", "R", "-tlm_marker", "true"];
    await run(COMPRESS, ["-i", join(dir, "a.raw"), "-o", join(dir, "a.j2c"), "-prog_order", "RPCL", "-dims", `{${width},${height}}`, "-num_comps", "1",
      "-signed", String(signed), "-bit_depth", String(bits), "-downsamp", "{1,1}", ...how]);
    return readFileSync(join(dir, "a.j2c"));
  } finally { rmSync(dir, { recursive: true }); }
}
/** The coded data without its headers, which a file with many equal pictures needs only once. */
export const dataSize = (bytes) => bytes.length - bytes.indexOf(Buffer.from([0xff, 0x93])) - 2;

/** An orthonormal Haar transform over 8 slices: their mean (times √8), then 1, 2 and 4 differences, from coarse to fine. */
export function together(slices) {
  let a = slices.map((s) => Float32Array.from(s)); const differences = [], mix = (x, y, sign) => x.map((v, i) => (v + sign * y[i]) * Math.SQRT1_2);
  while (a.length > 1) {
    const pairs = Array.from({ length: a.length / 2 }, (_, i) => [a[2 * i], a[2 * i + 1]]);
    differences.unshift(...pairs.map(([x, y]) => mix(x, y, -1)));
    a = pairs.map(([x, y]) => mix(x, y, 1));
  }
  return [a[0], ...differences].map((p) => Int16Array.from(p, (v) => Math.round(v)));
}
/** The way back. */
export function apart(planes) {
  let slices = [planes[0]], next = 1;
  while (slices.length < 8) slices = slices.flatMap((mean) => {
    const difference = planes[next++];
    return [1, -1].map((sign) => Float32Array.from(mean, (v, i) => (v + sign * difference[i]) * Math.SQRT1_2));
  });
  return slices;
}

/** Enlarges `factor` times with Catmull-Rom. Sample k of a frame that was halved sits at k * factor of the full one, not in the middle of its block. */
export function enlarge(p, w, h, W, H, factor) {
  if (factor === 1) return Float32Array.from(p);
  const weights = (n, N) => Array.from({ length: N }, (_, X) => {
    const x = X / factor, i = Math.floor(x), t = x - i, at = (k) => Math.min(n - 1, Math.max(0, i + k));
    return [at(-1), at(0), at(1), at(2), (((-t + 2) * t - 1) * t) / 2, ((3 * t - 5) * t * t + 2) / 2, (((-3 * t + 4) * t + 1) * t) / 2, ((t - 1) * t * t) / 2];
  });
  const X = weights(w, W), Y = weights(h, H), rows = new Float32Array(W * h), out = new Float32Array(W * H);
  for (let y = 0; y < h; y++) for (let x = 0; x < W; x++) { const [a, b, c, d, A, B, C, D] = X[x], r = y * w; rows[y * W + x] = p[r + a] * A + p[r + b] * B + p[r + c] * C + p[r + d] * D; }
  for (let y = 0; y < H; y++) { const [a, b, c, d, A, B, C, D] = Y[y]; for (let x = 0; x < W; x++) out[y * W + x] = rows[a * W + x] * A + rows[b * W + x] * B + rows[c * W + x] * C + rows[d * W + x] * D; }
  return out;
}

/** What the screen shows of a value after window and level: 0 to 255. */
export const shade = (v, centre, width) => Math.min(255, Math.max(0, Math.round(((v - centre) / width + 0.5) * 255)));

/** Cuts of the same place, three in a row, as a grey PNG. `tiles` are functions that give the grey of (x, y). */
export function writePng(file, tiles, W = 330, H = 270, gap = 6) {
  const width = 3 * W + 2 * gap, height = Math.ceil(tiles.length / 3) * (H + gap) - gap, rows = Buffer.alloc((width + 1) * height);
  tiles.forEach((grey, n) => { const left = (n % 3) * (W + gap), top = Math.floor(n / 3) * (H + gap); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) rows[(top + y) * (width + 1) + 1 + left + x] = grey(x, y); });
  const part = (name, data) => { const length = Buffer.alloc(4), crc = Buffer.alloc(4), body = Buffer.concat([Buffer.from(name), data]); length.writeUInt32BE(data.length); crc.writeUInt32BE(zlib.crc32(body)); return Buffer.concat([length, body, crc]); };
  const head = Buffer.alloc(13); head.writeUInt32BE(width, 0); head.writeUInt32BE(height, 4); head[8] = 8;
  writeFileSync(file, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), part("IHDR", head), part("IDAT", zlib.deflateSync(rows)), part("IEND", Buffer.alloc(0))]));
}
