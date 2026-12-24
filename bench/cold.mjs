// What the first frames after loading cost, before the engine has optimised anything: medians over fresh processes, in ms.
//   node bench/cold.mjs [-n PROCESSES] FILE...
// load: compile and instantiate the module. 1st, 2nd, 6th: that decode of the same frame.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { fileURLToPath } from "node:url";
import { blood, openjph } from "./frame.mjs";

const self = fileURLToPath(import.meta.url);
if (process.argv[2] === "--one") {
  const [which, file, size] = process.argv.slice(3), bytes = readFileSync(file), times = [performance.now()];
  const d = await (which === "blood" ? blood() : openjph()); times.push(performance.now());
  let r; for (let i = 0; i < 6; i++) { r = d.decode(bytes, +size); times.push(performance.now()); }
  if (r.status) throw new Error(`${which} ${file}: status ${r.status}`);
  console.log(JSON.stringify({ size: r.pixels.length, times: times.slice(1).map((t, i) => t - times[i]) }));
} else {
  let files = process.argv.slice(2), n = 9; if (files[0] === "-n") { n = +files[1]; files = files.slice(2); }
  const one = (which, f, size = 0) => JSON.parse(execFileSync(process.execPath, [self, "--one", which, f, String(size)], { encoding: "utf8" }));
  console.log(`${"ms".padEnd(13)}${["load", "1st", "2nd", "6th"].map((s) => s.padStart(9)).join("")}   |${["load", "1st", "2nd", "6th"].map((s) => s.padStart(9)).join("")}   (this decoder | OpenJPH)`);
  for (const f of files) {
    const runs = [[], []]; let size = 0;
    for (let i = 0; i < n; i++) { const a = one("blood", f); size = a.size; runs[0].push(a.times); runs[1].push(one("openjph", f, size).times); }
    const cell = (l, k) => l.map((t) => t[k]).sort((a, b) => a - b)[n >> 1].toFixed(1).padStart(9);
    console.log(`${basename(f).replace(/\.\w+$/, "").padEnd(13)}${runs.map((l) => [0, 1, 2, 6].map((k) => cell(l, k)).join("")).join("   |")}`);
  }
}
