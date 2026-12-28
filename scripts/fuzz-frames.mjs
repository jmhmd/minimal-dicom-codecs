// Random images, coded by OpenJPH with random options, then decoded by the module that ships and by OpenJPH.
//   node scripts/fuzz-frames.mjs [COUNT] [SEED]
// Lossless frames must equal the original, unless OpenJPH's decoder also says that the encoder spoilt them. Lossy ones may differ
// from OpenJPH's by 1. The shipped module decodes each frame three times: as an application does, in one call, and in stripes of
// random height, the last two with exact-size memory full of rubbish.
// Then comes every smaller size, from just the bytes that it needs. A lossless one must equal what the forward transform, done here
// on the original as the standard defines it, leaves in its lowest band; a lossy one is compared with OpenJPH's.
// The native build has to agree with OpenJPH on the same frames, at every size.
// One frame of sixteen has more than 16 bits per sample. In one of eight the second and third component have half the width, half the height or
// both. Where three components come without a colour transform, they are also decoded as if they were YCbCr, to RGB.
import { execFile, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { bare, blood, compare, openjph, typeOf } from "../bench/frame.mjs";

const run = promisify(execFile), COMPRESS = ".tools/ojph-dump-src/b/src/apps/ojph_compress/ojph_compress";

function generator(seed) {
  let s = (Math.imul(seed, 2654435761) + 12345) >>> 0;
  const next = () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), s | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return (t ^ (t >>> 14)) >>> 0; };
  const below = (n) => Math.floor((next() / 4294967296) * n), pick = (l) => l[below(l.length)];
  return { below, pick, chance: (p) => next() < p * 4294967296 };
}

// Kinds of content, chosen for what they do to the size of coefficients: samples of 16 bits have to be widened on the way in some.
const KINDS = {
  smooth: (r, max) => { const a = r.below(97) / 700, b = r.below(89) / 900, m = max * (r.below(100) / 100), k = (max / 4) * (r.below(100) / 100); return (x, y) => m + k * (Math.sin(x * a) + Math.cos(y * b)) + r.below(4); },
  noise: (r, max) => () => r.below(max + 1),
  faint: (r, max) => { const m = r.below(max + 1), k = 1 + r.below(40); return () => m + r.below(k); },
  flat: (r, max) => { const m = r.pick([0, max, r.below(max + 1)]); return () => m; },
  spikes: (r, max) => { const m = r.below(max + 1); return () => (r.chance(0.01) ? r.pick([0, max]) : m); },
  extremes: (r, max) => { const p = 1 + r.below(9); return (x, y) => ((Math.floor(x / p) + Math.floor(y / p)) & 1 ? max : 0); },
  // Quiet at the top, loud further down: sixteen bits stop being enough in the middle of the frame.
  late: (r, max) => { const from = r.below(300), m = r.below(max + 1); return (x, y) => (y < from ? m + r.below(3) : r.below(max + 1)); },
  // A ramp, and on it stripes across, down or both ways: every band by itself, and their sum, come near what 16 bits hold.
  limits: (r, max) => {
    const [a, b] = [r.pick([0, max, r.below(max + 1)]), r.pick([0, max, r.below(max + 1)])], [across, down, both] = [0, 0, 0].map(() => (r.chance(0.5) ? 0 : (r.pick([1, 2, 4]) * r.below(max + 1)) / 8)), n = 20 + r.below(200);
    return (x, y) => a + (b - a) * Math.min(1, x / n) + (x & 1) * across + (y & 1) * down + (x & y & 1) * both;
  },
  corner: (r, max) => { const x0 = r.below(200), y0 = r.below(200); return (x, y) => (x > x0 && y > y0 ? r.below(max + 1) : 0); },
};

