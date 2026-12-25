// Kakadu against this decoder: whether they give the same pixels, and how long each takes.
//   node bench/kakadu.mjs PATH/TO/kdu_expand [-r ROUNDS] FILE...
// Run it yourself, in a terminal of your own, and keep your copy of Kakadu outside this project. Its licence terms of March 2026 (13.1(b))
// forbid making the software available to AI tools, so an AI assistant should neither run this nor get to see the copy.
//
// Kakadu 8 or later is needed for HTJ2K. It runs as a native program with one thread, this decoder as WebAssembly in Node, and also natively if
// scripts/build-rivals.sh was run before. Kakadu's time is that of the whole program, less what it takes for the smallest size of the same frame,
// which is almost only its start. That leaves an error of about a millisecond, so only frames that take several say much. Lossless pixels must be the same. Lossy ones may differ a little, as
// every decoder rounds in its own way.
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { blood, isLossy } from "./frame.mjs";

let [kdu, ...files] = process.argv.slice(2), rounds = 15; if (files[0] === "-r") { rounds = +files[1]; files = files.slice(2); }
if (!files.length) { console.error("node bench/kakadu.mjs PATH/TO/kdu_expand [-r ROUNDS] FILE..."); process.exit(2); }
const mine = await blood(), dir = mkdtempSync(join(tmpdir(), "kakadu-")), median = (l) => l.sort((a, b) => a - b)[l.length >> 1];
const timed = (run) => { const t = []; for (let i = -1; i < rounds; i++) { const t0 = performance.now(); run(); if (i >= 0) t.push(performance.now() - t0); } return median(t); };
const expand = (file, reduce, ...more) => execFileSync(kdu, ["-i", file, "-num_threads", "0", "-reduce", String(reduce), ...more], { stdio: ["ignore", "pipe", "pipe"], encoding: "utf8" });
const harness = "build/rivals/frames", library = "build/rivals/native/blood.dylib", built = existsSync(harness) && existsSync(library);
const native = (file, reduce) => (built ? JSON.parse(execFileSync(harness, ["bench", String(rounds), String(reduce), library, "--", file], { encoding: "utf8" })).ms.toFixed(2) : "–");
console.log(`${"ms".padEnd(16)}${"size".padStart(13)}${"this, wasm".padStart(12)}${"native".padStart(9)}${"Kakadu".padStart(9)}   pixels`); let bad = 0;
for (const file of files) {
  const bytes = readFileSync(file), { status, levels } = mine.decode(bytes); if (status) { console.log(`${basename(file)}: status ${status} from this decoder`); bad++; continue; }
  try {
    const start = timed(() => expand(file, levels));
    for (let reduce = 0; reduce <= Math.min(2, levels - 1); reduce++) {
      const part = reduce ? bytes.subarray(0, mine.breakpoints(bytes)[reduce]) : bytes, took = timed(() => mine.decode(part, reduce)), theirs = timed(() => expand(file, reduce)) - start;
      // One raw file per component, samples of more than eight bits as two bytes, the low one first.
      const { w, h, comps, depth, signed, pixels } = mine.decode(part, reduce), n = w * h, outs = Array.from({ length: comps }, (_, c) => join(dir, `${c}.rawl`)); expand(file, reduce, "-o", outs.join(","));
      const sample = depth > 8 ? (b, i) => b.readUInt16LE(2 * i) : (b, i) => b[i], a = Buffer.from(pixels.buffer, pixels.byteOffset, pixels.length), half = signed ? 2 ** ((depth > 8 ? 16 : 8) - 1) : 0; let most = 0, off = 0;
      outs.forEach((o, c) => { const b = readFileSync(o); if (b.length !== n * (depth > 8 ? 2 : 1)) throw new Error(`Kakadu wrote ${b.length} bytes for ${w}x${h} samples of ${depth} bits`);
        for (let i = 0; i < n; i++) { const d = Math.abs(((sample(a, i * comps + c) + half) & 0xffff) - ((sample(b, i) + half) & 0xffff)); if (d) off++; if (d > most) most = d; } });
      const same = most === 0 ? "the same" : `differ by up to ${most} in ${((off / n / comps) * 100).toFixed(2)}%`, fine = !most || isLossy(bytes); if (!fine) bad++;
      console.log(`${basename(file).replace(/\.\w+$/, "").slice(0, 15).padEnd(16)}${`${w}x${h}x${comps}`.padStart(13)}${took.toFixed(2).padStart(12)}${native(file, reduce).padStart(9)}${theirs.toFixed(2).padStart(9)}   ${fine ? "" : "WRONG: "}${same}`);
    }
  } catch (e) { console.log(`${basename(file)}: ${String(e.stderr || e.message).trim().split(/\s*\n\s*/).slice(0, 4).join(" ")}`); bad++; }
}
rmSync(dir, { recursive: true }); process.exitCode = bad ? 1 : 0;
