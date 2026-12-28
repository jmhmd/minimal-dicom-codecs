// Packs small frames and what OpenJPH makes of them into htj2k/testdata/frames.bin, for `blood test`: the held-out ones, and some of
// scripts/fuzz-frames.mjs, chosen to have every kind of content and of layout among them. Some more are drawn so that one rule
// of the decoder decides whether they come out right. Those that it has to refuse go into htj2k/testdata/refused.bin.
// OpenJPH never writes three kinds of packet that the standard allows, so those are made here.
import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openjph, isLossy } from "../bench/frame.mjs";
import { deepFrame, encode, make } from "./fuzz-frames.mjs";

// A packet's header, as bytes: none of them is followed by one above 0x7f if it is 0xff.
function stuffed(bits) {
  const out = []; let room = 0;
  for (const b of bits) { if (!room) { room = out.at(-1) === 0xff ? 7 : 8; out.push(0); } out[out.length - 1] |= b << --room; }
  if (out.at(-1) === 0xff) out.push(0);
  return Buffer.from(out);
}
// Rewrites the only packet of a frame with one code block. `planes` turns that many zero bit-planes into
// placeholder passes, three for each. `ones` pads the block until its header ends in a byte of 0xff.
function rewrite(d, { planes = 0, ones = false }) {
  const sot = d.indexOf(Buffer.from([0xff, 0x90, 0, 10])), head = d.indexOf(Buffer.from([0xff, 0x93]), sot) + 2;
  let at = head, left = 0, last = 0;
  const bit = () => { if (!left) { left = last === 0xff ? 7 : 8; last = d[at++]; } return (last >> --left) & 1; };
  if (!bit() || !bit()) throw new Error("no block");
  let zeros = 0, wide = 3, length = 0;
  while (!bit()) zeros++;
  if (bit()) throw new Error("more than one pass");
  while (bit()) wide++;
  for (let i = 0; i < wide; i++) length = length * 2 + bit();
  if (last === 0xff) at++;
  let block = d.subarray(at, at + length); const tail = d.subarray(at + length);
  if (ones) {
    // After the MagSgn segment a decoder reads ones, so ones may follow it: 0xff, then seven more.
    const end = length - ((block[length - 1] << 4) + (block[length - 2] & 15));
    const more = 255 - (length & 255);
    block = Buffer.concat([block.subarray(0, end), Buffer.from(Array.from({ length: more }, (_, i) => (i % 2 ? 0x7f : i + 1 === more ? 0 : 0xff))), block.subarray(end)]);
  }
  const write = (size) => {
    const bits = [1, 1, ...Array(zeros - planes).fill(0), 1], passes = 1 + 3 * planes, extra = Math.floor(Math.log2(3 * planes + 1));
    if (planes) bits.push(1, 1, ...(passes === 4 ? [0, 1] : [1, 1, ...[4, 3, 2, 1, 0].map((i) => ((passes - 6) >> i) & 1)])); else bits.push(0);
    bits.push(...Array(size - 3).fill(1), 0);
    for (let i = size + extra - 1; i >= 0; i--) bits.push((block.length >> i) & 1);
    return stuffed(bits);
  };
  let size = Math.max(3, block.length.toString(2).length), header = write(size);
  while (ones && header.at(-2) !== 0xff) { if (++size > 30) throw new Error("no fit"); header = write(size); }
  const made = Buffer.concat([d.subarray(0, head), header, block, tail]);
  made.writeUInt32BE(d.readUInt32BE(sot + 6) + made.length - d.length, sot + 6);
  return made;
}

