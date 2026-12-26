import { load } from "/decoders.js";

const browser = await load.browser(), wasm = await load.jxl(), files = await (await fetch("/list/shown")).json(), groups = new Map();
const get = async (name) => new Uint8Array(await (await fetch(`/shown/${name}`)).arrayBuffer());
async function pixels(name) {
  const picture = await browser(await get(name), name.split(".").pop()), c = new OffscreenCanvas(picture.width, picture.height).getContext("2d"); c.drawImage(picture, 0, 0); return c.getImageData(0, 0, picture.width, picture.height).data;
}
/** How much darker `b` is on average where neither is near black or white, and the typical and largest difference once `add` is added to it. */
function compare(a, b, step, add) {
  let sum = 0, count = 0, squares = 0, most = 0, all = 0;
  for (let i = 0, j = 0; i < a.length; i += 4, j += step) for (let c = 0; c < 3; c++) {
    const x = a[i + c], y = b[j + c]; if (x > 8 && x < 246) { sum += x - y; count++; }
    const d = Math.abs(x - Math.min(255, Math.round(y + add))); squares += d * d; most = Math.max(most, d); all++;
  }
  return [count ? sum / count : 0, Math.sqrt(squares / all), most];
}
for (const name of files.filter((f) => f.endsWith(".jpg"))) {
  const key = name.slice(0, 9), add = Number(key.slice(4)), jpeg = await pixels(name), packed = name.replace("jpg", "jxl"), shown = await pixels(packed), decoded = wasm(await get(packed)), row = groups.get(key) ?? groups.set(key, []).get(key);
  row.push([...compare(jpeg, shown, 4, 0), ...compare(jpeg, shown, 4, add).slice(1), ...compare(jpeg, decoded, decoded.length / (jpeg.length / 4), 0)]);
}
for (const [key, rows] of groups) {
  const mean = (i) => (rows.reduce((a, r) => a + r[i], 0) / rows.length).toFixed(2), most = (i) => Math.max(...rows.map((r) => r[i]));
  console.log(`${key.startsWith("rgb") ? "RGB  " : "YCbCr"} ${rows.length} tiles, expected to be ${key.slice(4)} of 255 darker: browser ${mean(0)}, wasm ${mean(5)}; rms ${mean(1)}, with that added ${mean(3)} (at most ${most(4)})`);
}
console.log("done");
