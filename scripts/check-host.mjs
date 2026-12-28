// Checks web/htj2k.mjs, the part of the decoder that applications call: every way to hand over a module and a frame, the type and
// place of the pixels, every smaller size and how much of a frame it takes, and what is left after errors.
//   node scripts/check-host.mjs
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openjph } from "../bench/frame.mjs";
import { createDecoder, FrameError } from "../web/htj2k.mjs";
import { encode } from "./fuzz-frames.mjs";

// The frames that Blood's tests use, with the pixels they must give at each size. See `Fixture` in htj2k/src/codec_tests.blood.
const file = readFileSync("htj2k/testdata/frames.bin"), wasm = readFileSync("build/dist/htj2k.wasm"), frames = [], padded = (n) => (n + 3) & ~3;
for (let at = 0; at < file.length; ) {
  const [length, wide, loose, n] = [0, 4, 8, 12].map((o) => file.readUInt32LE(at + o)), start = at + 16 + 4 * n, sizes = [];
  let from = start + padded(length);
  for (let i = 0; i < n; i++) { const size = file.readUInt32LE(at + 16 + 4 * i); sizes.push(file.subarray(from, from + size)); from += padded(size) + 4; }
  frames.push({ bytes: file.subarray(start, start + length), sizes, wide, loose });
  at = from;
}
const raw = (p) => Buffer.from(p.buffer, p.byteOffset, p.byteLength), seen = new Set(), fails = (reason, status, call) =>
  assert.throws(call, (e) => e instanceof FrameError && e.reason === reason && e.status === status && e.message.includes(reason));
const SOT = Buffer.from([0xff, 0x90, 0, 10]), header = (b) => b.subarray(0, b.indexOf(SOT) + 12);
const decoder = await createDecoder(wasm); let count = 0, told = 0;
for (const { bytes, sizes, loose } of frames) {
  const ends = decoder.breakpoints(bytes); let last;
  assert.equal(ends.length, sizes.length); assert.ok(ends.every((n, i) => n > 0 && n <= (i ? ends[i - 1] - 1 : bytes.length)));
  // Halving more often than a frame allows gives the smallest size that it does.
  for (let reduce = 0; reduce <= sizes.length; reduce++) {
    const most = Math.min(reduce, sizes.length - 1), pixels = sizes[most], r = decoder.decode(bytes, { reduce }), { pixels: got, ...info } = r;
    assert.deepEqual(decoder.info(bytes, { reduce }), info); assert.equal(info.levels, sizes.length - 1); assert.equal(info.reduce, most);
    if (last) assert.deepEqual([info.width, info.height], reduce === most ? [(last.width + 1) >> 1, (last.height + 1) >> 1] : [last.width, last.height]);
    last = info;
    assert.equal(got.constructor.name, `${info.signed ? "Int" : "Uint"}${info.bits > 16 ? 32 : info.bits > 8 ? 16 : 8}Array`); seen.add(got.constructor.name);
    assert.equal(got.length, info.width * info.height * info.components);
    if (loose) { const want = new got.constructor(new Uint8Array(pixels).buffer); assert.ok(got.length === want.length && got.every((v, i) => Math.abs(v - want[i]) <= 1)); } else assert.deepEqual(raw(got), pixels);
    // The bytes that a size needs are enough, and one less is not.
    assert.deepEqual(raw(decoder.decode(bytes.subarray(0, ends[most]), { reduce }).pixels), raw(got));
    fails("incomplete", 4, () => decoder.decode(bytes.subarray(0, ends[most] - 1), { reduce }));
    // Into memory that the caller owns, in the middle of a buffer, and in stripes.
    const target = new Uint8Array(got.byteLength + 32).fill(0x5a), placed = decoder.decode(bytes, { reduce, target: target.subarray(16) }).pixels;
    assert.equal(placed.buffer, target.buffer); assert.deepEqual(raw(placed), raw(got));
    assert.ok([...target.subarray(0, 16), ...target.subarray(16 + got.byteLength)].every((v) => v === 0x5a));
    const parts = []; let next = 0; const row = got.byteLength / info.height;
    assert.deepEqual(decoder.decodeRows(bytes, (rows, y, i) => { assert.equal(y, next); assert.deepEqual(i, info); next += rows.length / row; parts.push(Buffer.from(rows)); }, { reduce }), info);
    assert.equal(next, info.height); assert.deepEqual(Buffer.concat(parts), raw(got));
    count++;
  }
  // What the header alone tells is right, if it tells anything.
  for (const [i, n] of decoder.breakpoints(header(bytes)).entries()) if (n !== undefined) { assert.equal(n, ends[i]); told++; }
}
assert.ok(told > 10); assert.deepEqual([...seen].sort(), ["Int16Array", "Int32Array", "Int8Array", "Uint16Array", "Uint32Array", "Uint8Array"]);