// Only one band of a flat frame with one level gets a block, one of 4x32 samples with refinement passes. In three of its rows these find the only
// samples there are.
function refined(d, band) {
  const file = readFileSync("corpus/raw/x_tallref.cb"); let at = 0; const field = (i) => file.readUInt32LE(at + 4 * i), binary = (v, n) => Array.from({ length: n }, (_, i) => (v >> (n - 1 - i)) & 1);
  for (let i = 0; i < 1176; i++) at += 32 + ((field(4) + field(5) + 3) & ~3) + 4 * field(0) * field(1);
  const [w, h, missing, passes, len1, len2, causal] = [0, 1, 2, 3, 4, 5, 6].map(field), wide = 32 - Math.clz32(Math.max(len1, len2 >> 1, 4)); if (w !== 4 || h !== 32 || passes !== 3) throw new Error("another block");
  const block = [1, ...Array(missing).fill(0), 1, 1, 1, 0, 0, ...Array(wide - 3).fill(1), 0, ...binary(len1, wide), ...binary(len2, wide + 1)];
  const sot = d.indexOf(Buffer.from([0xff, 0x90, 0, 10])), head = d.indexOf(Buffer.from([0xff, 0x93]), sot) + 2, data = file.subarray(at + 32, at + 32 + len1 + len2);
  const body = Buffer.concat([Buffer.from([0]), stuffed([1, ...[0, 1, 2].flatMap((b) => (b === band ? block : [0]))]), data]), made = Buffer.concat([d.subarray(0, head), body, Buffer.from([0xff, 0xd9])]);
  made.writeUInt32BE(head - sot + body.length, sot + 6); made[made.indexOf(Buffer.from([0xff, 0x52])) + 12] |= causal << 3; return made;
}

