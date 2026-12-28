// Checks build/dist/jxl.wasm through web/jxl.mjs, the part of the JPEG XL decoder that applications call.
//   node scripts/check-jxl.mjs                        every way to hand over a module and a file, every size and how much of a file it takes, errors
//   node scripts/check-jxl.mjs same                   the whole corpus gives the same pixels as the native library, whose hashes scripts/verify-jxl.sh leaves behind
//   node scripts/check-jxl.mjs damage [COUNT] [SEED]  files of the corpus with random damage give an error or a picture, never a trap, and never take long, and
//                                                     the same file without damage is right afterwards
//   node scripts/check-jxl.mjs starts [COUNT] [SEED]  the same without the last part, for what the 1:8 image needs: most of a file's structure in few bytes
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { codestream, hash } from "../bench/jxl/common.mjs";
import { createDecoder, FrameError } from "../web/jxl.mjs";

const wasm = readFileSync("build/dist/jxl.wasm"), CORPUS = "build/jxl/corpus", [, , what, first, second] = process.argv;
const fails = (reason, status, call) => assert.throws(call, (e) => e instanceof FrameError && e.reason === reason && e.status === status && e.message.includes(reason));

function box(kind, ...parts) {
  const body = Buffer.concat(parts), head = Buffer.alloc(8);
  head.writeUInt32BE(8 + body.length); head.write(kind, 4, "latin1");
  return Buffer.concat([head, body]);
}
const START = Buffer.concat([box("JXL ", Buffer.from([13, 10, 0x87, 10])), box("ftyp", Buffer.from("jxl \0\0\0\0jxl ", "latin1"))]), index = (n) => Buffer.from([n >>> 24, 0, 0, n & 255]);

async function host() {
  const file = readFileSync("jxl/testdata/frames.bin"), pictures = [];
  for (let at = 0; at < file.length; ) {
    const [length, ...hashes] = [0, 4, 8, 12, 16].map((o) => file.readUInt32LE(at + o));
    pictures.push({ bytes: file.subarray(at + 20, at + 20 + length), hashes });
    at += 20 + length + (-length & 3);
  }
  const decoder = await createDecoder(wasm), turns = new Set(); let count = 0;
  for (const { bytes, hashes } of pictures) {
    if (!hashes[0]) { for (const reduce of [0, 3]) fails("unsupported", 2, () => decoder.decode(bytes, { reduce })); continue; }
    // As it is, in one box, in two with another between, in a box whose size is left open, and in one with a long size.
    const cut = 20, long = Buffer.concat([Buffer.from([0, 0, 0, 1]), Buffer.from("jxlc"), Buffer.alloc(8), bytes]); long.writeBigUInt64BE(BigInt(long.length), 8);
    const open = box("jxlc", bytes); open.writeUInt32BE(0);
    const files = [[bytes, () => 0], [Buffer.concat([START, box("jxlc", bytes)]), () => 40], [Buffer.concat([START, box("jxlp", index(0), bytes.subarray(0, cut)), box("jbrd", Buffer.alloc(77)), box("jxlp", index(0x80000001), bytes.subarray(cut)), box("Exif", Buffer.alloc(9))]), (n) => (n <= cut ? 44 : 44 + 85 + 12)], [Buffer.concat([START, open]), () => 40], [Buffer.concat([START, long]), () => 48]];
    const whole = decoder.info(bytes), ends = decoder.breakpoints(bytes);
    assert.ok(ends.every((n, i) => n > 0 && n <= (i ? ends[i - 1] : bytes.length))); turns.add(whole.orientation);
    for (const [form, shift] of files) {
      assert.deepEqual(decoder.breakpoints(form), ends.map((n) => n + shift(n)));
      for (let reduce = 0; reduce < 5; reduce++) {
        const size = Math.min(reduce, 3), { pixels, ...info } = decoder.decode(form, { reduce }), half = (n) => Math.ceil(n / 2 ** size), end = ends[size] + shift(ends[size]);
        assert.deepEqual(info, { ...whole, width: half(whole.width), height: half(whole.height), reduce: size }); assert.deepEqual(decoder.info(form, { reduce }), info);
        assert.equal(pixels.length, info.width * info.height * info.components); assert.equal(hash(pixels), hashes[size]);
        // The bytes that a size needs are enough, and one less is not.
        assert.equal(hash(decoder.decode(form.subarray(0, end), { reduce }).pixels), hashes[size]);
        fails("incomplete", 4, () => decoder.decode(form.subarray(0, end - 1), { reduce }));
        count++;
      }
    }
    for (const form of [bytes, files[2][0]]) for (let n = 0; n < Math.min(ends[3], 400); n++) fails("incomplete", 4, () => decoder.decode(form.subarray(0, n), { reduce: 3 }));
  }

  assert.deepEqual([...turns].sort(), [1, 6]);

  const { bytes, hashes: [want] } = pictures[0], good = async (d) => assert.equal(hash((await d).decode(bytes).pixels), want);
  const module = await WebAssembly.compile(wasm);
  for (const source of [module, Promise.resolve(wasm), new Uint8Array(wasm).buffer, new Response(wasm), Promise.resolve(new Response(wasm))]) await good(createDecoder(source));
  for (const input of [new Uint8Array(bytes).buffer, new DataView(new Uint8Array(bytes).buffer), new Uint8Array([7, ...bytes, 7]).subarray(1, bytes.length + 1)]) assert.equal(hash(decoder.decode(input).pixels), want);
  const size = decoder.decode(bytes).pixels.length, room = new Uint8Array(size + 32).fill(0x5a);
  assert.equal(decoder.decode(bytes, { target: room.subarray(16) }).pixels.buffer, room.buffer); assert.equal(hash(room.subarray(16, 16 + size)), want);
  assert.ok([...room.subarray(0, 16), ...room.subarray(16 + size)].every((v) => v === 0x5a));
  for (const reduce of [-1, NaN, "x"]) assert.throws(() => decoder.decode(bytes, { reduce }), RangeError);

  // Errors say why, and the next file decodes as if nothing had happened.
  fails("incomplete", 4, () => decoder.decode(new Uint8Array(0)));
  fails("damaged", 1, () => decoder.decode(new Uint8Array(100)));
  fails("damaged", 1, () => decoder.decode(Buffer.concat([bytes.subarray(0, bytes.length - 40), Buffer.alloc(40, 0xa5)])));
  await good(decoder);
  // Released, and used again before and after a new instance is ready.
  const later = decoder.release(); await good(decoder); await later; await good(decoder); await decoder.release(); await good(decoder);
  console.log(`ok: ${pictures.length} pictures at ${count} sizes through the host, what each size needs, containers, errors, and release`);
}

