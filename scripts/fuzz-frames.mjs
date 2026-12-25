// Random images, coded by OpenJPH with random options, then decoded by the module that ships and by OpenJPH.
//   node scripts/fuzz-frames.mjs [COUNT] [SEED]
// Lossless frames must equal the original, unless OpenJPH's decoder also says that the encoder spoilt them. Lossy ones may differ
// from OpenJPH's by 1. The shipped module decodes each frame three times: as an application does, in one call, and in stripes of
// random height, the last two with exact-size memory full of rubbish.
// Then comes every smaller size, from just the bytes that it needs. A lossless one must equal what the forward transform, done here
// on the original as the standard defines it, leaves in its lowest band; a lossy one is compared with OpenJPH's.
// The native build has to agree with OpenJPH on the same frames, at every size.
import { execFile, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { bare, blood, compare, openjph } from "../bench/frame.mjs";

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
// the packets of several single-component frames can stand one behind the other.
function join_(frames, comps, signed) {
  const cut = (d) => { const sot = d.indexOf(Buffer.from([0xff, 0x90, 0, 10])); return { head: d.subarray(0, sot), sot, body: d.subarray(d.indexOf(Buffer.from([0xff, 0x93]), sot) + 2, sot + d.readUInt32BE(sot + 6)) }; };
  const [a, ...more] = frames.map(cut), head = Buffer.from(a.head), size = 4 + head.readUInt16BE(4); let main = head;
  if (frames.length > 1) {
    const one = head.subarray(size - 3, size); main = Buffer.concat([head.subarray(0, size), ...more.map(() => one), head.subarray(size)]);
    main.writeUInt16BE(38 + 3 * comps, 4); main.writeUInt16BE(comps, 40); main[main.indexOf(Buffer.from([0xff, 0x52])) + 5] = 4;
  }
  if (signed) for (let c = 0; c < comps; c++) main[42 + 3 * c] |= 0x80;
  if (frames.length === 1) return Buffer.concat([main, frames[0].subarray(a.sot)]);
  const bodies = Buffer.concat([a, ...more].map((f) => f.body)), sot = Buffer.from([0xff, 0x90, 0, 10, 0, 0, 0, 0, 0, 0, 0, 1, 0xff, 0x93]);
  sot.writeUInt32BE(14 + bodies.length, 6); return Buffer.concat([main, sot, bodies, Buffer.from([0xff, 0xd9])]);
}

export function make(seed) {
  const r = generator(seed), side = () => (r.chance(0.3) ? 1 + r.below(12) : r.chance(0.7) ? 1 + r.below(150) : 1 + r.below(700));
  const w = side(), h = side(), comps = r.pick([1, 1, 1, 3, 3, 2, 4]), bits = r.pick([1, 4, 7, 8, 8, 9, 10, 12, 12, 14, 15, 16, 16, 16]), max = 2 ** bits - 1;
  const signed = r.chance(0.25), kind = r.pick(Object.keys(KINDS)), wide = bits > 8, plane = w * h, view = new (wide ? Uint16Array : Uint8Array)(plane * comps);
  for (let c = 0; c < comps; c++) { const f = KINDS[kind](r, max); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) view[c * plane + y * w + x] = Math.max(0, Math.min(max, Math.round(f(x, y)))); }
  const lossless = r.chance(0.65), order = r.pick(["LRCP", "RLCP", "RPCL", "PCRL", "CPRL"]), levels = r.pick([bits > 1 ? 0 : 1, 1, 2, 3, 4, 5, 5, 5, 6, 8, 11]);
  const xcb = 2 + r.below(9), ycb = 2 + r.below(Math.min(9, 11 - xcb)), usual = r.chance(0.4), block = usual ? [64, 64] : [2 ** xcb, 2 ** ycb];
  const joined = comps === 2 || comps === 4, args = ["-reversible", lossless, "-num_decomps", levels, "-block_size", `{${block}}`, "-prog_order", order];
  if (comps === 3) args.push("-colour_trans", r.chance(0.6));
  if (!lossless) args.push("-qstep", r.pick([0.00005, 0.0005, 0.002, 0.01, 0.05]));
  // PCRL and CPRL are only read with one precinct per resolution.
  if (!joined && (order === "LRCP" || order === "RLCP" || order === "RPCL") && r.chance(0.4)) args.push("-precincts", Array.from({ length: 1 + r.below(3) }, () => `{${2 ** (4 + r.below(6))},${2 ** (4 + r.below(6))}}`).join(","));
  if (!joined && r.chance(0.25)) args.push("-tileparts", r.pick(["R", "C", "RC"]));
  if (!joined && r.chance(0.2)) args.push("-tlm_marker", true);
  const pixels = new view.constructor(plane * comps); for (let c = 0; c < comps; c++) for (let i = 0; i < plane; i++) pixels[i * comps + c] = view[c * plane + i];
  const image = (v, n) => { const body = Buffer.from(v.slice().buffer); if (wide) body.swap16(); return Buffer.concat([Buffer.from(`P${n === 1 ? 5 : 6}\n${w} ${h}\n${max}\n`), body]); };
  const files = joined ? Array.from({ length: comps }, (_, c) => image(view.subarray(c * plane, (c + 1) * plane), 1)) : [image(pixels, comps)];
  if (signed) for (let i = 0; i < pixels.length; i++) pixels[i] -= 2 ** (bits - 1);
  return { seed, files, comps, signed, kind, pixels: Buffer.from(pixels.buffer), args: args.map(String), lossless, levels, stripe: 1 + r.below(r.pick([3, 40, h])), what: `${w}x${h}x${comps} ${bits} bits${signed ? " signed" : ""} ${kind}` };
}