const { bytes, sizes: [pixels] } = frames.find((f) => !f.loose && f.bytes.length > 2000), good = async (d) => assert.deepEqual(raw((await d).decode(bytes).pixels), pixels);
// Every kind of source, of input, and of second argument.
const module = await WebAssembly.compile(wasm);
for (const source of [module, Promise.resolve(wasm), new Uint8Array(wasm).buffer, new Response(wasm), Promise.resolve(new Response(wasm))]) await good(createDecoder(source));
for (const input of [new Uint8Array(bytes).buffer, new DataView(new Uint8Array(bytes).buffer), new Uint8Array([7, ...bytes, 7]).subarray(1, bytes.length + 1)]) assert.deepEqual(raw(decoder.decode(input).pixels), pixels);
for (const options of [undefined, null, {}, { reduce: 0 }, { target: undefined }, new ArrayBuffer(pixels.length), new Uint8Array(pixels.length), new Uint16Array(pixels.length)]) {
  const got = decoder.decode(bytes, options).pixels; assert.deepEqual(raw(got), pixels);
  if (options?.byteLength) assert.equal(got.buffer, options.buffer ?? options);
}
// Colour of half the width comes at full width, and as RGB on request, by both functions. Other frames do not change.
{
  const half = frames.find((f) => !f.loose && f.bytes.readUInt32BE(45) === 0x07020107), grey = frames.find((f) => decoder.info(f.bytes).components === 1), was = decoder.decode(half.bytes), rgb = decoder.decode(half.bytes, { rgb: true });
  assert.deepEqual([was.subsampled, rgb.subsampled, decoder.info(half.bytes).subsampled, decoder.info(grey.bytes).subsampled], [true, true, true, false]);
  for (let y = 0; y < was.height; y++) for (let x = 1; x < was.width; x += 2) { const i = 3 * (y * was.width + x); assert.deepEqual(was.pixels.slice(i + 1, i + 3), was.pixels.slice(i - 2, i)); }
  was.pixels.forEach((_, i) => { const [y, u, v] = was.pixels.subarray(i - (i % 3)), want = [y + 1.402 * (v - 128), y - 0.344136 * (u - 128) - 0.714136 * (v - 128), y + 1.772 * (u - 128)][i % 3]; assert.ok(Math.abs(rgb.pixels[i] - Math.max(0, Math.min(255, want))) <= 0.51); });
  const parts = []; decoder.decodeRows(half.bytes, (rows) => { parts.push(Buffer.from(rows)); }, { rgb: true }); assert.deepEqual(Buffer.concat(parts), raw(rgb.pixels)); assert.notDeepEqual(raw(rgb.pixels), raw(was.pixels));
  assert.deepEqual(raw(decoder.decode(grey.bytes, { rgb: true }).pixels), raw(decoder.decode(grey.bytes).pixels));
}
for (const reduce of [-1, NaN, "x"]) assert.throws(() => decoder.decode(bytes, { reduce }), RangeError);

