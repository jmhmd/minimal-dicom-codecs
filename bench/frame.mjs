// Whole frames: the module that ships against OpenJPH, both as WebAssembly.
//   node bench/frame.mjs verify|bench [-r ROUNDS] [-s REDUCE] FILE...
// BYTES: pixels to decode for each measurement, in bytes; small frames are decoded several times. More helps against coarse clocks.
// Both take a frame from a JavaScript array and leave its pixels in another one, as an application needs them:
// WebAssembly memory is used again for the next frame.
// `bench` halves width and height REDUCE times, and gives both decoders just the bytes that this takes.
// `verify` decodes every frame with both functions of the host, and again in a single call, with all memory full of rubbish at first.
// It compares frames with the image they were made from, when build/heldout/img has it. Then come the smaller sizes: from the whole
// frame, from just the bytes that `breakpoints` names, and from one byte less, which must not work.
import { readFileSync, existsSync } from "node:fs";
import { basename } from "node:path";
import { createDecoder, FrameError } from "../web/htj2k.mjs";

const module = async (file) => {
  const mod = await WebAssembly.compile(readFileSync(file)), imports = {};
  for (const i of WebAssembly.Module.imports(mod)) (imports[i.module] ??= {})[i.name] = () => (i.name === "fd_write" ? 8 : 0);  // 8: no such file, or it would retry for ever
  const e = (await WebAssembly.instantiate(mod, imports)).exports; e._initialize?.(); return e;
};

// Safari's shell has no Buffer to do this.
const differ = (a, b) => { if (a.length !== b.length) return true; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return true; return false; };

// The arrays that a decoder's samples fit in.
export const typeOf = (depth, signed) => (depth > 16 ? (signed ? Int32Array : Uint32Array) : depth > 8 ? (signed ? Int16Array : Uint16Array) : signed ? Int8Array : Uint8Array);

// Room for one frame, used over and over so that no benchmark measures its allocation.
export const keeper = () => { let all = new Uint8Array(0); return (n) => (all.length >= n ? all : (all = new Uint8Array(n))).subarray(0, n); };
const WASM = process.env.BLOOD_WASM ?? "build/dist/htj2k.wasm";

export async function blood(file = WASM) {
  const d = await createDecoder(readFileSync(file)), room = keeper();
  const failed = (e) => { if (e instanceof FrameError) return { status: e.status }; throw e; };
  return { name: "blood", decode(bytes, reduce = 0, rgb = false) {
    let pixels, row;
    try {
      const { width: w, height: h, components: comps, bits: depth, signed, levels, subsampled } = d.decodeRows(bytes, (rows, y, i) => {
        if (y === 0) pixels = room((row = i.width * i.components * typeOf(i.bits).BYTES_PER_ELEMENT) * i.height);
        pixels.set(rows, y * row);
      }, { reduce, rgb });
      return { status: 0, w, h, comps, depth, signed: signed ? 1 : 0, levels, subsampled, pixels };
    } catch (e) { return failed(e); }
  }, breakpoints: (bytes) => d.breakpoints(bytes), whole(bytes, reduce) { const { pixels: p } = d.decode(bytes, { reduce }); return new Uint8Array(p.buffer, p.byteOffset, p.byteLength); } };
}

