// Public HTJ2K test suites, each judged by its own rules, with the module that ships and with the native library.
//   conformance.mjs [-v]    -v: one line for each stream. scripts/fetch-suites.sh gets the suites.
// A stream has to be refused as unsupported if it needs something that htj2k/README.md does not promise, and must not be otherwise.
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { createDecoder, FrameError } from "../web/htj2k.mjs";
import { typeOf } from "../bench/frame.mjs";

const SUITES = process.env.SUITES ?? ".tools/suites", ISO = `${SUITES}/iso`, OJPH = `${SUITES}/openjph/openjph`, CS = `${SUITES}/cornerstone/packages/openjphjs/test`;
const CS3D = `${SUITES}/cornerstone3d/packages/dicomImageLoader/testImages`, OPJ = `${SUITES}/openjpeg/input/nonregression`, GROK = `${SUITES}/grok/input/nonregression`;

// ITU-T T.803 (02/2024), tables C.1, C.4, C.6, C.7 and C.8: for each stream the halvings, then the largest error and the mean squared
// error allowed in each component. Class 0 looks at the first component only, before the colour transform. Where it names two
// reference images, one is enough.
const CLASS0 = {
  p0_01: ["", 0, 0, 0], p0_02: ["", 0, 0, 0], p0_03: ["r0", 0, 0, 0, "r1", 1, 0, 0], p0_04: ["", 3, 33, 55.8], p0_05: ["", 3, 54, 68],
  p0_06: ["", 3, 109, 743], p0_07: ["", 0, 10, 0.34], p0_08: ["", 5, 7, 6.72], p0_09: ["", 2, 4, 1.47], p0_10: ["", 0, 10, 2.84],
  p0_11: ["", 0, 0, 0], p0_12: ["", 0, 0, 0], p0_13: ["", 0, 0, 0], p0_14: ["", 2, 0, 0], p0_15: ["r0", 0, 0, 0, "r1", 1, 0, 0],
  p0_16: ["", 0, 0, 0], p1_01: ["", 0, 0, 0], p1_02: ["", 3, 35, 74], p1_03: ["", 3, 28, 18.8], p1_04: ["r0", 0, 2, 0.55, "r3", 3, 128, 2042],
  p1_05: ["", 4, 128, 16384], p1_06: ["", 1, 128, 16384], p1_07: ["", 0, 0, 0],
};
const CLASS1 = {
  p0_01: [0, 0, 0], p0_02: [0, 0, 0], p0_03: [0, 0, 0], p0_04: [0, 5, 0.776, 4, 0.626, 6, 1.07], p0_05: [0, 2, 0.319, 2, 0.323, 2, 0.317, 0, 0],
  p0_06: [0, 635, 11287, 403, 6124, 378, 3968, 0, 0], p0_07: [0, 0, 0, 0, 0, 0, 0], p0_08: [1, 0, 0, 0, 0, 0, 0], p0_09: [0, 0, 0],
  p0_10: [0, 0, 0, 0, 0, 0, 0], p0_11: [0, 0, 0], p0_12: [0, 0, 0], p0_13: [0, 0, 0, 0, 0, 0, 0, 0, 0], p0_14: [0, 0, 0, 0, 0, 0, 0],
  p0_15: [0, 0, 0], p0_16: [0, 0, 0], p1_01: [0, 0, 0], p1_02: [0, 5, 0.765, 4, 0.616, 6, 1.051], p1_03: [0, 2, 0.311, 2, 0.28, 1, 0.267, 0, 0],
  p1_04: [0, 624, 3080], p1_05: [0, 40, 8.458, 40, 9.716, 40, 10.154], p1_06: [0, 2, 0.6, 2, 0.6, 2, 0.6], p1_07: [0, 0, 0, 0, 0],
  hifi_02: [0, 47, 82, 36, 65, 42, 86],
};
// Tables C.1bis and C.4bis: the depth that these refer to, then how much more error each component of a stream may have because
// making it an HTJ2K stream with few bit-planes cut it short. Streams that are not here get nothing more.
const MORE = {
  ds0_ht_02_b11: [8, 1, 0.001], ds0_ht_03_b11: [4, 17, 0.15], ds0_ht_04_b11: [8, 2, 0.1, 2, 0.1, 2, 0.1], ds0_ht_05_b11: [8, 0, 0, 1, 0.001, 1, 0.001, 2, 0.001],
  ds0_ht_06_b11: [12, 2500, 75000, 0, 0, 0, 0, 200, 2000], ds0_ht_06_b15: [12, 0, 0, 0, 0, 0, 0, 12, 10], ds0_hm_06_b11: [12, 0, 0, 0, 0, 0, 0, 200, 2000],
  ds0_ht_07_b11: [12, 40, 25, 40, 25, 50, 25], ds0_ht_07_b15: [12, 2, 0.075, 2, 0.05, 2, 0.075], ds0_ht_08_b11: [12, 40, 45, 40, 30, 40, 45],
  ds0_ht_08_b15: [12, 0, 0, 1, 0.001, 0, 0], ds0_ht_15_b11: [4, 17, 0.15], ds1_ht_01_b11: [8, 1, 0.001], ds1_ht_02_b11: [8, 2, 0.1, 2, 0.1, 2, 0.1],
  ds1_ht_03_b11: [8, 0, 0, 1, 0.03, 2, 0.05, 2, 0.001],
};