const known = () => readFileSync(`${CORPUS}/hashes.txt`, "utf8").trim().split("\n").map((line) => line.match(/^hash (\S+) (\d+) (\d+) (\d+) (\d+)$/).slice(1));

async function same() {
  const decoder = await createDecoder(wasm); let files = 0, wrong = 0;
  for (const [name, ...hashes] of known()) {
    const bytes = readFileSync(`${CORPUS}/${name}.jxl`); files++;
    for (let reduce = 0; reduce < 4; reduce++) if (hash(decoder.decode(bytes, { reduce }).pixels) !== +hashes[reduce]) { console.log(`${name} at 1:${1 << reduce} differs`); wrong++; }
  }
  assert.ok(files > 0 && wrong === 0, `${wrong} pictures differ`);
  console.log(`ok: ${files} files give the same pixels as the native library, at every size`);
}

// Random numbers below n. A failure can be seen again from the state before it.
let s = +(second ?? 1);
const below = (n) => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), s | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) % n; };
const small = () => readdirSync(CORPUS).filter((n) => n.endsWith(".jxl") && statSync(`${CORPUS}/${n}`).size < 40000);
const harm = (bytes, at) => { bytes[at] = below(2) ? below(256) : bytes[at] ^ (1 << below(8)); };

async function damage() {
  const names = small(), right = new Map(known().map(([name, ...hashes]) => [`${name}.jxl`, hashes])), ended = {}; let slowest = 0, decoder = await createDecoder(wasm);
  for (let i = 0; i < +(first ?? 3000); i++) {
    const name = names[below(names.length)], whole = codestream(readFileSync(`${CORPUS}/${name}`)), bytes = Buffer.from(whole), from = s;
    // Headers and tables come first, and most of what can go wrong is there.
    const area = [bytes.length, 60, 300, 2000][below(4)];
    for (let k = 1 + below(6); k > 0; k--) harm(bytes, below(Math.min(area, bytes.length)));
    const input = below(4) ? bytes : bytes.subarray(0, below(bytes.length)), reduce = below(4), start = performance.now(); let end = "a picture";
    try { decoder.decode(input, { reduce }); } catch (e) { if (!(e instanceof FrameError)) throw new Error(`${name}, picture ${i}, seed ${from}: ${e.message}`, { cause: e }); end = e.reason; }
    slowest = Math.max(slowest, performance.now() - start); ended[end] = (ended[end] ?? 0) + 1;
    if (right.has(name)) assert.equal(hash(decoder.decode(whole, { reduce }).pixels), +right.get(name)[reduce], `${name} at 1:${1 << reduce} is wrong after picture ${i}, seed ${from}`);
    if (i % 500 === 499) decoder = await createDecoder(wasm);
  }
  assert.ok(slowest < 5000, `one took ${slowest} ms`);
  console.log(`ok: ${Object.entries(ended).map(([k, n]) => `${n} ${k}`).join(", ")}; the slowest took ${slowest.toFixed(0)} ms`);
}

async function starts() {
  const decoder = await createDecoder(wasm), count = +(first ?? 200000), files = []; let shown = 0;
  for (const name of small()) {
    const whole = codestream(readFileSync(`${CORPUS}/${name}`));
    try { files.push([name, whole.subarray(0, decoder.breakpoints(whole)[3])]); } catch { /* One that has to be refused. */ }
  }
  for (let i = 0; i < count; i++) {
    const from = s, [name, start] = files[below(files.length)], bytes = Buffer.from(start), near = below(Math.min(400, bytes.length));
    for (let k = 1 + below(4); k > 0; k--) harm(bytes, Math.min(bytes.length - 1, near + below(24)));
    try { decoder.decode(bytes, { reduce: 3 }); shown++; } catch (e) { if (!(e instanceof FrameError)) throw new Error(`${name}, picture ${i}, seed ${from}: ${e.message}`, { cause: e }); }
  }
  console.log(`ok: ${count} damaged starts, ${shown} of them still pictures`);
}

if (!what) await host();
else if (!existsSync(CORPUS)) console.log("skipped: there is no corpus, see bench/jxl/make-corpus.py");
else await { same, damage, starts }[what]();