// The encoder reads neither signed samples nor two or four components. But a signed image is coded like the unsigned one that is
// half the range higher, so only the header differs; and with one precinct per resolution, component after component,
// the packets of several frames can stand one behind the other. The first may have three components and the colour transform. The others may be
// smaller, as subsampled colour is, and have other quantisation steps.
function join_(frames, comps, signed, [across, down]) {
  const cut = (d) => { const sot = d.indexOf(Buffer.from([0xff, 0x90, 0, 10])); return { head: d.subarray(0, sot), sot, body: d.subarray(d.indexOf(Buffer.from([0xff, 0x93]), sot) + 2, sot + d.readUInt32BE(sot + 6)) }; };
  const [a, ...more] = frames.map(cut), head = Buffer.from(a.head), size = 4 + head.readUInt16BE(4); let main = head;
  if (frames.length > 1) {
    const one = head.subarray(size - 3, size); main = Buffer.concat([head.subarray(0, size), ...more.map(() => one), head.subarray(size)]);
    main.writeUInt16BE(38 + 3 * comps, 4); main.writeUInt16BE(comps, 40); main[main.indexOf(Buffer.from([0xff, 0x52])) + 5] = 4;
    const steps = ({ head }) => { const at = head.indexOf(Buffer.from([0xff, 0x5c])); return head.subarray(at + 4, at + 2 + head.readUInt16BE(at + 2)); };
    for (const [i, f] of more.entries()) if (Buffer.compare(steps(f), steps(a))) main = Buffer.concat([main, Buffer.from([0xff, 0x5d, 0, 3 + steps(f).length, comps - more.length + i]), steps(f)]);
  }
  if (signed) for (let c = 0; c < comps; c++) main[42 + 3 * c] |= 0x80;
  for (let c = 1; c < comps; c++) { main[43 + 3 * c] = 1 + across; main[44 + 3 * c] = 1 + down; }
  if (frames.length === 1) return Buffer.concat([main, frames[0].subarray(a.sot)]);
  const bodies = Buffer.concat([a, ...more].map((f) => f.body)), sot = Buffer.from([0xff, 0x90, 0, 10, 0, 0, 0, 0, 0, 0, 0, 1, 0xff, 0x93]);
  sot.writeUInt32BE(14 + bodies.length, 6); return Buffer.concat([main, sot, bodies, Buffer.from([0xff, 0xd9])]);
}

// One inverse step of the 5/3 wavelet, first along the rows, then down the columns.
function raised(s, d, n) {
  const x = new Int32Array(n), half = n >> 1, D = (i) => d[Math.max(0, Math.min(half - 1, i))];
  for (let i = 0; 2 * i < n; i++) x[2 * i] = s[i] - ((D(i - 1) + D(i) + 2) >> 2);
  for (let i = 0; i < half; i++) x[2 * i + 1] = d[i] + ((x[2 * i] + x[Math.min(2 * i + 2, (n - 1) & ~1)]) >> 1);
  return x;
}
function doubled([ll, hl, lh, hh], w, h) {
  const [a, b] = [(w + 1) >> 1, w >> 1], tall = (h + 1) >> 1, out = new Int32Array(w * h);
  const rows = (l, r, n) => Array.from({ length: n }, (_, y) => raised(l.subarray(y * a, (y + 1) * a), r.subarray(y * b, (y + 1) * b), w)), low = rows(ll, hl, tall), high = rows(lh, hh, h >> 1);
  for (let x = 0; x < w; x++) raised(low.map((l) => l[x]), high.map((l) => l[x]), h).forEach((v, y) => { out[y * w + x] = v; });
  return out;
}