const list = (dir, ext) => readdirSync(dir, { recursive: true }).filter((f) => ext.test(f)).sort().map((f) => join(dir, f));
const name = (f) => basename(f).replace(/\.\w+$/, "");
const samples = (bytes, depth, signed) => { const type = typeOf(depth, signed); return new type(bytes.buffer, bytes.byteOffset, bytes.length / type.BYTES_PER_ELEMENT); };
const swapped = (b) => { const o = new Uint8Array(b.length); for (let i = 0; i < b.length; i += 2) { o[i] = b[i + 1]; o[i + 1] = b[i]; } return o; };

function codestream(b) {
  if (b.readUInt16BE(0) === 0xff4f) return b;
  if (b.toString("latin1", 128, 132) === "DICM") {
    // The pixel data are items: a table of offsets, and then the pieces of one frame.
    const parts = []; let p = b.lastIndexOf(Buffer.from([0xe0, 0x7f, 0x10, 0])); p = b.indexOf(Buffer.from([0xfe, 0xff, 0, 0xe0]), p);
    for (; b.readUInt32LE(p) === 0xe000fffe; p += 8 + b.readUInt32LE(p + 4)) parts.push(b.subarray(p + 8, p + 8 + b.readUInt32LE(p + 4)));
    return Buffer.concat(parts.slice(1));
  }
  for (let p = 0; p + 8 <= b.length;) {
    let n = b.readUInt32BE(p), head = 8;
    if (n === 1) { n = Number(b.readBigUInt64BE(p + 8)); head = 16; } else if (n === 0) n = b.length - p;
    if (b.toString("latin1", p + 4, p + 8) === "jp2c") return b.subarray(p + head, p + n);
    p += n;
  }
  throw new Error("no codestream in it");
}

