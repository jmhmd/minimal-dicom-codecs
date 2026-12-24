// Peak memory of whole-frame decoding, each decoder in its own process: the module that ships against OpenJPH.
//   node bench/memory.mjs [-s REDUCE] FILE...
// With REDUCE, width and height are halved that often. This decoder then gets the whole frame, of which its host hands over as much as it
// takes, and OpenJPH just the bytes that this size needs.
// touched: the 16 KB pages of WebAssembly memory that hold anything but zeros after one decode. Both need the coded frame there.
//   OpenJPH leaves the whole image there too; this decoder one stripe of it. The image that the application gets is not counted.
// linear: the size of that memory, which the host reserves. later: the same after five decodes.
// process: how much one decode raised the peak resident size of the process, as a cross-check. The application's image is in it.
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { blood, openjph } from "./frame.mjs";

const self = fileURLToPath(import.meta.url);
if (process.argv[2] === "--one") {
  const [which, file, size, reduce, length] = process.argv.slice(3), bytes = readFileSync(file).subarray(0, +length);
  let memory; const { instantiate, Instance } = WebAssembly, seen = (i) => { memory = i.exports.memory; return i; };  // the hosts do not expose it
  WebAssembly.instantiate = async (...a) => seen(await instantiate(...a));
  WebAssembly.Instance = function (...a) { return seen(new Instance(...a)); };
  const d = await (which === "blood" ? blood() : openjph());
  const before = process.resourceUsage().maxRSS;
  const decode = () => (which === "blood" ? d.decode(bytes, +reduce) : d.decode(bytes, +size, +reduce)), r = decode(), rss = (process.resourceUsage().maxRSS - before) * 1024;
  if (r.status) throw new Error(`${which} ${file}: status ${r.status}`);
  const all = new BigUint64Array(memory.buffer), linear = memory.buffer.byteLength, out = r.pixels.length; let touched = 0;
  for (let p = 0; p < all.length; p += 2048) for (let i = p; i < p + 2048; i++) if (all[i] !== 0n) { touched += 16384; break; }
  for (let i = 0; i < 4; i++) decode();
  console.log(JSON.stringify({ out, w: r.w, h: r.h, comps: r.comps, input: bytes.length, linear, touched, rss, later: memory.buffer.byteLength }));
} else {
  const env = { ...process.env, OPENJPH_WASM: "build/ojph_frame_small.wasm" };
  let files = process.argv.slice(2), reduce = 0; if (files[0] === "-s") { reduce = +files[1]; files = files.slice(2); }
  const one = (which, f, size, length) => JSON.parse(execFileSync(process.execPath, [self, "--one", which, f, String(size), String(reduce), String(length)], { encoding: "utf8", env })), helper = await blood();
  const mb = (n) => (n / 1048576).toFixed(1).padStart(8), two = (a, b, k) => ` |${mb(a[k])}${mb(b[k])}`;
  console.log(`${"MB (blood, openjph)".padEnd(27)}${"input".padStart(8)}${"output".padStart(8)} |${"touched".padStart(16)}   ratio |${"linear".padStart(16)} |${"later".padStart(16)} |${"process".padStart(16)}`);
  for (const f of files) {
    const a = one("blood", f, 0, Infinity), b = one("openjph", f, a.out, helper.breakpoints(readFileSync(f))[reduce]);
    console.log(`${basename(f).replace(/\.\w+$/, "").padEnd(12)}${`${a.w}x${a.h}x${a.comps}`.padStart(15)}${mb(a.input)}${mb(a.out)}${two(a, b, "touched")}${(a.touched / b.touched).toFixed(2).padStart(8)}${two(a, b, "linear")}${two(a, b, "later")}${two(a, b, "rss")}`);
  }
}