// A spot that grows from size to size by nearly as much as the decoder's bounds let pass, and in the end needs just more than 16 bits. No other
// kind comes near that, and one wrong bound got past all of them. Bounds go by the top bit of a coefficient, so those just below a power of
// two are the tightest. The rest stays near the other end of the range, which puts the middle at 0.
function spot(seed, r) {
  const least = (v) => (v >= 4 ? 2 ** Math.floor(Math.log2(v)) : 0), part = (p) => (r.chance(p) ? 1 : r.below(1000) / 1000);
  for (;;) {
    const levels = 1 + r.below(5), [W, H] = [3 + r.below(10), 3 + r.below(10)], [w, h] = [W << levels, H << levels], base = 2000 + r.below(20000), upright = r.pick([0.5, 1, 1, 1, 1]);
    let all = new Int32Array(W * H).fill(-base), x = r.below(W), y = r.below(H); all[y * W + x] = base;
    for (let n = 1; n <= levels; n++) {
      const [lw, lh] = [W << (n - 1), H << (n - 1)], quiet = r.pick([1, 2]), [hl, lh_, hh] = [0, 0, 0].map(() => Int32Array.from({ length: lw * lh }, () => -r.below(quiet)));
      const now = all[y * lw + x], [odd, low] = [0, 0].map(() => (r.chance(upright) ? 0 : 1)); let q = Math.min(8192, least((32750 - now) * part(0.8))), p = r.chance(0.6) ? 0 : Math.min(8192, least((32750 - now - q) * part(0.8)));
      if (n === levels) [p, q] = [[0, 2048], [0, 4096], [0, 8192], [2048, 4096], [4096, 4096], [4096, 8192], [8192, 8192]].find(([p, q]) => now + (p + q) / 2 > 32760 + r.below(20)) ?? [0, 0];
      if (odd) hl[y * lw + x] = p - 1; else if (p) for (const i of [x - 1, x]) if (i >= 0) hl[y * lw + i] = 1 - p;
      if (low) lh_[y * lw + x] = q - 1; else for (const i of [y - 1, y]) if (i >= 0) lh_[i * lw + x] = 1 - q;
      all = doubled([all, hl, lh_, hh], 2 * lw, 2 * lh); x = 2 * x + odd; y = 2 * y + low;
    }
    if (r.chance(0.5)) all = all.map((v) => -v);
    const [from, to] = all.reduce(([a, b], v) => [Math.min(a, v), Math.max(b, v)], [0, 0]); if (to - from > 65535) continue;
    const up = r.below(65536 - to + from) - from, pixels = Uint16Array.from(all, (v) => v + up), body = Buffer.from(pixels.slice().buffer); body.swap16();
    const args = ["-reversible", "true", "-num_decomps", `${levels}`, "-block_size", `{${2 ** (2 + r.below(5))},${2 ** (2 + r.below(5))}}`, "-prog_order", r.pick(["LRCP", "RLCP", "RPCL"])];
    return { seed, files: [Buffer.concat([Buffer.from(`P5\n${w} ${h}\n65535\n`), body])], comps: 1, signed: false, kind: "spot", planes: [pixels], half: [0, 0], steps: [], pixels: Buffer.from(pixels.buffer), args, lossless: true, levels, stripe: 1 + r.below(r.pick([3, 40, h])), what: `${w}x${h}x1 16 bits spot` };
  }
}

