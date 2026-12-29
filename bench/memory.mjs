// Memory for one frame, each decoder in its own process.
//   node bench/memory.mjs [-s REDUCE] [-d DECODER,...] FILE...     DECODER as in bench/rivals.mjs, at first blood,openjph; or all
// With REDUCE, width and height are halved that often, from just the bytes that this size needs.
// file, image: the coded frame and the pixels in JavaScript, the same for every decoder.
// used: the 16 KB pages of WebAssembly memory that hold anything but zeros after one decode. total: these three.
// reserved: the size of that memory. later: the same after five decodes.
// peak: how much reading and decoding the frame raised the peak resident size of the process, as a cross-check of `total`. A CT image is decoded
//   for a while before, or the engine's own memory for optimising the module would be in it. So it says nothing about frames that are not much larger.
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { blood } from "./frame.mjs";
import { DECODERS } from "./rivals.mjs";

const self = fileURLToPath(import.meta.url), WARM = ".tools/refs/openjphjs/test/fixtures/j2c/CT1.j2c", WARM_SIZE = 512 * 512 * 2;
if (process.argv[2] === "--one") {
  const [name, file, size, reduce, length] = process.argv.slice(3);
  let memory; const { instantiate, Instance } = WebAssembly;  // the hosts do not expose it
  const seen = (r) => { memory = Object.values((r.instance ?? r).exports).find((v) => v instanceof WebAssembly.Memory); return r; };
  WebAssembly.instantiate = async (...a) => seen(await instantiate(...a));
  WebAssembly.Instance = function (...a) { return seen(new Instance(...a)); };
  // `used` has to come from a decoder that has seen no other frame, so it is a new one.
  const warm = await DECODERS[name].load(), small = readFileSync(WARM);
  for (const end = performance.now() + 500; performance.now() < end; ) warm.decode(small, WARM_SIZE, 0);
  const d = await DECODERS[name].load(), before = process.resourceUsage().maxRSS, bytes = readFileSync(file).subarray(0, +length);
  const r = d.decode(bytes, +size, +reduce), peak = (process.resourceUsage().maxRSS - before) * 1024;
  if (r.status) throw new Error(`${name} ${file}: status ${r.status}`);
  const all = new BigUint64Array(memory.buffer), reserved = memory.buffer.byteLength; let used = 0;
  for (let p = 0; p < all.length; p += 2048) for (let i = p; i < p + 2048; i++) if (all[i] !== 0n) { used += 16384; break; }
  for (let i = 0; i < 4; i++) d.decode(bytes, +size, +reduce);
  console.log(JSON.stringify({ file: bytes.length, image: r.pixels.length, used, total: bytes.length + r.pixels.length + used, reserved, later: memory.buffer.byteLength, peak }));
} else {
  const env = { ...process.env, OPENJPH_WASM: "build/ojph_frame_small.wasm" }, files = process.argv.slice(2); let reduce = 0, names = ["blood", "openjph"];
  for (; /^-[sd]$/.test(files[0]); files.splice(0, 2)) if (files[0] === "-s") reduce = +files[1]; else names = files[1] === "all" ? Object.keys(DECODERS) : files[1].split(",");
  const mine = await blood(), COLUMNS = ["file", "image", "used", "total", "reserved", "later", "peak"], line = (a, b, cells) => console.log(a.padEnd(26) + b.padEnd(13) + cells.map((c) => c.padStart(10)).join(""));
  line("MB", "", COLUMNS);
  for (const f of files) {
    const bytes = readFileSync(f), { w, h, comps, pixels } = mine.decode(bytes, reduce), size = pixels.length, part = mine.breakpoints(bytes)[reduce];
    for (const n of names) {
      const r = JSON.parse(execFileSync(process.execPath, [self, "--one", n, f, size, reduce, reduce ? part : bytes.length].map(String), { encoding: "utf8", env }));
      line(`${basename(f).replace(/\.\w+$/, "")} ${w}x${h}x${comps}`, n, COLUMNS.map((c) => (r[c] / 1048576).toFixed(1)));
    }
  }
}
