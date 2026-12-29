// This decoder against other open ones on the same frames, natively and as WebAssembly: speed, memory and size.
//   node bench/compare.mjs [-m NOTE]     measures everything, adds the run to bench/results.json, and writes htj2k/BENCHMARKS.md
//   node bench/compare.mjs table         writes htj2k/BENCHMARKS.md again from what is there
// Needs scripts/build-rivals.sh. Takes a minute and a half, in which the computer should have nothing else to do.
// Pixels are compared first: a decoder is only timed on frames that it decodes as this one does, lossy ones within 1.
import { execFile, execFileSync } from "node:child_process";
import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { cpus, release } from "node:os";
import { basename } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { brotliCompressSync, gzipSync, constants } from "node:zlib";
import { compare, isLossy } from "./frame.mjs";
import { DECODERS } from "./rivals.mjs";

const J2C = ".tools/refs/openjphjs/test/fixtures/j2c", NATIVE = "build/rivals/native", RESULTS = "bench/results.json", TABLE = "htj2k/BENCHMARKS.md";
// `reduce`: width and height halved that often, from just the bytes that this takes. `slow`: also measured on the efficiency cores.
const FRAMES = [
  { id: "CT1", file: `${J2C}/CT1.j2c`, slow: true }, { id: "XA1", file: `${J2C}/XA1.j2c` }, { id: "RG3", file: `${J2C}/RG3.j2c`, slow: true }, { id: "MG1", file: `${J2C}/MG1.j2c` },
  { id: "US1", file: `${J2C}/US1.j2c`, slow: true }, { id: "4K", file: "build/frames/4K.j2c" },
  { id: "XA1 lossy", file: "build/lossy/XA1_lossy.j2c" }, { id: "RG3 lossy", file: "build/lossy/RG3_lossy.j2c", slow: true }, { id: "US1 lossy", file: "build/lossy/US1_lossy.j2c", slow: true }, { id: "4K lossy", file: "build/frames/4K_lossy.j2c" },
  { id: "RG3 /4", file: `${J2C}/RG3.j2c`, reduce: 2, slow: true }, { id: "MG1 /4", file: `${J2C}/MG1.j2c`, reduce: 2 }, { id: "US1 /4", file: `${J2C}/US1.j2c`, reduce: 2, slow: true }, { id: "4K /4", file: "build/frames/4K.j2c", reduce: 2 },
  { id: "RG3 lossy /4", file: "build/lossy/RG3_lossy.j2c", reduce: 2 },
].map((f) => ({ reduce: 0, ...f }));
for (const f of FRAMES) f.bytes = existsSync(f.file) ? statSync(f.file).size : 0;
const WHOLE = FRAMES.filter((f) => !f.reduce);
const NAMES = Object.keys(DECODERS), LIBRARIES = ["blood", "openjph", "openhtj2k", "prime", "j2k", "ndic"];
const self = fileURLToPath(import.meta.url), run = promisify(execFile), median = (l) => l.toSorted((a, b) => a - b)[l.length >> 1];

// One decoder at a time, each in its own process, with a few processes side by side. Nothing here is timed.
async function each(jobs, work, lanes = 4) {
  const out = []; let next = 0;
  await Promise.all(Array.from({ length: lanes }, async () => { while (next < jobs.length) { const i = next++; out[i] = await work(jobs[i]); } }));
  return out;
}
const child = async (args, env = {}) => JSON.parse((await run(process.execPath, [self, ...args], { env: { ...process.env, ...env }, maxBuffer: 1 << 26 })).stdout);

// --- in child processes ---

// A frame, or the beginning of it that a smaller size takes.
const part = (mine, file, reduce) => { const bytes = readFileSync(file); return reduce ? bytes.subarray(0, mine.breakpoints(bytes)[reduce]) : bytes; };

// Whether a WebAssembly decoder gives our pixels for each frame.
async function check(name) {
  const mine = await DECODERS.blood.load(), good = {}; let it = await DECODERS[name].load();
  for (const { id, file, reduce } of FRAMES) {
    const bytes = part(mine, file, reduce), a = mine.decode(bytes, 0, reduce);
    try {
      const b = it.decode(bytes, a.pixels.length, reduce);
      if (b.status || ["w", "h", "comps", "depth", "signed"].some((k) => a[k] !== b[k]) || a.pixels.length !== b.pixels.length) continue;
      if (compare(a.pixels, (it.raw ?? ((r) => r.pixels))(b), a).most <= (isLossy(bytes) ? 1 : 0)) good[id] = true;
    } catch { it = await DECODERS[name].load(); }  // it may be in an unknown state
  }
  return good;
}

