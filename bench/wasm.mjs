// WebAssembly harness: same corpus, same checks and same interleaving as native.cpp.
//   node bench/wasm.mjs verify|bench [-r ROUNDS] FILE...
import { readFileSync, existsSync } from "node:fs";
import { basename } from "node:path";

const ALL = [
  { name: "blood", file: process.env.BLOOD_WASM ?? "build/blood.wasm", kind: "batch" },
  { name: "c++-twin", file: "build/twin.wasm", kind: "c" },
  { name: "openjph-simd", file: "build/ojph_simd.wasm", kind: "c" },
  { name: "openjph-scalar", file: "build/ojph_scalar.wasm", kind: "c" },
  { name: "ohtj2k-simd", file: "build/ohtj2k_simd.wasm", kind: "c", ints: true },
  { name: "rust-port", file: "build/rust-wasm/wasm32-unknown-unknown/release/ref_rust.wasm", kind: "rust" },
];
// Fraction bits that are zero in every sample of a block: Blood is asked to drop them.
const fraction = (r) => Math.max(0, 29 - r.mm - (r.np > 1 ? 1 : 0));
const OUT = 1024 * 1026 * 4, WORDS = 12, LANES = 8;

function corpus(path) {
  const buf = readFileSync(path), u32 = new Uint32Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length));
  const recs = []; let at = 0, bytes = 0, samples = 0;
  while (at < u32.length) {
    const [w, h, mm, np, l1, l2, causal, ok] = u32.subarray(at, at + 8);
    const words = (l1 + l2 + 3) >> 2;
    recs.push({ w, h, mm, np, l1, l2, causal, ok, code: new Uint8Array(u32.buffer, (at + 8) * 4, words * 4),
      want: u32.subarray(at + 8 + words, at + 8 + words + w * h), off: bytes + 16, stride: (w + 7) & ~7 });
    bytes += 16 + words * 4 + 32; samples += w * h; at += 8 + words + w * h;
  }
  return { name: basename(path).replace(/\.cb$/, ""), recs, bytes: bytes + 64, samples };
}

async function load(spec) {
  const mod = await WebAssembly.compile(readFileSync(spec.file)), imports = {};
  for (const i of WebAssembly.Module.imports(mod)) (imports[i.module] ??= {})[i.name] = () => { throw new Error(`import ${i.name} called`); };
  // OpenHTJ2K's C++ runtime reads the environment once at start-up: give it an empty one.
  let mem;
  const wasi = imports.wasi_snapshot_preview1;
  if (wasi?.environ_sizes_get) wasi.environ_sizes_get = (n, size) => { const d = new DataView(mem().buffer); d.setUint32(n, 0, true); d.setUint32(size, 0, true); return 0; };
  if (wasi?.environ_get) wasi.environ_get = () => 0;
  if (imports.env?.emscripten_notify_memory_growth) imports.env.emscripten_notify_memory_growth = () => {};
  const { exports: e } = await WebAssembly.instantiate(mod, imports);
  mem = () => e.memory;
  e._initialize?.();
  // Blood's module gets whole pages from the end of memory, as the one that ships does.
  const pages = (n) => e.memory.grow(Math.ceil(n / 65536)) * 65536;
  const alloc = (n) => {
    const p = (spec.kind === "batch" ? pages(n) : spec.kind === "c" ? e.c_alloc(n) : e.rs_alloc(n)) >>> 0;
    if (!p) throw new Error("out of memory");
    new Uint8Array(e.memory.buffer, p, n).fill(0); return p;
  };
  const out = alloc(OUT); let code = 0, room = 0, ws = 0;
  let list = 0, listRoom = 0;
  if (spec.kind === "batch") ws = alloc(e.hb_workspace_size());
  return { ...spec, alloc, e, mem: () => e.memory.buffer, out,
    place(c) {
      if (c.bytes > room) { room = c.bytes; code = alloc(room); }
      const m = new Uint8Array(e.memory.buffer, code, room);
      for (const r of c.recs) m.set(r.code, r.off);
      if (spec.kind !== "batch") return;
      // Blocks decoded side by side write to separate parts of the output buffer.
      if (c.recs.length > listRoom) { listRoom = c.recs.length; list = alloc(listRoom * WORDS * 4); }
      const l = new Uint32Array(e.memory.buffer, list, c.recs.length * WORDS);
      c.recs.forEach((r, i) => l.set([r.off, r.l1, r.l2, r.w, r.h, r.mm, r.np, r.causal, (i % LANES) * (OUT / 4 / LANES), r.stride, fraction(r), 9], i * WORDS));
    },
    // Decodes blocks `from` to `to` with one call and returns their statuses.
    batch(from, to) {
      e.hb_decode(ws, code, room, list + from * WORDS * 4, (to - from) * WORDS, out, OUT / 4);
      const l = new Uint32Array(e.memory.buffer, list, to * WORDS);
      return Array.from({ length: to - from }, (_, k) => l[(from + k) * WORDS + 11]);
    },
    all: spec.kind === "batch" ? (c) => e.hb_decode(ws, code, room, list, c.recs.length * WORDS, out, OUT / 4) : null,
    run: spec.kind === "c"
      ? (r) => e.c_decode(code + r.off, out, r.mm, r.np, r.l1, r.l2, r.w, r.h, r.stride, r.causal) !== 0
      : (r) => e.rs_decode(code + r.off, out, r.mm, r.np, r.l1, r.l2, r.w, r.h, r.stride, r.causal) !== 0 };
}