// The lengths of tile-parts in every form that the standard has, in the only frame here with some for each size. In two markers they
// could be in any order, so they are not used.
const split = frames.find((f) => { const h = header(f.bytes), n = f.bytes.toString("latin1").split(SOT.toString("latin1")).length - 1; return h.includes(Buffer.from([0xff, 0x55])) && n === f.sizes.length; });
{
  const b = split.bytes, at = b.indexOf(Buffer.from([0xff, 0x55])), size = b.readUInt16BE(at + 2), n = split.sizes.length, ends = decoder.breakpoints(b); assert.equal(size, 4 + 6 * n);
  const marker = (index, wide, from = 0, to = n) => {
    const out = Buffer.alloc(6 + (to - from) * (index + wide)); out.writeUInt16BE(0xff55, 0); out.writeUInt16BE(out.length - 2, 2); out[4] = from ? 1 : 0; out[5] = (index << 4) | (wide === 4 ? 64 : 0);
    for (let i = from; i < to; i++) { const e = 6 + (i - from) * (index + wide); if (index) out.writeUIntBE(i, e, index); out.writeUIntBE(b.readUInt32BE(at + 8 + 6 * i), e + index, wide); }
    return out;
  };
  const using = (...markers) => { const made = Buffer.concat([b.subarray(0, at), ...markers, b.subarray(at + 2 + size)]); return { made, by: made.length - b.length }; };
  for (const index of [0, 1, 2]) for (const wide of [2, 4]) {
    const { made, by } = using(marker(index, wide)), want = ends.map((e) => e + by);
    assert.deepEqual(decoder.breakpoints(header(made)), want); assert.deepEqual(decoder.breakpoints(made), want);
  }
  for (const { made, by } of [using(), using(marker(2, 4, 0, 2), marker(2, 4, 2))]) {
    assert.ok(decoder.breakpoints(header(made)).every((e) => e === undefined)); assert.deepEqual(decoder.breakpoints(made), ends.map((e) => e + by));
  }
  // Wrong lengths cost time at most: the frame still decodes, and still knows better where each size ends.
  for (const by of [-9, 9]) {
    const wrong = Buffer.from(b); for (let i = 0; i < n; i++) wrong.writeUInt32BE(wrong.readUInt32BE(at + 8 + 6 * i) + by, at + 8 + 6 * i);
    assert.deepEqual(decoder.breakpoints(wrong), ends); for (let reduce = 0; reduce < n; reduce++) assert.deepEqual(raw(decoder.decode(wrong, { reduce }).pixels), split.sizes[reduce]);
  }
}

// How much of a long frame is handed over. Comments make it long: some in the header, some before each part of the image.
class Watched extends Uint8Array { subarray(from, to) { this.most = Math.max(this.most ?? 0, to); return super.subarray(from, to); } }
{
  const comment = Buffer.alloc(60002); comment.writeUInt32BE(0xff64ea60, 0); const b = split.bytes, n = split.sizes.length;
  const long = (front, each, told) => {
    const parts = [], tlm = b.indexOf(Buffer.from([0xff, 0x55])), lengths = []; let at = b.indexOf(SOT);
    for (let i = 0; i < n; i++) { const size = b.readUInt32BE(at + 6), part = Buffer.concat([b.subarray(at, at + 12), ...Array(each).fill(comment), b.subarray(at + 12, at + size)]); part.writeUInt32BE(part.length, 6); parts.push(part); lengths.push(part.length); at += size; }
    const head = Buffer.from(header(b).subarray(0, -12)); lengths.forEach((l, i) => head.writeUInt32BE(l, tlm + 8 + 6 * i)); if (!told) head[tlm + 1] = 0x64;
    return Buffer.concat([head, ...Array(front).fill(comment), ...parts, b.subarray(at)]);
  };
  for (const front of [0, 3]) for (const told of [false, true]) {
    const whole = long(front, 2, told), ends = decoder.breakpoints(whole), start = 60002 * front; assert.ok(whole.length > 600000);
    for (let reduce = 0; reduce < n; reduce++) {
      const watched = new Watched(whole), needed = ends[reduce]; assert.deepEqual(raw(decoder.decode(watched, { reduce }).pixels), split.sizes[reduce]);
      // With lengths in the header just what is needed, or 64 KB, or what finding the end of the header took. Otherwise at most twice as much.
      const most = Math.max(told ? needed : 2 * needed, 65536, 2 * start + 131072); assert.ok(watched.most >= needed && watched.most <= (reduce ? most : whole.length), `${watched.most} of ${needed}`);
      const looked = new Watched(whole); decoder.info(looked, { reduce }); assert.ok(looked.most <= (front ? 262144 : 65536));
    }
  }
}

