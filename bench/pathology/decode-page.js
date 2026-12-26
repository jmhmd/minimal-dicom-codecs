import { load } from "/decoders.js";

const GROUPS = [
  ["Tissue that was never compressed, tiles of 512, about the same visible quality", "tiles", [
    ["HTJ2K, this decoder", "htj2k.j2c", "htj2k"], ["HTJ2K, Cornerstone's", "htj2k.j2c", "openjph"], ["JPEG, browser", "jpeg.jpg", "browser"], ["JPEG by jpegli, browser", "jpegli.jpg", "browser"],
    ["  packed as JPEG XL, browser", "packed.jxl", "browser"], ["  packed as JPEG XL, wasm", "packed.jxl", "jxl"], ["JPEG XL, browser", "-jxl.jxl", "browser"], ["JPEG XL, wasm", "-jxl.jxl", "jxl"], ["AVIF, browser", ".avif", "browser"]]],
  ["Slides in JPEG 2000, their own tiles of 240 or 256", "jpeg2000", [["JPEG 2000, Cornerstone's", ".j2k", "openjpeg"], ["  copied to HTJ2K, this decoder", ".j2c", "htj2k"], ["  copied to JPEG XL, browser", ".jxl", "browser"]]],
  ["Fluorescence with 16 bits, tiles of 1024, without loss", "fluorescence", [["HTJ2K, this decoder", ".j2c", "htj2k"], ["HTJ2K, Cornerstone's", ".j2c", "openjph"], ["JPEG XL, wasm", ".jxl", "jxl"]]],
];
const decoders = Object.fromEntries(await Promise.all(Object.entries(load).map(async ([k, f]) => [k, await f()]))), median = (l) => l.sort((a, b) => a - b)[l.length >> 1];
for (const [title, folder, ways] of GROUPS) {
  const files = await (await fetch(`/list/${folder}`)).json(), sets = await Promise.all(ways.map(async ([, end]) => Promise.all(files.filter((f) => f.endsWith(end)).slice(0, 24).map(async (f) => new Uint8Array(await (await fetch(`/${folder}/${f}`)).arrayBuffer())))));
  const times = ways.map(() => []);
  for (let round = 0; round < 13; round++) for (const [w, [, end, who]] of ways.entries()) {
    if (round > 4 && times[w][0] > 15) continue;
    const start = performance.now(); for (const b of sets[w]) { const p = await decoders[who](b, end.split(".").pop()); p.close?.(); }
    if (round) times[w].push((performance.now() - start) / sets[w].length);
  }
  console.log(title); for (const [w, [name]] of ways.entries()) console.log(`  ${name.padEnd(32)} ${median(times[w]).toFixed(2).padStart(6)} ms   ${(sets[w].reduce((a, b) => a + b.length, 0) / sets[w].length / 1000).toFixed(1).padStart(6)} KB`);
}
console.log("done");
