import { load } from "/decoders.js";

const query = new URLSearchParams(location.search), median = (l) => l.sort((a, b) => a - b)[l.length >> 1], mean = (l) => l.reduce((a, b) => a + b, 0) / l.length;
const slides = await (await fetch("/views/meta.json")).json(), SCREEN = [1920, 1080], REGION = [16, 8];
const PLACES = [[0.13, 0.71], [0.62, 0.28]];
// Name, file type, scanner tiles per side of a joined tile, and who decodes.
const WAYS = [
  ["JPEG as scanned", "jpg", 1, "browser"], ["Packed as JPEG XL", "jxl", 1, "browser"], ["  decoded in wasm", "jxl", 1, "jxl"], ["  joined 2x2", "jxl", 2, "browser"], ["HTJ2K copy", "j2c", 1, "htj2k"],
];

const gl = new OffscreenCanvas(16, 16).getContext("webgl2"), frame = gl.createFramebuffer(), pixel = new Uint8Array(4), textures = new Map(); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
function texture(i, size) {
  const key = `${size}/${i}`;
  if (!textures.has(key)) { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, size, size); const u = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, u); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGB8, size, size); textures.set(key, [t, u]); }
  return textures.get(key);
}
function upload(i, size, picture) {
  const [rgba, rgb] = texture(i, size), bitmap = picture instanceof ImageBitmap; gl.bindTexture(gl.TEXTURE_2D, bitmap ? rgba : rgb);
  if (bitmap) { gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, picture); picture.close(); } else gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, size, size, gl.RGB, gl.UNSIGNED_BYTE, picture);
  return bitmap ? rgba : rgb;
}
// Reading one pixel back waits until the GPU has the texture.
function settle(all) { gl.bindFramebuffer(gl.FRAMEBUFFER, frame); for (const t of all) { gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel); } }

async function pool(kind, lanes = 4) {
  const idle = await Promise.all(Array.from({ length: lanes }, () => new Promise((ok, no) => { const w = new Worker(`/worker.js?${kind}`, { type: "module" }); w.onmessage = () => ok(w); w.onerror = (e) => no(new Error(`${kind}: ${e.message}`)); }))), queue = [];
  const next = () => { while (idle.length && queue.length) { const w = idle.pop(), [bytes, ok] = queue.shift(); w.onmessage = ({ data }) => { idle.push(w); ok(data); next(); }; w.postMessage(bytes, [bytes.buffer]); } };
  return (bytes) => new Promise((ok) => { queue.push([bytes, ok]); next(); });
}
const decoders = { browser: await load.browser(), jxl: await pool("jxl"), htj2k: await pool("htj2k") };

const name = (slide, type, size, i) => `/views/${slide}-${type}-${size}-${String(i).padStart(3, "0")}.${type}`;
function tiles(slide, type, joined, [fx, fy]) {
  const { n } = slides[slide], size = joined * n, x = Math.floor(fx * (REGION[0] * n - SCREEN[0])), y = Math.floor(fy * (REGION[1] * n - SCREEN[1])), out = [];
  for (let r = Math.floor(y / size); r * size < y + SCREEN[1]; r++) for (let c = Math.floor(x / size); c * size < x + SCREEN[0]; c++) out.push(name(slide, type, size, r * (REGION[0] / joined) + c));
  return { size, urls: out };
}
let serial = 0;
const fetched = async (url) => new Uint8Array(await (await fetch(`${url}?${serial++}`)).arrayBuffer());
const memory = new Map(), remembered = async (url) => { if (!memory.has(url)) memory.set(url, await fetched(url)); return memory.get(url).slice(); };
async function draw({ size, urls }, type, who, load) {
  let bytes = 0; const start = performance.now();
  const drawn = await Promise.all(urls.map(async (url, i) => { const b = await load(url); bytes += b.length; return upload(i, size, await decoders[who](b, type)); }));
  settle(drawn); return [performance.now() - start, bytes, urls.length];
}

// Every way must give the same picture before its time counts.
const pixels = async (picture, size) => { if (!(picture instanceof ImageBitmap)) return picture; const c = new OffscreenCanvas(size, size).getContext("2d", { willReadFrequently: true }); c.drawImage(picture, 0, 0); return c.getImageData(0, 0, size, size).data.filter((_, i) => i % 4 < 3); };
for (const slide of slides.keys()) for (const [title, type, joined, who] of WAYS.slice(1)) {
  const size = joined * slides[slide].n, at = async (type, who) => pixels(await decoders[who](await fetched(name(slide, type, size, 9)), type), size), [p, right] = [await at(type, who), await at("jpg", "browser")];
  let sum = 0; for (let i = 0; i < right.length; i++) sum += Math.abs(p[i] - right[i]);
  if (p.length !== right.length || sum / right.length > (type === "j2c" ? 6 : 2)) throw new Error(`${title}, slide ${slide}: another picture, off by ${(sum / right.length).toFixed(1)} of 255 on average`);
}

const network = query.get("network") === "1", results = WAYS.map(() => []), rounds = network ? 1 : 6;
for (let round = 0; round < rounds; round++) for (const slide of slides.keys()) for (const place of PLACES) for (const [w, [, type, joined, who]] of WAYS.entries()) {
  const view = tiles(slide, type, joined, place);
  if (network) await fetch("/link/on"); else for (const url of view.urls) await remembered(url);
  const r = await draw(view, type, who, network ? fetched : remembered); if (network) await fetch("/link/off");
  if (network || round) results[w].push([slide, ...r]);
}
console.log(`ms until a screen of ${SCREEN.join("x")} is drawn, ${network ? "over the link" : "tiles in memory"}: mean of ${slides.length} slides with ${PLACES.length} places each`);
for (const [w, [title]] of WAYS.entries()) {
  const of = (slide) => results[w].filter((r) => r[0] === slide), each = [...slides.keys()].map((s) => median(of(s).map((r) => r[1])));
  console.log(`${title.padEnd(26)} ${mean(each).toFixed(network ? 0 : 1).padStart(6)} ms   ${mean(results[w].map((r) => r[3])).toFixed(0).padStart(3)} requests   ${(mean(results[w].map((r) => r[2])) / 1000).toFixed(0).padStart(5)} KB   by slide: ${each.map((v) => v.toFixed(network ? 0 : 1)).join(" ")}`);
}
console.log("done");