// A grey frame of more than 16 bits, for `encode`. Only without loss may there be so many.
export function deepFrame(pixels, [w, h], bits, signed, [levels, ...block], order = "RPCL") {
  const size = (bits + 7) >> 3, file = Buffer.alloc(w * h * size); pixels.forEach((v, i) => file.writeUIntLE(v < 0 ? v + 2 ** (8 * size) : v, i * size, size));
  const args = ["-reversible", true, "-num_decomps", levels, "-block_size", `{${block}}`, "-prog_order", order, "-dims", `{${w},${h}}`, "-num_comps", 1, "-downsamp", "{1,1}", "-signed", signed, "-bit_depth", bits];
  return { files: [file], deep: true, comps: 1, signed, half: [0, 0], steps: [], pixels: Buffer.from(pixels.buffer), args: args.map(String), lossless: true, levels };
}
// What counts is how many bits the samples need: up to 25 have to do. With more the decoder may refuse a frame, because its 32-bit numbers are not
// certain to be enough.
function deep(seed, r) {
  const bits = 17 + r.below(16), used = Math.min(bits, r.chance(0.8) ? 1 + r.below(25) : 26 + r.below(7)), max = 2 ** used - 1, half = 2 ** (bits - 1);
  const side = () => (r.chance(0.1) ? 1 + r.below(12) : 2 + r.below(150)), wide = r.chance(0.1), [w, h] = wide ? [200 + r.below(900), 1 + r.below(12)] : [side(), side()];
  // Signed ones lie around 0, and unsigned ones at an end of their range, mostly the lower one.
  const signed = r.chance(0.3), base = signed ? half - 2 ** (used - 1) : r.chance(0.15) ? 2 * half - 1 - max : 0, kind = r.pick(Object.keys(KINDS)), f = KINDS[kind](r, max);
  const plane = Uint32Array.from({ length: w * h }, (_, i) => base + Math.max(0, Math.min(max, Math.round(f(i % w, Math.floor(i / w)))))), pixels = typeOf(bits, signed).from(plane, (v) => (signed ? v - half : v));
  const levels = r.pick([0, 1, 2, 3, 4, 5, 5, 6]), xcb = wide ? 8 + r.below(3) : 2 + r.below(7), ycb = 2 + r.below(11 - xcb), block = r.chance(0.4) ? [64, 64] : [2 ** xcb, 2 ** ycb];
  const frame = deepFrame(pixels, [w, h], bits, signed, [levels, ...block], r.pick(["LRCP", "RLCP", "RPCL", "PCRL", "CPRL"])); if (r.chance(0.25)) frame.args.push("-tileparts", "R", "-tlm_marker", "true");
  // Blocks 1,024 wide have less room.
  const sure = signed ? used <= 25 : base + max < 2 ** 25 && (block[0] < 1024 || bits < 31);
  return { ...frame, seed, kind, sure, planes: [plane], stripe: 1 + r.below(r.pick([3, 40, h])), what: `${w}x${h}x1 ${bits} bits, ${used} used${signed ? ", signed" : base ? ", at the top" : ""} ${kind}` };
}

// One sample of each component after the other, as the decoder hands them out: those of a smaller one are repeated.
function spread(planes, w, h, [across, down]) {
  const comps = planes.length, out = new planes[0].constructor(w * h * comps);
  planes.forEach((p, c) => { const [a, d] = c ? [across, down] : [0, 0], pw = (w + a) >> a; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out[(y * w + x) * comps + c] = p[(y >> d) * pw + (x >> a)]; });
  return out;
}