function verify(c, impl) {
  let wrong = 0; impl.place(c);
  const check = (r, i, ok, out) => {
    let same = ok === (r.ok !== 0);
    const got = new Int32Array(impl.mem(), out, r.stride * (r.h + 2));
    const ints = impl.ints || impl.kind === "batch", p = impl.ints ? 30 - r.mm - (r.np > 1 ? 1 : 0) : fraction(r);
    for (let y = 0; same && y < r.h; y++) for (let x = 0; x < r.w; x++) {
      let want = r.want[y * r.w + x] | 0;
      if (ints) { const m = (want & 0x7fffffff) >> p; want = want < 0 ? -m : m; }
      if (got[y * r.stride + x] !== want) {
        if (wrong < 2) console.log(`  ${c.name} ${impl.name} block ${i} (${r.w}x${r.h} mm${r.mm} np${r.np}) at ${x},${y}: ${got[y * r.stride + x] >>> 0} want ${want >>> 0}`);
        same = false; break;
      }
    }
    if (!same) wrong++;
  };
  const wipe = (r, out) => new Uint8Array(impl.mem(), out, r.stride * (r.h + 2) * 4).fill(0xab);
  if (impl.kind !== "batch") c.recs.forEach((r, i) => { wipe(r, impl.out); check(r, i, impl.run(r), impl.out); });
  // Several times, so that every block sits in every lane with different neighbours.
  else for (let start = 0; start < LANES; start++) for (let i = start; i < c.recs.length; i += LANES) {
    const some = c.recs.slice(i, i + LANES), at = (k) => impl.out + ((i + k) % LANES) * (OUT / LANES);
    some.forEach((r, k) => wipe(r, at(k)));
    impl.batch(i, i + some.length).forEach((status, k) => check(some[k], i + k, status === 0, at(k)));
  }
  if (wrong) console.log(`FAIL ${c.name} ${impl.name}: ${wrong} of ${c.recs.length} blocks`);
  return wrong;
}