// The same module without its host. Each call gets room for `rows` rows, or for all of them. Scratch memory and output are exactly as
// large as the module asks for, and full of rubbish, as is everything behind them, which has to stay as it is. `deepest` is the most
// stack that any call used.
const STACK = 32768; // what scripts/wasm-ld.sh sets
export async function bare(file = WASM) {
  const e = await module(file), state = e.memory.buffer.byteLength; e.memory.grow(Math.ceil(e.hb_decoder_size() / 65536) + 1);
  const info = state + e.hb_decoder_size(), data = info + 64, RUBBISH = 0xa7;
  const decode = (bytes, rows = Infinity, reduce = 0, rgb = false) => {
    const need = (n) => { const more = n - e.memory.buffer.byteLength; if (more > 0) e.memory.grow(Math.ceil(more / 65536)); return new Uint8Array(e.memory.buffer); };
    need(data + bytes.length).set(bytes, data);
    new Uint8Array(e.memory.buffer).fill(RUBBISH, 0, STACK);
    let status = e.hb_frame_info(state, data, bytes.length, reduce, info, 16, rgb ? 1 : 0); if (status) return { status };
    const [w, h, comps, depth, signed, size, words] = new Uint32Array(e.memory.buffer, info, 7), row = size / h, part = Math.min(rows, h) * row;
    const mem = (data + bytes.length + 15) & ~15, out = mem + words * 4, end = out + part, all = need(end + 256).fill(RUBBISH, mem, end + 256), pixels = new Uint8Array(size);
    for (let at = 0; at < size; at += part) {
      const n = Math.min(part, size - at); status = e.hb_frame(state, data, bytes.length, mem, words, out, n); if (status) return { status };
      pixels.set(all.subarray(out, out + n), at);
    }
    if (all.subarray(end, end + 256).some((v) => v !== RUBBISH)) throw new Error("wrote behind its memory");
    decode.deepest = Math.max(decode.deepest, STACK - all.findIndex((v) => v !== RUBBISH));
    return { status, w, h, comps, depth, signed, pixels };
  };
  decode.deepest = 0;
  return decode;
}

// A decoder behind the interface of bench/ref/ojph_frame.cpp.
export async function wrapped(name, file) {
  const e = await module(file), room = {}, keep = keeper();
  const need = (k, n) => { if (!(room[k]?.n >= n)) room[k] = { n, at: e.c_alloc(n) }; return room[k].at; };
  return { name, decode(bytes, size, reduce = 0) {
    const data = need("data", bytes.length), out = need("out", size), info = need("info", 64);
    new Uint8Array(e.memory.buffer).set(bytes, data);
    const status = e.c_frame(data, bytes.length, out, size, info, reduce), [w, h, comps, depth, signed] = new Uint32Array(e.memory.buffer, info, 5);
    const pixels = keep(size); if (!status) pixels.set(new Uint8Array(e.memory.buffer, out, size));
    return { status, w, h, comps, depth, signed, pixels };
  } };
}
export const openjph = () => wrapped("openjph-simd", process.env.OPENJPH_WASM ?? "build/ojph_frame.wasm");

// Malformed frames that OpenJPH accepts and this decoder means to refuse: a comment of negative length.
const STRICTER = new Set(["security_marker_com_underflow"]);

// Whether a frame uses the 9/7 wavelet: the last fixed field of its COD marker.
export function isLossy(d) {
  for (let p = 2; p + 4 < d.length; p += 2 + d.readUInt16BE(p + 2)) if (d.readUInt16BE(p) === 0xff52) return d[p + 13] === 0;
  return false;
}
// Only the pixels of one frame: OpenJPH gets room for more when it decodes a smaller size.
const trimmed = (r) => ({ ...r, pixels: r.pixels?.slice(0, r.w * r.h * r.comps * typeOf(r.depth).BYTES_PER_ELEMENT) });
// Largest difference between two images, how many samples differ, and the mean squared difference.
export function compare(a, b, r) {
  const view = (p) => new (typeOf(r.depth, r.signed))(p.slice().buffer);
  const x = view(a), y = view(b); let most = 0, count = 0, sum = 0;
  for (let i = 0; i < x.length; i++) { const d = Math.abs(x[i] - y[i]); if (d) { count++; sum += d * d; if (d > most) most = d; } }
  return { most, count, share: count / x.length, mean: sum / x.length };
}