export function make(seed) {
  const r = generator(seed); if (seed % 16 === 8) return spot(seed, r); if (seed % 16 === 15) return deep(seed, r);
  // Now and then one that is too large to be in memory whole.
  const large = seed % 50 === 0, side = () => (large ? 500 + r.below(500) : r.chance(0.3) ? 1 + r.below(12) : r.chance(0.7) ? 1 + r.below(150) : 1 + r.below(700));
  const w = side(), h = side(), any3 = r.pick([1, 1, 1, 3, 3, 2, 4]), half = seed % 8 === 4 ? r.pick([[1, 0], [1, 0], [1, 1], [0, 1]]) : [0, 0], thin = half[0] + half[1] > 0, comps = thin ? 3 : any3, bits = r.pick([1, 4, 7, 8, 8, 9, 10, 12, 12, 14, 15, 16, 16, 16]), max = 2 ** bits - 1;
  const signed = r.chance(0.25), kind = r.pick(large ? ["noise", "late", "limits"] : Object.keys(KINDS)), wide = bits > 8, type = wide ? Uint16Array : Uint8Array;
  const planes = Array.from({ length: comps }, (_, c) => {
    const [pw, ph] = c ? [(w + half[0]) >> half[0], (h + half[1]) >> half[1]] : [w, h], f = KINDS[kind](r, max), v = new type(pw * ph);
    for (let y = 0; y < ph; y++) for (let x = 0; x < pw; x++) v[y * pw + x] = Math.max(0, Math.min(max, Math.round(f(x, y))));
    return v;
  });
  const lossless = r.chance(0.65), any = r.pick(["LRCP", "RLCP", "RPCL", "PCRL", "CPRL"]), tinted = comps === 4 && seed % 2 === 0, apart = thin && seed % 24 === 4, order = tinted || apart ? "CPRL" : any, levels = r.pick([bits > 1 ? 0 : 1, 1, 2, 3, 4, 5, 5, 5, 6, 8, 11]);
  const xcb = 2 + r.below(9), ycb = 2 + r.below(Math.min(9, 11 - xcb)), usual = r.chance(0.4), block = usual ? [64, 64] : [2 ** xcb, 2 ** ycb];
  const args = ["-reversible", lossless, "-num_decomps", levels, "-block_size", `{${block}}`, "-prog_order", order];
  // Subsampled colour has steps of its own every third time.
  if (apart) {} else if (thin) args.push("-dims", `{${w},${h}}`, "-num_comps", 3, "-signed", false, "-bit_depth", bits, "-downsamp", `{1,1},{${half.map((n) => n + 1)}}`);
  else if (comps === 3) args.push("-colour_trans", r.chance(0.6)); else if (tinted) args.push("-colour_trans", true);
  const steps = lossless ? [] : Array.from({ length: apart ? 3 : 1 }, () => r.pick([0.00005, 0.0005, 0.002, 0.01, 0.05])); if (!lossless) args.push("-qstep", steps[0]);
  const joined = comps === 2 || comps === 4 || apart;
  // PCRL and CPRL are only read with one precinct per resolution.
  if (!joined && (order === "LRCP" || order === "RLCP" || order === "RPCL") && r.chance(0.4)) args.push("-precincts", Array.from({ length: 1 + r.below(3) }, () => `{${2 ** (1 + r.below(9))},${2 ** (1 + r.below(9))}}`).join(","));
  if (!joined && r.chance(0.25)) args.push("-tileparts", r.pick(["R", "C", "RC"]));
  if (!joined && r.chance(0.2)) args.push("-tlm_marker", true);
  const pixels = spread(planes, w, h, half);
  const image = (v, n, [across, down] = [0, 0]) => { const body = Buffer.from(v.slice().buffer); if (wide) body.swap16(); return Buffer.concat([Buffer.from(`P${n === 1 ? 5 : 6}\n${(w + across) >> across} ${(h + down) >> down}\n${max}\n`), body]); };
  const alone = (c) => image(planes[c], 1, c ? half : undefined), files = thin && !apart ? [Buffer.concat(planes.map((p) => Buffer.from(p.buffer)))] : tinted ? [image(pixels.filter((_, i) => i % 4 !== 3), 3), alone(3)] : joined ? Array.from({ length: comps }, (_, c) => alone(c)) : [image(pixels, comps)];
  if (signed) for (let i = 0; i < pixels.length; i++) pixels[i] -= 2 ** (bits - 1);
  return { seed, files, comps, signed, kind, planes, half, steps, pixels: Buffer.from(pixels.buffer), args: args.map(String), lossless, levels, stripe: 1 + r.below(r.pick([3, 40, h])), what: `${w}x${h}x${comps} ${bits} bits${signed ? " signed" : ""} ${kind}` };
}

// The coded frame, or why the encoder refused.
export async function encode(f, dir) {
  const name = (i, type) => join(dir, `${f.seed}-${i}.${type}`), grey = f.args.filter((a, i) => a !== "-colour_trans" && f.args[i - 1] !== "-colour_trans");
  try {
    return { bytes: join_(await Promise.all(f.files.map(async (d, i) => {
      const one = d[1] === 53 && !f.args.includes("-dims"), from = name(i, f.deep ? "raw" : one ? "pgm" : f.args.includes("-dims") ? "yuv" : "ppm"), to = name(i, "j2c"); writeFileSync(from, d);
      const args = [...(one ? grey : f.args)]; if (f.steps?.[i] && args.includes("-qstep")) args[args.indexOf("-qstep") + 1] = String(f.steps[i]);
      try { await run(COMPRESS, ["-i", from, "-o", to, ...args]); return readFileSync(to); } finally { rmSync(from); rmSync(to, { force: true }); }
    })), f.comps, f.signed, f.half ?? [0, 0]) };
  } catch (e) { if (!e.stderr) throw e; return { why: String(e.stderr).trim() }; }
}