// A component is { w, h, depth, data }, always with an Int32Array: loops over one type of array are several times as fast as over all of them.
function pgx(file) {
  const b = readFileSync(file), at = b.indexOf(10) + 1, [, order, sign, depth, w, h] = /^PG (ML|LM) ([+-]?) ?(\d+) (\d+) (\d+)/.exec(b.toString("latin1", 0, at));
  const body = new Uint8Array(b.subarray(at));
  return { w: +w, h: +h, depth: +depth, data: new Int32Array(samples(+depth > 8 && order === "ML" ? swapped(body) : body, +depth, sign === "-")) };
}
let last = {}; // Many streams in a row have the same original.
const pnm = (file) => (last.file === file ? last : (last = { file, parts: readPnm(file) })).parts;
function readPnm(file) {
  const b = readFileSync(file), [head, kind, w, h, max] = /^P([56])\s(?:#.*\s)*(\d+)\s(\d+)\s(\d+)\s/.exec(b.toString("latin1", 0, 200));
  const body = new Uint8Array(b.subarray(head.length)), depth = Math.ceil(Math.log2(+max + 1));
  return split({ w: +w, h: +h, comps: kind === "6" ? 3 : 1, depth, signed: 0, pixels: +max > 255 ? swapped(body) : body });
}
// Colour of half the width and height, which the decoder repeats.
function readYuv(file, w, h) {
  const b = readFileSync(file), [across, down] = [w >> 1, h >> 1], from = (c) => (c ? w * h + (c - 1) * across * down : 0);
  return [0, 1, 2].map((c) => ({ w, h, depth: 8, data: Int32Array.from({ length: w * h }, (_, i) => { const [x, y] = [i % w, (i / w) | 0]; return b[from(c) + (c ? (y >> 1) * across + (x >> 1) : i)]; }) }));
}
const split = ({ w, h, comps, depth, signed, pixels }) => {
  const all = new Int32Array(samples(pixels, depth, signed)); if (comps === 1) return [{ w, h, depth, data: all }];
  return Array.from({ length: comps }, (_, c) => { const data = new Int32Array(w * h); for (let i = 0, o = c; i < data.length; i++, o += comps) data[i] = all[o]; return { w, h, depth, data }; });
};

/** Largest and mean squared error of a component, over the part and to the depth that the reference has. */
function errors(a, ref) {
  const less = Math.max(0, a.depth - ref.depth), is = a.data, was = ref.data; let most = 0, sum = 0;
  if (a.w < ref.w || a.h < ref.h) return { most: Infinity, mean: Infinity };
  if (!less && is.length === was.length && !Buffer.compare(new Uint8Array(is.buffer), new Uint8Array(was.buffer))) return { most, mean: 0 };
  for (let y = 0, i = 0; y < ref.h; y++) for (let x = 0, p = y * a.w; x < ref.w; x++, i++, p++) {
    const d = Math.abs((is[p] >> less) - was[i]); if (d) { if (d > most) most = d; sum += d * d; }
  }
  return { most, mean: sum / ref.data.length };
}

/** What the main header and the first tile-part's say that this decoder does not claim to do. Read without its help. */
function beyond(b) {
  const what = new Set(), u16 = (p) => b.readUInt16BE(p), u32 = (p) => b.readUInt32BE(p);
  const other = { 0xff53: "component styles", 0xff5e: "regions of interest", 0xff5f: "order changes", 0xff60: "packed headers", 0xff61: "packed headers", 0xff72: "other wavelets", 0xff79: "other wavelets", 0xff76: "NLT" };
  let size, deep, order, levels, style, first = true;
  for (let p = 2; p + 12 < b.length; p += 2 + u16(p + 2)) {
    const m = u16(p);
    if (m === 0xff51) {
      const [w, h, x, y, tw, th, tx, ty] = Array.from({ length: 8 }, (_, i) => u32(p + 6 + 4 * i)), comps = u16(p + 38); size = [w, h];
      if (x || y || tx || ty) what.add("origin"); if (Math.ceil((w - tx) / tw) * Math.ceil((h - ty) / th) > 1) what.add("tiles");
      if (comps > 4) what.add("components"); deep = (b[p + 40] & 127) > 15;
      for (let c = 0; c < comps; c++) { const q = p + 40 + 3 * c; if ((b[q] & 127) > (comps > 1 ? 15 : 31)) what.add("depth"); if (b[q] !== b[p + 40]) what.add("mixed depths"); }
      const by = Array.from({ length: comps }, (_, c) => u16(p + 41 + 3 * c)), colour = [0x0101, 0x0102, 0x0201, 0x0202].includes(by[1]);
      if (by.some((v) => v !== 0x0101) && !(comps === 3 && by[0] === 0x0101 && by[1] === by[2] && colour)) what.add("other subsampling");
    } else if (m === 0xff52) {
      [order, levels, style] = [b[p + 5], b[p + 9], b[p + 12]];
      if (u16(p + 6) > 1) what.add("layers"); if ((style & ~8) !== 0x40) what.add(style & 0x40 ? "HT mixed with older blocks" : "not HT"); if (b[p + 8] > 1) what.add("component transforms"); if (b[p + 13] > 1) what.add("other wavelets"); if (deep && b[p + 13] === 0) what.add("depth");
      if (b[p + 4] & 1) for (let r = 0; r <= levels; r++) {
        const s = b[p + 14 + r], [px, py] = [s & 15, s >> 4], down = 2 ** (levels - r);
        if (order > 2 && (Math.ceil(size[0] / down) > 2 ** px || Math.ceil(size[1] / down) > 2 ** py)) what.add("precincts by position");
      }
    } else if (other[m]) what.add(other[m]);
    else if (m === 0xff90) { if (!first) break; first = false; if (u16(p + 4)) break; } else if (m === 0xff93) break;
  }
  return [...what];
}

function standard(stream, decode) {
  const [, profile, number] = /(?:ds|ht)(\d)_(?:h[tm]_)?(\d\d)/.exec(stream), hifi = stream.startsWith("hifi"), key = hifi ? "hifi_02" : `p${profile}_${number}`;
  const [reference, ...more] = MORE[stream] ?? [8], wrong = [];
  const check = (what, component, file, c, peak, mean) => {
    const ref = pgx(file), scale = 2 ** (ref.depth - reference), e = errors(component, ref);
    const [p, m] = [peak + Math.ceil((more[2 * c] ?? 0) * scale), mean + (more[2 * c + 1] ?? 0) * scale ** 2];
    return e.most <= p && e.mean <= m ? null : `${what}: off by up to ${e.most} (${p} allowed), squared ${e.mean.toFixed(4)} (${m})`;
  };
  if (!hifi) {
    const t = CLASS0[key], tries = [];
    for (let i = 0; i < t.length; i += 4) tries.push(check("class 0", decode(t[i + 1], true)[0], `${ISO}/reference_class0_profile${profile}/c0${key}${t[i]}.pgx`, 0, t[i + 2], t[i + 3]));
    if (tries.every(Boolean)) wrong.push(...tries);
  }
  const [halvings, ...limits] = CLASS1[key], parts = decode(halvings, false);
  for (let c = 0; 2 * c < limits.length; c++) {
    const file = hifi ? `${ISO}/reference_class1HF_profile1/${key}-${c}.pgx` : `${ISO}/reference_class1_profile${profile}/c1${key}-${c}.pgx`;
    const bad = check(`class 1, component ${c}`, parts[c], file, c, limits[2 * c], limits[2 * c + 1]); if (bad) wrong.push(bad);
  }
  return wrong;
}

// What OpenJPEG makes of the JP2 files that the committee's JPH files were made from without loss: the beginning of the pixels' SHA-256.
const JPH = {
  file1_b12: "41cae35ed1905f8f", file2_b12: "ebc52398ccb8e556", file3_b12: "f11b275bc77b00ec", file4_b12: "e0f1b55216eef5e0", file5_b12: "93fdd6ed3c35b7fd", file6_b15: "fc6415c4516e1d5c",
  file7_b19: "7f7b6f4a660953ed", file8_b11: "422f300f9d2f45d9", file9_b12: "11cb9e295f81609a",
};
const sha = (b) => createHash("sha256").update(b).digest("hex");
// OpenJPEG turns the subsampled one into RGB, and cuts off fractions where this decoder rounds.
const asRgb = (p) => p.map((_, i) => { const [y, u, v] = [p[i - (i % 3)], p[i - (i % 3) + 1] - 128, p[i - (i % 3) + 2] - 128]; return Math.max(0, Math.min(255, [y + Math.trunc(1.402 * v), y - Math.trunc(0.344 * u + 0.714 * v), y + Math.trunc(1.772 * u)][i % 3])); });

const coding = (b) => { let p = 2; while (b.readUInt16BE(p) !== 0xff52) p += 2 + b.readUInt16BE(p + 2); return { colour: b[p + 8] > 0, exact: b[p + 13] === 1 }; };
const luma = (b, parts) => {
  const { colour, exact } = coding(b), [r, g, u] = parts.map((c) => c.data); if (!colour) return parts;
  return [{ ...parts[0], data: r.map((v, i) => (exact ? (v + 2 * g[i] + u[i]) >> 2 : Math.round(0.299 * v + 0.587 * g[i] + 0.114 * u[i]))) }];
};

// OpenJPH's rule (tests/test_executables.cpp): as far from the original as its own decoder, give or take 1% of the mean squared error and 1 in the
// largest. But where that is exact, nothing else will do here.
const like = (e, mean, most) => (most ? Math.abs(mean - e.mean) <= 0.01 * (mean + 0.01) && Math.abs(most - e.most) <= 1 : !e.most);
const against = (what, parts, originals, said) => parts.flatMap((c, i) => {
  const e = errors(c, originals[i]), [mean, most] = said[i]; return like(e, mean, most) ? [] : [`component ${i} is off by up to ${e.most} (${e.mean.toFixed(4)} squared), ${what} by ${most} (${mean})`];
});
const same = (what, a, b) => (Buffer.compare(a, b) ? [`other pixels than ${what}`] : []);

const numbers = (l) => l.trim().split(/[ ,]+/).map(Number);
// Each suite: its streams, and what is wrong with a decoded one. `decode(halvings)` gives its image, `decode(halvings, name)` another one's.
const TESTS = {
  "JPEG committee, HTJ2K sets": {
    files: () => ["htj2k_bsets_profile0", "htj2k_bsets_profile1", "codestreams_hifi"].flatMap((d) => list(`${ISO}/${d}`, /(ds\d_h._\d\d_b\d+|hifi_ht1_02)\.j2k$/)),
    judge: (stream, decode, b) => standard(stream, (halvings, first) => (first ? luma(b, split(decode(halvings))) : split(decode(halvings)))),
  },
  "JPEG committee, JPH files": {
    files: () => list(`${ISO}/testfiles_jph`, /\.jph$/),
    judge(stream, decode) {
      const [, n, bits] = /file(\d+)_b(\d+)/.exec(stream), a = decode(0);
      if (JPH[stream]) return sha(n === "3" ? asRgb(a.pixels) : a.pixels).startsWith(JPH[stream]) ? [] : ["other pixels than OpenJPEG's"];
      // The shortened ones: what the committee's decoder lost. File 2 has its components in another order there, and file 9 is compared in the colours of its palette.
      const said = readFileSync(`${ISO}/testfiles_jph/stats_${n}.${n === "4" ? "ttx" : "txt"}`, "latin1").split(`----B=${bits}----`)[1].split("----B=")[0];
      const rows = said.split("\n").filter((l) => /^[\s\d.,inf]+$/.test(l) && /\d/.test(l)).map(numbers), [most, mean] = (a.comps === 1 && n !== "9") || n === "3" ? [0, 1].map((i) => rows.map((r) => r[i])) : rows;
      let whole = split(decode(0, Object.keys(JPH).find((k) => k.startsWith(`file${n}_`)))), parts = split(a); if (n === "2") parts.reverse(), whole.reverse();
      if (n === "9") {
        const f = readFileSync(`${ISO}/testfiles_jph/${stream}.jph`), table = f.indexOf("pclr") + 10; // after the number of entries and of columns, and their depths
        [parts, whole] = [parts, whole].map(([c]) => [0, 1, 2].map((i) => ({ ...c, data: c.data.map((v) => f[table + 3 * v + i]) })));
      }
      return against("the committee's decoder", parts, whole, parts.map((_, i) => [mean[i], most[i]]));
    },
  },
  OpenJPH: {
    files: () => list(OJPH, /\.(jph|j2c)$/),
    judge(stream, decode) {
      const all = readFileSync(`${OJPH}/mse_pae.txt`, "latin1").split("\n"), at = all.findIndex((l) => l.startsWith(`${stream}.`)), parts = split(decode(0)), was = `${OJPH}/${all[at].split(" ")[1]}`;
      return against("OpenJPH", parts, was.endsWith("yuv") ? readYuv(was, parts[0].w, parts[0].h) : pnm(was), parts.map((_, i) => numbers(all[at + 1 + i])));
    },
  },
  Cornerstone: {
    files: () => list(`${CS}/fixtures/j2c`, /\.j2c$/),
    judge(stream, decode) {
      const a = decode(0), pinned = new RegExp(`"${stream}\\.j2c".*sha256: "(\\w+)"`).exec(readFileSync(`${CS}/corpus.test.js`, "latin1"))?.[1], raw = `${CS}/fixtures/raw/${stream.split("-")[0]}.RAW`;
      const wrong = pinned && sha(a.pixels) !== pinned ? ["other pixels than Cornerstone's decoder"] : []; let was = new Uint8Array(readFileSync(raw));
      if (stream.startsWith("CT2-")) was = Int16Array.from(new Int16Array(was.buffer), (v) => (v + 32768) >> 4);
      if (stream === "CT2-gray8") was = Uint8Array.from(was);
      // Cornerstone's encoder takes the rows of an image in the wrong order if there is no colour transform. Its decoder does, too, so it does not notice.
      if (stream === "US1-color-nct") was = was.map((_, i) => { const y = Math.floor(i / 3 / a.w), x = Math.floor(i / 3) % a.w, line = (i % 3) * a.h + y; return was[3 * (Math.floor(line / 3) * a.w + x) + (line % 3)]; });
      return stream === "MG1" ? wrong : [...wrong, ...same("the original", a.pixels, new Uint8Array(was.buffer))]; // its original has another size
    },
  },
  "Cornerstone3D, DICOM": {
    files: () => list(CS3D, /HTJ2KLossless.*\.dcm$/),
    judge(stream, decode) {
      const plain = readFileSync(join(CS3D, stream.startsWith("CT") ? "CTImage.dcm_LittleEndianExplicitTransferSyntax_1.2.840.10008.1.2.1.dcm" : "ColorImage.dcm"));
      return plain.includes(decode(0).pixels) ? [] : ["other pixels than in the uncompressed file"];
    },
  },
  OpenJPEG: {
    files: () => list(`${OPJ}/htj2k`, /\.(j2k|jph|jhc)$/),
    judge(stream, decode) {
      const a = decode(0); if (stream.startsWith("byte")) return sha(a.pixels).startsWith("b55a841b7b95be90") ? [] : ["other pixels than OpenJPEG's"];
      return against("OpenJPEG", [split(a)].map(joined), [pnm(`${OPJ}/Bretagne1.ppm`)].map(joined), [stream.endsWith("lossy") ? [0.510128, 4] : [0, 0]]);
    },
  },
  Grok: {
    files: () => list(GROK, /\.j2k$/),
    judge: (stream, decode) => against("OpenJPEG", [split(decode(0))].map(joined), [pnm(`${OPJ}/Bretagne2.ppm`)].map(joined), [stream.endsWith("lossy") ? [0.556228, 4] : [0, 0]]),
  },
};
function joined(parts) {
  const { w, h, depth, data } = parts[0], all = new Int32Array(parts.length * data.length); parts.forEach((c, i) => all.set(c.data, i * data.length)); return { w, h: h * parts.length, depth, data: all };
}

async function main() {
  if (!existsSync(SUITES)) { console.log("SKIPPED: scripts/fetch-suites.sh gets the suites"); return 0; }
  const module = await createDecoder(readFileSync("build/dist/htj2k.wasm")), dir = mkdtempSync(join(tmpdir(), "conformance-")), verbose = process.argv.includes("-v");
  const BUILDS = {
    wasm(b, reduce) {
      try {
        const { width: w, height: h, components: comps, bits: depth, signed, pixels } = module.decode(b, { reduce }); return { w, h, comps, depth, signed, pixels: new Uint8Array(pixels.buffer, pixels.byteOffset, pixels.byteLength) };
      } catch (e) { if (e instanceof FrameError) return e.reason; throw e; }
    },
    native(b, reduce) {
      const file = join(dir, "frame.j2c"); writeFileSync(file, b);
      const { status, stdout, error } = spawnSync("build/rivals/frames", ["decode", "build/rivals/native/blood.dylib", file, reduce], { maxBuffer: 2 ** 30 }); if (error) throw error; if (status) return "unsupported";
      const all = new Uint8Array(stdout), [w, h, comps, depth, signed] = new Uint32Array(all.buffer, 0, 5); return { w, h, comps, depth, signed, pixels: all.slice(20) };
    },
  };
  const alike = (a, b) => typeof a === "object" && typeof b === "object" && ["w", "h", "comps", "depth", "signed"].every((k) => +a[k] === +b[k]) && !Buffer.compare(a.pixels, b.pixels);
  const spoilt = (a, much) => { const pixels = a.pixels.slice(), all = samples(pixels, a.depth, a.signed); if (much) for (let i = 0; i < all.length; i++) all[i] ^= 1 << (a.depth - 3); else all[all.length >> 1] ^= 1; return { ...a, pixels }; };
  const total = { streams: 0, decoded: 0, single: 0, bad: 0 };
  for (const [title, { files, judge }] of Object.entries(TESTS)) {
    const why = {}, paths = new Map(files().map((f) => [name(f), f])), load = (stream) => codestream(readFileSync(paths.get(stream))); let decoded = 0, single = 0, bad = 0;
    for (const stream of paths.keys()) {
      const b = load(stream), no = beyond(b), said = [], kept = {};
      for (const [build, decode] of Object.entries(BUILDS)) {
        const mine = (kept[build] = {}), image = (halvings, other = stream) => (mine[`${halvings} ${other}`] ??= decode(load(other), halvings)), first = image(0);
        if (typeof first === "string") { if (first !== "unsupported") said.push(`${build}: ${first}`); else if (!no.length) said.push(`${build}: refused, but htj2k/README.md promises all that it needs`); continue; }
        if (no.length) { said.push(`${build}: decoded in spite of ${no.join(", ")}`); continue; }
        // The same pixels need no second opinion.
        if (build === "native" && Object.entries(kept.wasm).every(([key, a]) => { const [halvings, other] = key.split(" "); return alike(a, image(+halvings, other)); })) continue;
        said.push(...judge(stream, image, b).map((w) => `${build}: ${w}`));
        if (build === "native" || said.length) continue;
        // Limits that let everything pass would say nothing. The committee's can be 0 for a lossy stream, too.
        const noticed = (much) => judge(stream, (halvings, other) => (other ? image(halvings, other) : spoilt(image(halvings), much)), b).length > 0;
        decoded++; if ((coding(b).exact || stream.startsWith("ds")) && noticed(false)) single++; else if (!noticed(true)) said.push("its limits let a spoilt image pass");
      }
      for (const n of no) why[n] = (why[n] ?? 0) + 1;
      if (said.length) { bad++; console.log(`FAIL ${title}, ${stream}: ${said.join("; ")}`); } else if (verbose) console.log(`     ${stream}: ${no.length ? `refused: ${no.join(", ")}` : "ok"}`);
    }
    const refused = Object.entries(why).sort((a, b) => b[1] - a[1]).map(([n, k]) => `${n} ${k}`).join(", ");
    console.log(`${bad ? "FAIL" : "ok  "} ${title}: ${decoded} of ${paths.size} decoded${refused ? `; the others have what htj2k/README.md rules out: ${refused}` : ""}`);
    total.streams += paths.size; total.decoded += decoded; total.single += single; total.bad += bad;
  }
  rmSync(dir, { recursive: true });
  console.log(`${total.bad ? "FAILED" : "ok"}: ${total.decoded} of ${total.streams} streams decoded, by the module and natively, within what their suites allow. One wrong sample would be noticed in ${total.single} of them`);
  return total.bad ? 1 : 0;
}
if (process.argv[1]?.endsWith("conformance.mjs")) process.exitCode = await main();