// The 5/3 wavelet, one level, with samples of 32 and of 16 bits: both modules must agree, and native.cpp checks them against T.800.
async function wavelet(timing) {
  const mine = await load({ name: "blood", file: "build/blood.wasm", kind: "batch" }), theirs = await load({ name: "openjph-simd", file: "build/ojph_dwt.wasm", kind: "c" });
  for (const [w, h] of [[37, 21], [513, 301], [512, 512], [2048, 2048]]) for (const narrow of [0, 1]) {
    const nl = (w + 1) >> 1, bs = (nl + 11) & ~3, rows = (h + 1) >> 1, stride = (w + 7) & ~7, bn = bs * rows, runs = [], what = `${w}x${h}, ${narrow ? 16 : 32} bits`;
    for (const m of [mine, theirs]) {
      const p = m.alloc(bn * 16 + 64) + 16, o = m.alloc(stride * h * 4 + 64), v = new Int32Array(m.mem(), p, bn * 4);
      // 8000 is the largest that the decoder leaves to 16 bits: a sample can reach the sum of all four bands.
      for (let i = 0, s = 1; i < v.length; i++) { s = (Math.imul(s, 1664525) + 1013904223) | 0; v[i] = (s >> 8) % (narrow ? 8000 : 32768); }
      // Two 16-bit samples share a word; the rows stay where they are.
      if (narrow && m === mine) { const t = new Int16Array(m.mem(), p, bn * 8); for (let r = 0; r < 4 * rows; r++) for (let x = 0; x < nl; x++) t[2 * r * bs + x] = v[r * bs + x]; }
      const b = [0, 1, 2, 3].map((k) => p + k * bn * 4), at = (q) => (q - p) / 4;
      runs.push({ m, o, go: m === mine ? () => (m.e.hb_inverse53(p, (o - p) / 4 + stride * h + 8, ...b.slice(0, 3).map(at), bs, w, h, at(o), stride, narrow), 0)
        : () => m.e.c_inverse53(...b, bs, w, h, o, stride) });
    }
    if (runs.map((r) => r.go()).some((x) => x !== 0)) { console.log(`FAIL 5/3 ${what}: refused`); return 1; }
    const a = new (narrow ? Int16Array : Int32Array)(mine.mem(), runs[0].o), c = new Int32Array(theirs.mem(), runs[1].o), pitch = stride * (narrow + 1);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (a[y * pitch + x] !== c[y * stride + x]) { console.log(`FAIL 5/3 ${what}, at ${x},${y}`); return 1; }
    if (!timing || w < 512 || w & 1) { console.log(`ok: 5/3 wavelet ${what}`); continue; }
    const t = [[], []], reps = Math.max(1, Math.floor(8e6 / (w * h)));
    for (let r = -3; r < 15; r++) for (let j = 0; j < 2; j++) {
      const k = (r & 1) ^ j, t0 = performance.now(); for (let q = 0; q < reps; q++) runs[k].go();
      if (r >= 0) t[k].push(w * h * reps / (performance.now() - t0) / 1000);
    }
    const [x, z] = t.map((l) => l.sort((p, q) => p - q)[7].toFixed(1));
    console.log(`5/3 ${what}  blood ${x}   openjph-simd (32 bits) ${z} Msamples/s (median)`);
  }
  return 0;
}

let [mode, ...files] = process.argv.slice(2), rounds = 15;
if (files[0] === "-r") { rounds = +files[1]; files = files.slice(2); }
if (mode === "wavelet") process.exit(await wavelet(files[0] !== "check"));
const impls = await Promise.all(ALL.filter((s) => existsSync(s.file)).map(load));
let bad = 0, blocks = 0;
if (mode === "bench") console.log("Msamples/s".padEnd(14) + impls.map((i) => i.name.padStart(17)).join("") + "   (median / best)");
for (const f of files) {
  const c = corpus(f); blocks += c.recs.length;
  if (mode !== "bench") { for (const i of impls) bad += verify(c, i); continue; }
  for (const i of impls) i.place(c);
  const t = impls.map(() => []), reps = Math.max(1, Math.floor(2e6 / c.samples));
  for (let r = -3; r < rounds; r++) for (let j = 0; j < impls.length; j++) {
    const k = r & 1 ? impls.length - 1 - j : j, { run, all } = impls[k];
    const t0 = performance.now();
    for (let q = 0; q < reps; q++) if (all) all(c); else for (const rec of c.recs) run(rec);
    const s = (performance.now() - t0) / 1000;
    if (r >= 0) t[k].push(c.samples * reps / s / 1e6);
  }
  console.log(c.name.padEnd(14) + t.map((v) => { v.sort((a, b) => a - b); return `${v[v.length >> 1].toFixed(1)} /${v.at(-1).toFixed(1).padStart(7)}`.padStart(17); }).join(""));
}
if (mode !== "bench") console.log(`${bad ? "FAILED" : "ok"}: ${blocks} blocks, ${impls.length} decoders`);
process.exit(bad ? 1 : 0);