// One forward step of the 5/3 wavelet, of which only the low band is kept: columns first, then rows.
function low(v, at, step, n, out, to, stride) {
  const half = n >> 1, d = new Int32Array(half); if (!half) { out[to] = v[at]; return; }
  for (let i = 0; i < half; i++) { const a = v[at + 2 * i * step], b = 2 * i + 2 < n ? v[at + (2 * i + 2) * step] : a; d[i] = v[at + (2 * i + 1) * step] - ((a + b) >> 1); }
  for (let i = 0; i < n - half; i++) out[to + i * stride] = v[at + 2 * i * step] + ((d[Math.max(i - 1, 0)] + d[Math.min(i, half - 1)] + 2) >> 2);
}
function halved(v, w, h) {
  const [w2, h2] = [(w + 1) >> 1, (h + 1) >> 1], tall = new Int32Array(w * h2), out = new Int32Array(w2 * h2);
  for (let x = 0; x < w; x++) low(v, x, w, h, tall, x, w);
  for (let y = 0; y < h2; y++) low(tall, y * w, 1, w, out, y * w2, 1);
  return out;
}
// The original of a lossless frame at each of its smaller sizes. The colour transform comes before the wavelet, so it has to be undone afterwards.
function* originals(f, { w, h, depth, signed }) {
  const least = signed ? -(2 ** (depth - 1)) : 0, most = least + 2 ** depth - 1, type = typeOf(depth, signed), [across, down] = f.half;
  let planes = f.planes.map((p, c) => ({ v: Int32Array.from(p, (v) => v + least), w: c ? (w + across) >> across : w, h: c ? (h + down) >> down : h })); const colour = tinted(f);
  if (colour) { const [r, g, b] = planes.map((p) => p.v), of = (i, f) => { planes[i].v = g.map(f); }; of(0, (v, i) => (r[i] + 2 * v + b[i]) >> 2); of(1, (v, i) => b[i] - v); of(2, (v, i) => r[i] - v); }
  for (;;) {
    planes = planes.map(({ v, w, h }) => ({ v: halved(v, w, h), w: (w + 1) >> 1, h: (h + 1) >> 1 })); w = (w + 1) >> 1; h = (h + 1) >> 1; let shown = planes.map((p) => p.v);
    if (colour) { const [y, u, v, ...more] = shown, g = y.map((l, i) => l - ((u[i] + v[i]) >> 2)); shown = [g.map((l, i) => v[i] + l), g, g.map((l, i) => u[i] + l), ...more]; }
    yield Buffer.from(spread(shown.map((p) => type.from(p, (v) => Math.max(least, Math.min(most, v)))), w, h, f.half).buffer);
  }
}
const tinted = (f) => f.args.includes("-colour_trans") && f.args[f.args.indexOf("-colour_trans") + 1] === "true";

// What is wrong with an image that was to be turned from YCbCr into RGB, given the one before that. A lossy one is rounded, and one that is lossy,
// smaller or spoilt by the encoder tells nothing where it was cut off at the ends of the range.
function untinted(rgb, plain, { depth, signed }, lossless, cut) {
  const view = (p) => new (typeOf(depth, signed))(new Uint8Array(p).buffer), [is, was] = [view(rgb), view(plain)], least = signed ? -(2 ** (depth - 1)) : 0, most = least + 2 ** depth - 1, half = signed ? 0 : 2 ** (depth - 1);
  if (is.length !== was.length) return "another size";
  for (let i = 0; i < is.length; i += 3) {
    const [y, cb, cr] = [was[i], was[i + 1], was[i + 2]], u = cb - half, v = cr - half; if (cut && [y, cb, cr].some((v) => v === least || v === most)) continue;
    for (const [c, x, spare] of [[0, y + 1.402 * v, 1.201], [1, y - 0.344136286 * u - 0.714136286 * v, 1.03], [2, y + 1.772 * u, 1.386]]) {
      const off = Math.abs(is[i + c] - Math.max(least, Math.min(most, x))); if (off > 0.51 + (lossless ? 0 : spare)) return `${is[i + c]} instead of ${x} at ${i + c}, from ${[y, cb, cr]}`;
    }
  }
}