const theirs = await openjph(), parts = [], pad = (b, more = 0) => Buffer.concat([b, Buffer.alloc((-b.length & 3) + more)]);
const frames = readdirSync("build/heldout").filter((n) => /^(small_.*|tiny|lossytiny)\.j2c$/.test(n)).sort().map((n) => [n, readFileSync(`build/heldout/${n}`)]);
const plain = readFileSync("build/heldout/small_levels0.j2c"), want = theirs.decode(plain, 1 << 20).pixels.slice(0, 61 * 47 * 2);
for (const how of [{ planes: 1 }, { planes: 2 }, { ones: true }]) {
  const made = rewrite(plain, how), r = theirs.decode(made, 1 << 20);
  if (r.status || Buffer.compare(Buffer.from(want), Buffer.from(r.pixels.slice(0, want.length)))) throw new Error(`OpenJPH reads ${JSON.stringify(how)} differently`);
  frames.push([JSON.stringify(how), made]);
}
// Each of the first ones needs more than 16 bits, but only one rule in `low_row` or `step` can tell. In the thin ones blocks are four
// samples wide, some of them empty, and a band's last block reaches past the end of its row. In those with noise some rows are zero in one
// block only, or in between others.
// Flat at both ends, or the edge of the image would count as a detail.
const ramp = (x) => Math.max(0, Math.min(1, (x - 8) / 48)), noise = (x, y) => (((x * 7919 + y * 104729) ^ (x * y * 31)) >>> 0) % 251;
const DRAWN = {
  // The blocks hold up to 16384 either way, but twice that below zero is one more than a sum can be.
  "HL": [40, 12, 1, 65535, [1, 64, 64], (x) => (~x & 1) * 16384],
  "LH": [40, 12, 1, 65535, [1, 64, 64], (x, y) => (~y & 1) * 16384],
  "LH and HH": [40, 12, 1, 65535, [1, 64, 64], (x, y) => (y & 1) * (x & 1 ? 17500 : 10000)],
  "LL": [64, 16, 1, 65535, [1, 64, 64], (x) => 65535 * ramp(x)],
  "all bands": [64, 16, 1, 65535, [1, 64, 64], (x, y) => (57535 + (y & 1) * 8000) * ramp(x)],
  "all bands, of the second level": [64, 16, 1, 65535, [2, 64, 64], (x, y) => (57535 + (y & 1) * 8000) * ramp(x)],
  "all bands, but the last block is quiet": [64, 16, 1, 65535, [1, 16, 64], (x, y) => 57535 * (1 - ramp(x)) + (y & 1) * (100 + 7900 * Math.max(0, 1 - 2 * ramp(x)))],
  "colour": [16, 8, 3, 65535, [1, 64, 64], (x, y, c) => (c === 1 ? 24000 : 41000)],
  "colour, at half the size too": [16, 8, 3, 65535, [2, 64, 64], (x, y, c) => (c === 1 ? 24000 : 41000)],
  "wide, in colour": [137, 5, 3, 255, [1, 64, 64], (x, y, c) => noise(x, y + 9 * c) >> 2],
  "thin blocks": [26, 21, 1, 255, [1, 4, 4], (x, y) => (((x >> 3) + (y >> 3)) % 3 ? noise(x, y) : 100)],
  "thin blocks, lossy": [26, 21, 1, 255, [1, 4, 4, "lossy"], (x, y) => (((x >> 3) + (y >> 3)) % 3 ? noise(x, y) : 100)],
  "thin blocks of 16 bits": [27, 37, 1, 65535, [2, 4, 8], (x, y) => (((x >> 3) + (y >> 4)) % 3 ? 257 * noise(x, y) : 100)],
  "noise on the left": [40, 24, 1, 255, [1, 8, 8], (x, y) => (x < 20 ? noise(x, y) : x === 37 && y === 1 ? 200 : 100)],
  "noise on the left, lossy": [40, 24, 1, 255, [1, 8, 8, "lossy"], (x, y) => (x < 20 ? noise(x, y) : x === 37 && y === 1 ? 200 : 100)],
  "noise at both ends, lossy": [16, 64, 1, 255, [1, 64, 64, "lossy"], (x, y) => (y < 16 || y > 40 ? noise(x, y) : 100)],
  "four components, in colour": [16, 8, 4, 65535, [1, 64, 64], (x, y, c) => 200 * noise(x, y + 9 * c)],
  "four components, in colour, lossy": [16, 8, 4, 255, [1, 64, 64, "lossy"], (x, y, c) => noise(x, y + 9 * c)],
};
for (const [name, [w, h, comps, max, [levels, xcb, ycb, lossy], at]] of Object.entries(DRAWN)) {
  const wide = max > 255, body = Buffer.alloc(w * h * comps * (wide ? 2 : 1));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < comps; c++) { const i = (y * w + x) * comps + c, v = Math.round(at(x, y, c)); if (wide) body.writeUInt16BE(v, 2 * i); else body[i] = v; }
  const args = ["-reversible", !lossy, "-num_decomps", levels, "-block_size", `{${xcb},${ycb}}`, ...(comps > 1 ? ["-colour_trans", true] : []), ...(comps === 4 ? ["-prog_order", "CPRL"] : []), ...(lossy ? ["-qstep", 0.002] : [])].map(String);
  const size = wide ? 2 : 1, file = (from, to) => Buffer.concat([Buffer.from(`P${to - from === 1 ? 5 : 6}\n${w} ${h}\n${max}\n`), body.filter((_, i) => { const c = Math.floor(i / size) % comps; return c >= from && c < to; })]);
  const at0 = mkdtempSync(join(tmpdir(), "frames-")), { bytes, why } = await encode({ seed: "drawn", files: comps === 4 ? [file(0, 3), file(3, 4)] : [file(0, comps)], comps, signed: false, args }, at0);
  rmSync(at0, { recursive: true }); if (!bytes) throw new Error(`${name}: ${why}`);
  const r = theirs.decode(bytes, 1 << 20), got = Buffer.from(r.pixels.slice(0, body.length)); if (wide) got.swap16();
  if (r.status || (!lossy && Buffer.compare(got, body))) throw new Error(`${name}: OpenJPH does not give back the original`);
  frames.push([name, bytes]);
}
// Subsampled colour lacks every second precinct of the brightness. With three of them the last one is there, with two, at the next size, it is not.
// In a narrow frame the rows that repeat the colour also fit where nothing was set aside for them, so one is wide.
for (const [w, h, x, y] of [[45, 21, 1, 0], [21, 45, 0, 1], [45, 37, 1, 1], [150, 5, 1, 0]]) for (const order of w > 100 ? ["RPCL"] : ["RPCL", "LRCP"]) {
  const planes = [0, 1, 2].map((c) => { const [a, b] = c ? [(w + x) >> x, (h + y) >> y] : [w, h]; return Buffer.from(Array.from({ length: a * b }, (_, i) => 100 + (noise(i % a, Math.floor(i / a) + 9 * c) >> 3))); });
  const args = ["-reversible", "true", "-num_decomps", "2", "-block_size", "{8,8}", "-precincts", "{16,16}", "-prog_order", order, "-dims", `{${w},${h}}`, "-num_comps", "3", "-signed", "false", "-bit_depth", "8", "-downsamp", `{1,1},{${x + 1},${y + 1}}`];
  const at0 = mkdtempSync(join(tmpdir(), "frames-")), { bytes, why } = await encode({ seed: "drawn", files: [Buffer.concat(planes)], comps: 3, signed: false, half: [x, y], args }, at0); rmSync(at0, { recursive: true }); if (!bytes) throw new Error(why);
  const { pixels, status } = theirs.decode(bytes, 1 << 20); for (let i = 0; i < w * h * 3; i++) { const c = i % 3, at = Math.floor(i / 3), [px, py] = c ? [(at % w) >> x, Math.floor(at / w) >> y] : [at % w, Math.floor(at / w)]; if (status || pixels[i] !== planes[c][py * (c ? (w + x) >> x : w) + px]) throw new Error("OpenJPH does not give back the original"); }
  frames.push([`subsampled ${x + 1}x${y + 1}, ${w} wide, ${order}`, bytes]);
}
// A frame gets in if it has something that none before it had: content with a wavelet, sample format, tile-parts, order, block shape.
const seen = new Set(), dir = mkdtempSync(join(tmpdir(), "frames-")), coded = async (f) => { const { bytes, why } = await encode(f, dir); if (!bytes) throw new Error(why); return bytes; };
// More than 16 bits: [w, h, bits, signed, [levels, xcb, ycb], sample at (x, y)], and those that the decoder has to refuse. The seeds show what is
// wrong with it if one of its rules is missing, or are small frames of a kind that these lack.
const deepOnes = async (drawn, seeds) => {
  const out = [], check = (name, bytes, pixels) => { const r = theirs.decode(bytes, 1 << 22); if (r.status || Buffer.compare(Buffer.from(r.pixels.slice(0, pixels.length)), pixels)) throw new Error(`${name}: OpenJPH does not give back the original`); out.push([name, bytes]); };
  for (const [name, [w, h, bits, signed, how, at]] of Object.entries(drawn)) {
    // OpenJPH writes unsigned samples from 2^31 on as negative ones. To have them as in the standard, they are written as signed ones, and then one
    // bit of the header is changed.
    const v = Array.from({ length: w * h }, (_, i) => at(i % w, Math.floor(i / w))), other = !signed && Math.max(...v) >= 2 ** 31, f = other ? deepFrame(Int32Array.from(v, (v) => v - 2 ** 31), [w, h], bits, true, how) : deepFrame((signed ? Int32Array : Uint32Array).from(v), [w, h], bits, signed, how);
    const bytes = await coded({ seed: "drawn", ...f }); if (other) bytes[42] &= 127; check(name, bytes, other ? Buffer.from(Uint32Array.from(v).buffer) : f.pixels);
  }
  for (const seed of seeds) { const f = make(seed); check(`deep ${seed}`, await coded(f), f.pixels); }
  return out;
};
frames.push(...await deepOnes({
  "dose": [44, 37, 32, false, [3, 64, 64], (x, y) => { const r = Math.hypot(x - 20, y - 17); return r > 15 ? 0 : Math.round(2 ** 20 * (r < 6 ? 1 : (15.5 - r) / 9.5)) + noise(x, y); }],
  "a wide block of 32 bits": [600, 2, 32, false, [1, 512, 8], noise],
}, [46863, 225343, 95183, 50527, 231391, 27999, 225551, 102607]));
// Of twice the size, with nothing in the bands that this takes.
const between = (at) => (x, y) => { const to = (i, f) => (i & 1 ? Math.floor((f(i >> 1) + f(Math.min(7, (i >> 1) + 1))) / 2) : f(i >> 1)); return to(y, (y) => to(x, (x) => at(x, y))); }, high = 2 ** 30 - 2 ** 28 - 20;
const refused = await deepOnes({
  // Taken for small ones, the bright samples would still come out right, but not the one between them and the dark ones.
  "bright beside dark": [16, 2, 32, false, [1, 64, 64], (x) => (x < 7 ? 0 : x > 7 ? 2 ** 32 - 1 : 2 ** 31 - 1)],
  "from 2^31 on": [16, 2, 32, false, [1, 64, 64], () => 2 ** 31 + 5],
  "HL": [16, 16, 31, false, [2, 64, 64], between((x) => high + (x & 1) * 2 ** 29)],
  "LH": [16, 16, 31, false, [2, 64, 64], between((x, y) => high + (y & 1) * 2 ** 29)],
  "a row of blocks that is too long": [2048, 3, 32, false, [1, 1024, 4], noise],
}, [113215, 163679, 134639, 103455, 225055]);
{ // Four bits, but the header says that they are the highest of 37.
  const bytes = await coded({ seed: "drawn", files: [Buffer.concat([Buffer.from("P5\n8 8\n15\n"), Buffer.from(Array.from({ length: 64 }, (_, i) => noise(i & 7, i >> 3) & 15))])], comps: 1, signed: false, args: ["-reversible", "true", "-num_decomps", "0"] }), qcd = bytes.indexOf(Buffer.from([0xff, 0x5c]));
  bytes[42] = 31; bytes[qcd + 4] = 7 << 5; bytes[qcd + 5] = 31 << 3; refused.push(["the highest bits only", bytes]);
}
for (const lossy of [false, true]) {
  const args = ["-reversible", `${!lossy}`, "-num_decomps", "1", ...(lossy ? ["-qstep", "0.00002"] : [])], flat = await coded({ seed: "flat", files: [Buffer.concat([Buffer.from("P5\n8 64\n65535\n"), Buffer.from(Array(1024).fill(0).map((_, i) => (i & 1 ? 0 : 128)))])], comps: 1, signed: false, args });
  for (const band of lossy ? [0, 2] : [1]) frames.push([`refined, in band ${band}${lossy ? ", lossy" : ""}`, refined(flat, band)]);
}
// Only these need a bound to hold for exactly the rows that it was measured on.
for (const seed of [2328, 3128, 13064]) frames.push([`spot ${seed}`, await coded(make(seed))]);
for (const thin of [false, true]) for (let seed = 1; seed < 4000; seed++) {
  const f = make(seed), size = f.pixels.length, has = (o) => f.args[f.args.indexOf(o) + 1], [across, down] = f.half;
  if (size < 300 || size > (thin ? 3000 : 6000) || (f.levels === 0 && !thin) || f.kind === "spot" || f.deep || thin !== across + down > 0) continue;
  const [, w, h, , bits] = /^(\d+)x(\d+)x(\d+) (\d+)/.exec(f.what).map(Number), block = has("-block_size").slice(1, -1).split(",").map(Number);
  if (w < 6 || h < 6) continue;
  const order = has("-prog_order"), traits = thin
    ? [`half ${f.half} ${f.lossless}`, `half ${order}`, `half ${f.levels > 0} ${bits > 8}`, `half ${f.steps.length} steps`, `half ${f.lossless && bits > 14 && ["late", "limits", "extremes"].includes(f.kind)}`]
    : [`${f.kind} ${f.lossless} ${bits > 14}`, `${f.comps} ${bits > 8} ${f.signed}`, `parts ${f.args.includes("-tileparts") && has("-tileparts")}`, `order ${order}`, `thin ${block[0] < 8} ${block[1] < 8}`, `levels ${f.levels}`];
  if (traits.every((t) => seen.has(t))) continue;
  const { bytes } = await encode(f, dir); if (!bytes) continue;
  traits.forEach((t) => seen.add(t)); frames.push([`fuzz ${seed}`, bytes]);
}
rmSync(dir, { recursive: true });
// For each frame: its coded length, bytes per sample, 1 if lossy, how many sizes it can be decoded at and how long its pixels are at each
// of them; then the coded frame, and the pixels at every size, the full one first.
for (const [name, bytes] of frames) {
  const cod = bytes.indexOf(Buffer.from([0xff, 0x52])), images = []; let wide;
  for (let reduce = 0; reduce <= bytes[cod + 9]; reduce++) {
    const r = theirs.decode(bytes, 1 << 20, reduce); if (r.status) throw new Error(`${name}, reduced ${reduce} times`);
    wide = r.depth > 16 ? 4 : r.depth > 8 ? 2 : 1; images.push(Buffer.from(r.pixels.slice(0, r.w * r.h * r.comps * wide)));
  }
  const words = [bytes.length, wide, isLossy(bytes) ? 1 : 0, images.length, ...images.map((i) => i.length)], head = Buffer.alloc(4 * words.length);
  words.forEach((v, i) => head.writeUInt32LE(v, 4 * i));
  parts.push(head, pad(bytes), ...images.map((i) => pad(i, 4)));
}
writeFileSync("htj2k/testdata/frames.bin", Buffer.concat(parts)); console.log(`${frames.length} frames, and ${refused.length} to refuse`);
// Each has its length, and how many smaller sizes have to be refused, too.
writeFileSync("htj2k/testdata/refused.bin", Buffer.concat(refused.flatMap(([name, bytes]) => { const head = Buffer.alloc(8); head.writeUInt32LE(bytes.length); head.writeUInt32LE(name === "from 2^31 on" ? 1 : 0, 4); return [head, pad(bytes)]; })));
 if (process.env.LIST) console.log(frames.map(([name, b]) => `${name}: ${b.length} bytes`).join("\n"));
