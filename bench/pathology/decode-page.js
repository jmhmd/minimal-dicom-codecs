import { load } from "/decoders.js";

const GROUPS = [
  ["Tissue that was never compressed, tiles of 512, about the same visible quality", "tiles", [
    ["HTJ2K, this decoder", "htj2k.j2c", "htj2k"], ["HTJ2K, Cornerstone's", "htj2k.j2c", "openjph"], ["JPEG, browser", "jpeg.jpg", "browser"], ["JPEG by jpegli, browser", "jpegli.jpg", "browser"],
    ["  packed as JPEG XL, browser", "packed.jxl", "browser"], ["  packed as JPEG XL, wasm", "packed.jxl", "jxl"], ["JPEG XL, browser", "-jxl.jxl", "browser"], ["JPEG XL, wasm", "-jxl.jxl", "jxl"], ["AVIF, browser", ".avif", "browser"]]],
  ["Slides in JPEG 2000, their own tiles of 240 or 256", "jpeg2000", [["JPEG 2000, Cornerstone's", ".j2k", "openjpeg"], ["  copied to HTJ2K, this decoder", ".j2c", "htj2k"], ["  copied to JPEG XL, browser", ".jxl", "browser"]]],
  ["Slides in JPEG 2000 turned into HTJ2K without loss, full colour", "converted", [["JPEG 2000, Cornerstone's", ".j2k", "openjpeg"], ["HTJ2K, this decoder", ".j2c", "htj2k"], ["HTJ2K, Cornerstone's", ".j2c", "openjph"], ["HTJ2K, OpenHTJ2K's", ".j2c", "openhtj2k"]], "full"],
  ["  colour at half width", "converted", [["JPEG 2000, Cornerstone's", ".j2k", "openjpeg"], ["HTJ2K, this decoder", ".j2c", "htj2k"], ["  as RGB", ".j2c", "htj2krgb"], ["HTJ2K, OpenHTJ2K's", ".j2c", "openhtj2k"]], "half"],
  ...["CT", "MR", "angiography", "X-ray", "mammogram", "ultrasound", "fluorescence"].map((frame) => [`Without loss: ${frame}`, "lossless", [["HTJ2K, this decoder", ".j2c", "htj2k"], ["HTJ2K, Cornerstone's", ".j2c", "openjph"],
    ["JPEG XL, usual setting, wasm", "usual.jxl", "jxl"], ["JPEG XL, fastest setting, wasm", "fastest.jxl", "jxl"]], frame]),
];
const decoders = Object.fromEntries(await Promise.all(Object.entries(load).map(async ([k, f]) => [k, await f()]))), median = (l) => l.sort((a, b) => a - b)[l.length >> 1];
for (const [title, folder, ways, begin = ""] of GROUPS) {
  const files = await (await fetch(`/list/${folder}`)).json(), sets = await Promise.all(ways.map(async ([, end]) => Promise.all(files.filter((f) => f.startsWith(begin) && f.endsWith(end)).slice(0, 24).map(async (f) => new Uint8Array(await (await fetch(`/${folder}/${f}`)).arrayBuffer())))));
  const times = ways.map(() => []);
  for (let round = 0; round < 13; round++) for (const [w, [, end, who]] of ways.entries()) {
    if (round > 4 && times[w][0] > 15) continue;
    const start = performance.now(); let n = 0; do for (const b of sets[w]) { const p = await decoders[who](b, end.split(".").pop()); p.close?.(); n++; } while (performance.now() - start < 15); // the clock has steps of 0.1 ms
    if (round) times[w].push((performance.now() - start) / n);
  }
  console.log(title); for (const [w, [name]] of ways.entries()) console.log(`  ${name.padEnd(32)} ${median(times[w]).toFixed(2).padStart(6)} ms   ${(sets[w].reduce((a, b) => a + b.length, 0) / sets[w].length / 1000).toFixed(1).padStart(6)} KB`);
}
console.log("done");