if (process.argv[1]?.endsWith("fuzz-frames.mjs")) {
  const count = +(process.argv[2] ?? 400), first = +(process.argv[3] ?? 1), dir = mkdtempSync(join(tmpdir(), "fuzz-frames-"));
  const [mine, theirs, once] = [await blood(), await openjph(), await bare()], tally = { lossless: 0, lossy: 0, subsampled: 0, "above 16 bits": 0, "smaller sizes": 0, "as RGB": 0, "not coded": 0, refused: 0, "refused by both": 0, "spoilt by the encoder": 0 }; let bad = 0; const lossy = { samples: 0, other: 0, mine: 0, theirs: 0 };
  // Every smaller size, from just the bytes that it needs. Returns what is wrong, if anything.
  function smaller(f, bytes, a, known) {
    const ends = mine.breakpoints(bytes), header = mine.breakpoints(bytes.subarray(0, bytes.indexOf(Buffer.from([0xff, 0x90, 0, 10])) + 12)), truth = known ? originals(f, a) : null;
    // The lengths of tile-parts must tell the same as the packets, if there is one, or one for each component, for each resolution.
    const has = (o) => f.args[f.args.indexOf(o) + 1], told = f.args.includes("-tlm_marker") && f.args.includes("-tileparts") && /R/.test(has("-tileparts")) && !/^[PC]/.test(has("-prog_order"));
    if (ends.length !== a.levels + 1 || header.some((n, i) => (n ?? ends[i]) !== ends[i] || (told && !n))) return `breakpoints ${ends}, from the header alone ${header}`;
    for (let r = 1; r <= a.levels; r++) {
      const part = bytes.subarray(0, ends[r]), short = mine.decode(part.subarray(0, -1), r).status, next = mine.decode(part, r - 1).status, b = once(part, 1 + (f.seed % 50), r), x = mine.decode(part, r);
      if (x.status || short !== 4 || next !== 4 || b.status || Buffer.compare(b.pixels, x.pixels)) return `reduced ${r} times: status ${x.status} and ${b.status}, ${short} from one byte less, ${next} for the next size, or other pixels`;
      const y = known ? { pixels: truth.next().value } : theirs.decode(bytes, a.pixels.length, r), d = y.status ? { most: NaN } : compare(x.pixels, y.pixels.subarray(0, x.pixels.length), x);
      if (!(d.most <= (f.lossless ? 0 : 1)) || (known && y.pixels.length !== x.pixels.length)) return `reduced ${r} times: off by up to ${d.most}, status ${y.status}`;
      const wrong = tint(f, part, x, r, true); if (wrong) return `reduced ${r} times, to RGB: ${wrong}`;
      tally["smaller sizes"]++;
    }
  }
  // The same as RGB: `a` is the image without that.
  function tint(f, bytes, a, reduce, cut) {
    const plain = Buffer.from(a.pixels), b = mine.decode(bytes, reduce, true); if (b.status) return `status ${b.status}`;
    const c = once(bytes, f.stripe, reduce, true); if (c.status || Buffer.compare(b.pixels, c.pixels)) return `${f.stripe} rows per call: status ${c.status} or other pixels`;
    if (a.comps !== 3 || tinted(f)) return Buffer.compare(b.pixels, plain) ? "changed what is no YCbCr" : null;
    const wrong = untinted(b.pixels, plain, a, f.lossless, cut); if (wrong) return wrong; tally["as RGB"]++;
    // A lossy frame with its header saying that it has the transform has to give the same.
    if (f.lossless || a.subsampled) return;
    const said = Buffer.from(bytes); said[said.indexOf(Buffer.from([0xff, 0x52])) + 8] = 1; const rgb = Buffer.from(b.pixels), d = mine.decode(said, reduce); if (d.status || Buffer.compare(d.pixels, rgb)) return `status ${d.status} or other pixels than with the frame's own transform`;
  }
  async function test(seed) {
    const f = make(seed), fail = (why) => { bad++; console.log(`FAIL seed ${seed}: ${why}\n     ${f.what} ${f.args.join(" ")}`); }, { bytes, why } = await encode(f, dir);
    if (!bytes) { tally["not coded"]++; if (process.env.WHY) console.log(seed, f.what, why.slice(0, 200)); return; }
    const a = mine.decode(bytes); a.pixels &&= a.pixels.slice(); // the next decode uses the same memory
    const size = f.pixels.length;
    if (a.status === 2) { if (f.sure && !Buffer.compare(theirs.decode(bytes, size).pixels, f.pixels)) fail("refused, but OpenJPH gets it back"); tally.refused++; return; }
    if (!a.status) { coded.push(join(dir, `${seed}.j2c`)); writeFileSync(coded.at(-1), bytes); }
    if (a.status) { if (theirs.decode(bytes, size).status) tally["refused by both"]++; else fail(`status ${a.status}, but OpenJPH decodes it`); return; }
    for (const rows of [Infinity, f.stripe]) { const b = once(bytes, rows); if (b.status || Buffer.compare(b.pixels, a.pixels)) return fail(`${rows} rows per call: status ${b.status} or other pixels`); }
    if (a.subsampled !== f.half.some(Boolean)) return fail(`subsampled: ${a.subsampled}`); if (a.subsampled) tally.subsampled++; if (f.deep) tally["above 16 bits"]++;
    const exact = Buffer.compare(a.pixels, f.pixels) === 0, wrong = smaller(f, bytes, a, f.lossless && exact) ?? tint(f, bytes, a, 0, !(f.lossless && exact)); if (wrong) return fail(wrong);
    if (f.lossless && exact) { tally.lossless++; return; }
    const b = theirs.decode(bytes, size); if (b.status) return fail("OpenJPH refuses it");
    // The encoder declares too few bit-planes for some frames: without a wavelet, where it spoils the lowest value a sample can have, and
    // for samples of one bit. Both decoders must then make the same of what is left.
    if (f.lossless) { tally["spoilt by the encoder"]++; if (Buffer.compare(a.pixels, b.pixels)) fail("differs from the original and from OpenJPH"); return; }
    const d = compare(a.pixels, b.pixels, a), n = f.pixels.length / typeOf(a.depth).BYTES_PER_ELEMENT; tally.lossy++;
    lossy.samples += n; lossy.other += d.count; lossy.mine += n * compare(a.pixels, f.pixels, a).mean; lossy.theirs += n * compare(b.pixels, f.pixels, a).mean;
    if (d.most > 1) fail(`lossy, off by up to ${d.most}`);
  }
  const seeds = Array.from({ length: count }, (_, i) => first + i), coded = [];
  await Promise.all(Array.from({ length: 4 }, async () => { while (seeds.length) await test(seeds.shift()); }));
  // The native build on the same frames, against OpenJPH.
  const native = spawnSync("build/rivals/frames", ["verify", "build/rivals/native/blood.dylib", "build/rivals/native/openjph.dylib", ...coded], { encoding: "utf8" }), said = (native.stdout ?? "").trim().split("\n");
  if (native.status) { bad++; console.log(`FAIL, natively: ${native.error ?? said.slice(-5).join("\n")}`); } else console.log(`natively ${said.at(-1)}`);
  rmSync(dir, { recursive: true });
  if (tally.lossless + tally.lossy < count * 0.9) { console.log("FAIL: too many frames were spoilt, not coded or refused, so this checked little"); bad++; }
  // Rounding differs in a few samples, in either direction, so the errors against the originals must come out the same.
  const ratio = lossy.mine / lossy.theirs; if (Math.abs(ratio - 1) > 0.001) { console.log(`FAIL: squared error ${ratio} times OpenJPH's`); bad++; }
  console.log(`${bad ? "FAILED" : "ok"}: ${Object.entries(tally).map(([k, v]) => `${v} ${k}`).join(", ")}; lossy ones differ from OpenJPH's by 1 in ${((100 * lossy.other) / lossy.samples).toFixed(2)}% of samples, with ${ratio.toFixed(6)} times its squared error; at most ${once.deepest} bytes of stack`);
  process.exit(bad ? 1 : 0);
}