function original(name) {
  const f = ["pgm", "ppm"].map((e) => `build/heldout/img/${name}.${e}`).find(existsSync); if (!f) return null;
  const b = readFileSync(f), [, w, h, max] = /^P[56]\s(\d+)\s(\d+)\s(\d+)\s/.exec(b.subarray(0, 40).toString("latin1")).map(Number);
  const n = w * h * (max > 255 ? 2 : 1) * (f.endsWith("ppm") ? 3 : 1), p = new Uint8Array(b.subarray(b.length - n));
  if (max > 255) for (let i = 0; i < n; i += 2) [p[i], p[i + 1]] = [p[i + 1], p[i]];
  return p;
}

if (process.argv[1]?.endsWith("frame.mjs")) {
  let [mode, ...files] = process.argv.slice(2), rounds = 15, bad = 0, same = 0, refused = [], originals = 0;
  let reduce = 0;
  while (/^-[rs]$/.test(files[0])) { if (files[0] === "-r") rounds = +files[1]; else reduce = +files[1]; files = files.slice(2); }
  let [mine, theirs, once] = [await blood(), await openjph(), await bare()], theyRefused = [], bothRefuse = [], stricter = 0, lossy = 0, worst = 0, smaller = 0, unchecked = 0;
  // A trap leaves a module in an unknown state: report it and start a new one.
  const attempt = async (which, ...args) => {
    try { return (which ? theirs : mine).decode(...args); } catch (e) {
      if (which) theirs = await openjph(); else mine = await blood();
      return { status: `trap, ${String(e.message).slice(0, 60)}` };
    }
  };
  // Every smaller size of a frame. Returns what is wrong, if anything.
  const reduced = async (bytes, a, loose) => {
    const ends = mine.breakpoints(bytes), size = a.pixels.length;
    if (ends.length !== a.levels + 1 || ends.some((n, i) => !(n <= (i ? ends[i - 1] - 1 : bytes.length)))) return `breakpoints ${ends}`;
    for (let r = 1; r <= a.levels; r++) {
      const part = mine.decode(bytes.subarray(0, ends[r]), r), short = mine.decode(bytes.subarray(0, ends[r] - 1), r).status;
      if (part.status || short !== 4) return `reduced ${r} times: status ${part.status} from ${ends[r]} bytes, ${short} from one less`;
      const x = trimmed(mine.decode(bytes.subarray(0, ends[r]), r)), whole = once(bytes, 1 + (r * 7) % x.h, r), y = trimmed(await attempt(1, bytes, size, r));
      if (differ(mine.whole(bytes, r), x.pixels)) return `reduced ${r} times: other pixels from decode than from decodeRows`;
      if (whole.status || differ(whole.pixels, x.pixels)) return `reduced ${r} times: other pixels from the whole frame than from its beginning`;
      if (y.status) { unchecked++; continue; }
      if (["w", "h", "comps", "depth", "signed"].some((k) => x[k] !== y[k])) return `reduced ${r} times: ${x.w}x${x.h}, but OpenJPH says ${y.w}x${y.h}`;
      const d = compare(x.pixels, y.pixels, x);
      if (loose ? d.most > 1 || (d.share > 0.02 && d.count > 5) : d.most) return `reduced ${r} times: off by up to ${d.most} in ${(d.share * 100).toFixed(2)}% of samples`;
      smaller++;
    }
  };
  if (mode === "bench") console.log(`${"frame".padEnd(14)}${"size".padStart(12)}${"blood ms".padStart(12)}${"openjph ms".padStart(12)}${"ratio".padStart(8)}   (medians)`);
  for (const f of files) {
    const bytes = readFileSync(f), name = basename(f).replace(/\.\w+$/, "");
    const a = await attempt(0, bytes);
    if (a.status === 2) { refused.push(name); continue; }
    if (a.status === 1 || a.status === 4) {
      const b = await attempt(1, bytes, 1 << 24);
      if (b.status) bothRefuse.push(name); else if (STRICTER.has(name)) stricter++; else { console.log(`FAIL ${name}: called damaged, but OpenJPH decodes it`); bad++; }
      continue;
    }
    if (a.status) { console.log(`FAIL ${name}: status ${a.status}`); bad++; continue; }
    const whole = once(bytes);
    if (whole.status || differ(whole.pixels, a.pixels)) { console.log(`FAIL ${name}: in one call, status ${whole.status} or other pixels`); bad++; continue; }
    const b = await attempt(1, bytes, a.pixels.length);
    if (b.status) { theyRefused.push(`${name}${b.status === 1 ? "" : ` (${b.status})`}`); continue; }
    a.pixels = a.pixels.slice(); b.pixels = b.pixels.slice();
    const loose = isLossy(bytes);
    const at = a.pixels.findIndex((v, i) => v !== b.pixels[i]);
    if (!loose && at >= 0 || ["w", "h", "comps", "depth", "signed"].some((k) => a[k] !== b[k])) { console.log(`FAIL ${name}: differs from OpenJPH at byte ${at}`); bad++; continue; }
    const was = original(name);
    if (loose) {
      // Float rounding may differ: one step at most, in few samples, and no further from the original.
      const d = compare(a.pixels, b.pixels, a); worst = Math.max(worst, d.share);
      if (d.most > 1 || (d.share > 0.02 && d.count > 5)) { console.log(`FAIL ${name}: lossy, off by up to ${d.most} in ${(d.share * 100).toFixed(2)}% of samples`); bad++; continue; }
      if (was) {
        const [x, y] = [a, b].map((r) => compare(r.pixels, was, a).mean);
        if (x > y * 1.001 + 1e-6) { console.log(`FAIL ${name}: lossy, error ${x} against OpenJPH's ${y}`); bad++; continue; }
        originals++;
      }
      lossy++;
    } else if (was) { if (differ(was, a.pixels)) { console.log(`FAIL ${name}: differs from the original`); bad++; continue; } originals++; }
    same++;
    if (mode !== "bench") { const wrong = differ(mine.whole(bytes, 0), a.pixels) ? "other pixels from decode than from decodeRows" : await reduced(bytes, a, loose); if (wrong) { console.log(`FAIL ${name}: ${wrong}`); bad++; } continue; }
    const part = reduce ? bytes.subarray(0, mine.breakpoints(bytes)[reduce]) : bytes, small = mine.decode(part, reduce), room = small.pixels.length;
    const t = [[], []], reps = Math.max(1, Math.floor((process.env.BYTES ?? 3e6) / room));
    for (let r = -3; r < rounds; r++) for (let j = 0; j < 2; j++) {
      const k = (r & 1) ^ j, t0 = performance.now();
      for (let q = 0; q < reps; q++) k ? theirs.decode(part, room, reduce) : mine.decode(part, reduce);
      if (r >= 0) t[k].push((performance.now() - t0) / reps);
    }
    const [x, y] = t.map((l) => l.sort((p, q) => p - q)[l.length >> 1]);
    console.log(`${name.padEnd(14)}${`${small.w}x${small.h}x${a.comps}`.padStart(12)}${x.toFixed(2).padStart(12)}${y.toFixed(2).padStart(12)}${(y / x).toFixed(2).padStart(8)}`);
  }
  if (once.deepest > STACK / 2) { console.log(`FAIL: ${once.deepest} bytes of stack used, of ${STACK}`); bad++; }
  const list = (l) => `${l.length}${l.length && l.length <= 12 ? ` (${l.join(", ")})` : ""}`;
  console.log(`${bad ? "FAILED" : "ok"}: ${same} frames match OpenJPH (${lossy} lossy ones within 1, in at most ${(worst * 100).toFixed(3)}% of samples), ${originals} also compared with their original, and ${smaller} smaller sizes of them${unchecked ? ` (OpenJPH fails at ${unchecked} more)` : ""}; refused as unsupported: ${list(refused)}; damaged, OpenJPH agrees: ${list(bothRefuse)}; stricter than OpenJPH: ${stricter}; not checked, OpenJPH fails: ${list(theyRefused)}; at most ${once.deepest} bytes of stack`);
  process.exit(bad ? 1 : 0);
}