// Milliseconds per frame. The decoders take turns, and each is compared with this one in the same round, because the clock of the efficiency cores
// can double from one second to the next: its time is our median, times the median of those ratios.
async function time(good, rounds, slow) {
  const its = {}, frames = FRAMES.filter((f) => !slow || f.slow), out = {}, bytes = {}, size = {};
  for (const n of NAMES) its[n] = await DECODERS[n].load();
  const decode = (n, f) => its[n].decode(bytes[f.id], size[f.id], f.reduce);
  for (const f of frames) { bytes[f.id] = part(its.blood, f.file, f.reduce); size[f.id] = its.blood.decode(bytes[f.id], 0, f.reduce).pixels.length; }
  // The engine optimises a function once it has run for a while.
  for (const n of NAMES) for (const f of frames) if (good[n][f.id] && size[f.id] < 7e6) for (const end = performance.now() + (slow ? 100 : 70); performance.now() < end; ) decode(n, f);
  for (const f of frames) {
    const names = NAMES.filter((n) => good[n][f.id]), t = Object.fromEntries(names.map((n) => [n, []])), reps = Math.max(1, Math.floor((slow ? 1e6 : 3e6) / size[f.id]));
    // Large frames take long. Three turns were too few: with all these decoders in memory the first ones are up to 20% slower.
    const turns = size[f.id] > (slow ? 2e6 : 7e6) ? 5 : rounds;
    for (let r = -1; r < turns; r++) names.forEach((_, j) => {
      const n = names[(j + r + 1) % names.length], t0 = performance.now();
      for (let q = 0; q < reps; q++) decode(n, f);
      if (r >= 0) t[n].push((performance.now() - t0) / reps);
    });
    for (const n of names) (out[n] ??= {})[f.id] = median(t.blood) * median(t[n].map((v, r) => v / t.blood[r]));
  }
  return out;
}

// The 16 KB pages of WebAssembly memory that hold anything but zeros after one decode, and all that the decoder reserved.
async function memory(name, id) {
  let memory; const { instantiate, Instance } = WebAssembly;
  const seen = (r) => { memory = Object.values((r.instance ?? r).exports).find((v) => v instanceof WebAssembly.Memory); return r; };
  WebAssembly.instantiate = async (...a) => seen(await instantiate(...a));
  WebAssembly.Instance = function (...a) { return seen(new Instance(...a)); };
  const bytes = readFileSync(FRAMES.find((f) => f.id === id).file), at = (i) => bytes.readUInt32BE(i), depth = (bytes[42] & 127) + 1;
  const size = (at(8) - at(16)) * (at(12) - at(20)) * bytes.readUInt16BE(40) * (depth > 8 ? 2 : 1), it = await DECODERS[name].load();
  it.decode(bytes, size, 0);
  const all = new BigUint64Array(memory.buffer); let used = 0;
  for (let p = 0; p < all.length; p += 2048) for (let i = p; i < p + 2048; i++) if (all[i] !== 0n) { used += 16384; break; }
  return { used, reserved: memory.buffer.byteLength };
}

// --- the run ---