// Frames that are never in memory whole. Two consist of blocks of 4x4 samples. One has as many of them in a packet as it may if a window is to
// hold the packet's header. The other has more, and headers longer than a window.
{
  const { instantiate } = WebAssembly, dir = mkdtempSync(join(tmpdir(), "large-")), theirs = await openjph(); let memory;
  WebAssembly.instantiate = async (...a) => { const made = await instantiate(...a); ({ memory } = (made.instance ?? made).exports); return made; };
  const small = ["-num_decomps", "1", "-block_size", "{4,4}"], cases = [
    [1500, 700, 1, 65535, 0, ["-num_decomps", "5"]], [900, 800, 3, 255, 0, ["-num_decomps", "4", "-colour_trans", "true", "-prog_order", "LRCP"]],
    [900, 1800, 1, 65535, 700, ["-num_decomps", "3"]], [512, 512, 1, 65535, 0, small], [2000, 2000, 1, 255, 0, small],
  ];
  for (const [w, h, comps, max, quiet, args] of cases) {
    const wide = max > 255, pixels = new (wide ? Uint16Array : Uint8Array)(w * h * comps); let seed = w;
    for (let i = quiet * w; i < pixels.length; i++) { seed = Math.imul(seed ^ (seed >>> 15), 0x2c1b3c6d) + i | 0; pixels[i] = (seed >>> 11) & max; }
    const body = Buffer.from(pixels.slice().buffer); if (wide) body.swap16();
    const { bytes, why } = await encode({ seed: "large", files: [Buffer.concat([Buffer.from(`P${comps === 3 ? 6 : 5}\n${w} ${h}\n${max}\n`), body])], comps, signed: false, args: ["-reversible", "true", ...args] }, dir); assert.ok(bytes, why);
    const large = await createDecoder(wasm), empty = memory.buffer.byteLength, ends = large.breakpoints(bytes); assert.ok(bytes.length > 262144 && ends[0] <= bytes.length);
    assert.deepEqual(raw(large.decode(bytes).pixels), raw(pixels));
    const held = memory.buffer.byteLength - empty; if (args !== small) assert.ok(held < 0.75 * bytes.length, `${held} of ${bytes.length}`);
    for (let reduce = 1; reduce < ends.length; reduce++) {
      const got = large.decode(bytes.subarray(0, ends[reduce]), { reduce }), want = theirs.decode(bytes, pixels.byteLength, reduce).pixels; assert.deepEqual(raw(got.pixels), Buffer.from(want.buffer, want.byteOffset, got.pixels.byteLength));
      assert.deepEqual(raw(large.decode(bytes, { reduce }).pixels), raw(got.pixels)); fails("incomplete", 4, () => large.decode(bytes.subarray(0, ends[reduce] - 1), { reduce }));
      // Too short by a whole packet, which starts just where the data ends.
      fails("incomplete", 4, () => large.decode(bytes.subarray(0, ends[reduce]), { reduce: reduce - 1 }));
    }
    fails("incomplete", 4, () => large.decode(bytes.subarray(0, ends[0] - 1))); assert.deepEqual(raw(large.decode(bytes).pixels), raw(pixels));
    if (process.env.SIZES) console.log(`${w}x${h}x${comps}: ${bytes.length} bytes, ${held} of memory`);
  }
  WebAssembly.instantiate = instantiate; rmSync(dir, { recursive: true });
}

// Errors say why, and the next frame decodes as if nothing had happened.
const fresh = await createDecoder(wasm); // its memory has not grown yet
for (const d of [decoder, fresh]) fails("incomplete", 4, () => d.decode(new Uint8Array(0)));
fails("incomplete", 4, () => decoder.breakpoints(bytes.subarray(0, 60)));
fails("incomplete", 4, () => decoder.decode(bytes.subarray(0, bytes.length >> 1)));
fails("damaged", 1, () => decoder.decode(new Uint8Array(100)));
const layers = Buffer.from(bytes); layers[layers.indexOf(Buffer.from([0xff, 0x52])) + 7] = 2; fails("unsupported", 2, () => decoder.decode(layers));
// A header may claim any size. Neither the host nor the module may set aside memory for that many pixels before there is one.
const huge = Buffer.from(bytes); for (const at of [8, 24]) { huge.writeUInt32BE(60000, at); huge.writeUInt32BE(700, at + 4); }
const before = process.memoryUsage().arrayBuffers; assert.throws(() => decoder.decode(huge), FrameError); assert.ok(process.memoryUsage().arrayBuffers - before < 32e6);
assert.throws(() => decoder.decode(bytes, new Uint8Array(8)), RangeError);
await good(decoder);
assert.throws(() => decoder.decodeRows(bytes, () => { throw new TypeError("mine"); }), /mine/);
assert.throws(() => decoder.decodeRows(bytes, () => decoder.decode(bytes)), /another frame/);
assert.throws(() => decoder.decodeRows(bytes, () => decoder.breakpoints(bytes), { reduce: 1 }), /another frame/);
await good(decoder);
// Released, and used again before and after a new instance is ready.
const later = decoder.release(); await good(decoder); await later; await good(decoder); await decoder.release(); await good(decoder);
console.log(`ok: ${frames.length} frames at ${count} sizes through the host, what each size needs, errors, and release`);