// The coded frame, or why the encoder refused.
export async function encode(f, dir) {
  const name = (i, type) => join(dir, `${f.seed}-${i}.${type}`);
  try {
    return { bytes: join_(await Promise.all(f.files.map(async (d, i) => {
      const from = name(i, d[1] === 53 ? "pgm" : "ppm"), to = name(i, "j2c"); writeFileSync(from, d);
      try { await run(COMPRESS, ["-i", from, "-o", to, ...f.args]); return readFileSync(to); } finally { rmSync(from); rmSync(to, { force: true }); }
    })), f.comps, f.signed) };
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
// The original of a lossless frame at each of its sizes. The colour transform comes before the wavelet, so it has to be undone afterwards.
function* originals(f, { w, h, comps, depth, signed }) {
  const all = new (depth > 8 ? (signed ? Int16Array : Uint16Array) : signed ? Int8Array : Uint8Array)(new Uint8Array(f.pixels).buffer);
  let planes = Array.from({ length: comps }, (_, c) => Int32Array.from({ length: w * h }, (_, i) => all[i * comps + c]));
  const colour = f.args.includes("-colour_trans") && f.args[f.args.indexOf("-colour_trans") + 1] === "true", least = signed ? -(2 ** (depth - 1)) : 0, most = least + 2 ** depth - 1;
  if (colour) { const [r, g, b] = planes; planes = [g.map((v, i) => (r[i] + 2 * v + b[i]) >> 2), g.map((v, i) => b[i] - v), g.map((v, i) => r[i] - v)]; }
  for (;;) {
    planes = planes.map((p) => halved(p, w, h)); w = (w + 1) >> 1; h = (h + 1) >> 1; let shown = planes;
    if (colour) { const [y, u, v] = planes, g = y.map((l, i) => l - ((u[i] + v[i]) >> 2)); shown = [g.map((l, i) => v[i] + l), g, g.map((l, i) => u[i] + l)]; }
    const out = new all.constructor(w * h * comps); for (let i = 0; i < out.length; i++) out[i] = Math.max(least, Math.min(most, shown[i % comps][(i / comps) | 0]));
    yield Buffer.from(out.buffer);
  }
}

if (process.argv[1]?.endsWith("fuzz-frames.mjs")) {
  const count = +(process.argv[2] ?? 400), first = +(process.argv[3] ?? 1), dir = mkdtempSync(join(tmpdir(), "fuzz-frames-"));
  const [mine, theirs, once] = [await blood(), await openjph(), await bare()], tally = { lossless: 0, lossy: 0, "smaller sizes": 0, "not coded": 0, refused: 0, "refused by both": 0, "spoilt by the encoder": 0 }; let bad = 0; const lossy = { samples: 0, other: 0, mine: 0, theirs: 0 };
  // Every smaller size, from just the bytes that it needs. Returns what is wrong, if anything.
  function smaller(f, bytes, a, known) {
    const ends = mine.breakpoints(bytes), header = mine.breakpoints(bytes.subarray(0, bytes.indexOf(Buffer.from([0xff, 0x90, 0, 10])) + 12)), truth = known ? originals(f, a) : null;
    // The lengths of tile-parts must tell the same as the packets, if there is one, or one for each component, for each resolution.
    const has = (o) => f.args[f.args.indexOf(o) + 1], told = f.args.includes("-tlm_marker") && f.args.includes("-tileparts") && /R/.test(has("-tileparts")) && !/^[PC]/.test(has("-prog_order"));
    if (ends.length !== a.levels + 1 || header.some((n, i) => (n ?? ends[i]) !== ends[i] || (told && !n))) return `breakpoints ${ends}, from the header alone ${header}`;
    for (let r = 1; r <= a.levels; r++) {
      const part = bytes.subarray(0, ends[r]), short = mine.decode(part.subarray(0, -1), r).status, b = once(part, 1 + (f.seed % 50), r), x = mine.decode(part, r);
      if (x.status || short !== 4 || b.status || Buffer.compare(b.pixels, x.pixels)) return `reduced ${r} times: status ${x.status} and ${b.status}, ${short} from one byte less, or other pixels`;
      const y = known ? { pixels: truth.next().value } : theirs.decode(bytes, a.pixels.length, r), d = y.status ? { most: NaN } : compare(x.pixels, y.pixels.subarray(0, x.pixels.length), x);
      if (!(d.most <= (f.lossless ? 0 : 1)) || (known && y.pixels.length !== x.pixels.length)) return `reduced ${r} times: off by up to ${d.most}, status ${y.status}`;
      tally["smaller sizes"]++;
    }
  }
  async function test(seed) {
    const f = make(seed), fail = (why) => { bad++; console.log(`FAIL seed ${seed}: ${why}\n     ${f.what} ${f.args.join(" ")}`); }, { bytes, why } = await encode(f, dir);
    if (!bytes) { tally["not coded"]++; if (process.env.WHY) console.log(seed, f.what, why.slice(0, 200)); return; }
    const a = mine.decode(bytes); a.pixels &&= a.pixels.slice(); // the next decode uses the same memory
    if (a.status === 2) { tally.refused++; return; }
    const size = f.pixels.length;
    if (!a.status) { coded.push(join(dir, `${seed}.j2c`)); writeFileSync(coded.at(-1), bytes); }
    if (a.status) { if (theirs.decode(bytes, size).status) tally["refused by both"]++; else fail(`status ${a.status}, but OpenJPH decodes it`); return; }
    for (const rows of [Infinity, f.stripe]) { const b = once(bytes, rows); if (b.status || Buffer.compare(b.pixels, a.pixels)) return fail(`${rows} rows per call: status ${b.status} or other pixels`); }
    const exact = Buffer.compare(a.pixels, f.pixels) === 0, wrong = smaller(f, bytes, a, f.lossless && exact); if (wrong) return fail(wrong);
    if (f.lossless && exact) { tally.lossless++; return; }
    const b = theirs.decode(bytes, size); if (b.status) return fail("OpenJPH refuses it");
    // The encoder declares too few bit-planes for some frames: without a wavelet, where it spoils the lowest value a sample can have, and
    // for samples of one bit. Both decoders must then make the same of what is left.
    if (f.lossless) { tally["spoilt by the encoder"]++; if (Buffer.compare(a.pixels, b.pixels)) fail("differs from the original and from OpenJPH"); return; }
    const d = compare(a.pixels, b.pixels, a), n = f.pixels.length / (a.depth > 8 ? 2 : 1); tally.lossy++;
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