async function measure(note) {
  const say = (s) => console.error(`${new Date().toTimeString().slice(0, 8)} ${s}`), harness = "build/rivals/frames", lines = (s) => s.trim().split("\n").filter(Boolean).map((l) => JSON.parse(l));
  execFileSync("clang++", ["-O2", "-std=c++17", "bench/frames.cpp", "-o", harness]);
  const env = { ...process.env, RAYON_NUM_THREADS: "1", PRIMEJPEG_THREADS: "1" }, library = (n) => `${NATIVE}/${n}.dylib`, files = WHOLE.map((f) => f.file), byFile = Object.fromEntries(WHOLE.map((f) => [basename(f.file, ".j2c"), f.id]));
  say("pixels");
  const good = {}, sound = {};
  await each([...NAMES.map((n) => ["wasm", n]), ...LIBRARIES.map((n) => ["native", n])], async ([kind, n]) => {
    if (kind === "wasm") { good[n] = await child(["--check", n]); return; }
    sound[n] = {};
    for (const r of lines((await run(harness, ["check", library(n), library("blood"), ...files], { env })).stdout)) if (r.reduce === 0 && r.ok && r.most <= (/lossy/.test(r.file) ? 1 : 0)) sound[n][byFile[r.file]] = true;
  });
  say("memory");
  const wasm = {}, native = {}, small = { OPENJPH_WASM: "build/ojph_frame_small.wasm" }; // the same, without asking for 32 MB at once
  for (const n of NAMES) wasm[n] = { ms: {}, slow: {}, used: {}, reserved: {} };
  for (const n of LIBRARIES) native[n] = { ms: {}, peak: {} };
  await each(NAMES.flatMap((n) => WHOLE.filter((f) => good[n][f.id]).map((f) => [n, f.id])), async ([n, id]) => { const m = await child(["--memory", n, id], small); wasm[n].used[id] = m.used; wasm[n].reserved[id] = m.reserved; });
  await each(LIBRARIES.flatMap((n) => WHOLE.filter((f) => sound[n][f.id]).map((f) => [n, f])), async ([n, f]) => {
    const [r] = lines((await run(harness, ["memory", library(n), f.file, "0"], { env })).stdout); native[n].peak[f.id] = r.bytes;
  });
  say("speed, WebAssembly");
  for (const [n, t] of Object.entries(await child(["--time", JSON.stringify(good), "9"]))) wasm[n].ms = t;
  say("speed, native");
  for (const f of WHOLE) for (const r of lines(execFileSync(harness, ["bench", f.bytes > 1e6 ? "5" : "11", "0", ...LIBRARIES.filter((n) => sound[n][f.id]).map(library), "--", f.file], { env, encoding: "utf8" }))) native[r.lib].ms[f.id] = r.ms;
  say("speed, WebAssembly on the efficiency cores");
  for (const [n, t] of Object.entries(JSON.parse(execFileSync("taskpolicy", ["-c", "background", process.execPath, self, "--time", JSON.stringify(good), "7", "slow"], { encoding: "utf8" })))) wasm[n].slow = t;
  for (const n of NAMES) {
    const all = DECODERS[n].files.map((f) => readFileSync(f)), sum = (f) => all.reduce((s, b) => s + f(b).length, 0);
    wasm[n].size = { raw: sum((b) => b), gzip: sum((b) => gzipSync(b, { level: 9 })), brotli: sum((b) => brotliCompressSync(b, { params: { [constants.BROTLI_PARAM_SIZE_HINT]: b.length } })) };
  }
  const got = existsSync(RESULTS) ? JSON.parse(readFileSync(RESULTS, "utf8")) : [];
  got.push({ date: new Date().toISOString().slice(0, 16).replace("T", " "), note, machine: `${cpus()[0].model}, node ${process.versions.node}, Darwin ${release()}`, wasm, native });
  writeFileSync(RESULTS, `${JSON.stringify(got, null, 1)}\n`);
}

const [mode, ...rest] = process.argv.slice(2);
if (mode === "--check") console.log(JSON.stringify(await check(rest[0])));
else if (mode === "--time") console.log(JSON.stringify(await time(JSON.parse(rest[0]), +rest[1], rest[2] === "slow")));
else if (mode === "--memory") console.log(JSON.stringify(await memory(rest[0], rest[1])));
else {
  if (mode !== "table") await measure(mode === "-m" ? rest.join(" ") : "");
  const { table } = await import("./table.mjs"), runs = JSON.parse(readFileSync(RESULTS, "utf8")), described = FRAMES.map((f) => {
    const b = readFileSync(f.file), at = (i) => b.readUInt32BE(i), [w, h, n] = [at(8) - at(16), at(12) - at(20), b.readUInt16BE(40)];
    return { ...f, samples: w * h * n, held: f.bytes + w * h * n * ((b[42] & 127) + 1 > 8 ? 2 : 1), what: `${w}x${h}${n > 1 ? " RGB" : ""}, ${(b[42] & 127) + 1} bits${b[42] > 127 ? ", signed" : ""}` };
  });
  // The coded frame and the image, which an application holds whatever the decoder. scripts/build-demo.mjs needs them too.
  runs.at(-1).held = Object.fromEntries(described.filter((f) => !f.reduce).map((f) => [f.id, f.held]));
  writeFileSync(RESULTS, `${JSON.stringify(runs, null, 1)}\n`);
  writeFileSync(TABLE, table(runs, described));
}
