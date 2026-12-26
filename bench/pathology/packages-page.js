import { emscripten, load } from "/decoders.js";

const memories = new Set(), found = (made) => { for (const e of Object.values((made.instance ?? made).exports ?? {})) if (e instanceof WebAssembly.Memory) memories.add(e); return made; };
for (const f of ["instantiate", "instantiateStreaming"]) { const real = WebAssembly[f]; WebAssembly[f] = async (...a) => found(await real.apply(WebAssembly, a)); }
WebAssembly.Instance = new Proxy(WebAssembly.Instance, { construct: (T, a) => found(new T(...a)) });
WebAssembly.Memory = new Proxy(WebAssembly.Memory, { construct(T, a) { const m = new T(...a); memories.add(m); return m; } });

const picture = (bytes, type) => createImageBitmap(new Blob([bytes], { type }), { colorSpaceConversion: "none" }), PACKAGES = {
  "Chrome itself": load.browser,
  "@cornerstonejs/codec-libjxl": load.jxl,
  "icodec": async () => { const { jxl } = await import("/npm/icodec/lib/index.js"); await jxl.loadDecoder(); return (b) => jxl.decode(b).data; },
  "jpegxl": async () => { const { decode } = await import("/npm/jpegxl/dist/decode.mjs"); return async (b) => (await decode(b)).data; },
  "@jsquash/jxl": async () => { const M = await emscripten("/npm/@jsquash/jxl/codec/dec/jxl_dec"); return (b) => M.decode(b).data; },
  "jxl-oxide-wasm, as PNG": async () => { const { default: start, JxlImage } = await import("/npm/jxl-oxide-wasm/jxl_oxide_wasm.js"); await start(); return (b) => { const i = new JxlImage(); i.feedBytes(b); i.tryInit(); const png = i.render().encodeToPng(); i.free(); return picture(png, "image/png"); }; },
  "jxl-rs-polyfill, as PNG": async () => { const { default: start, decode_jxl_to_png } = await import("/npm/jxl-rs-polyfill/dist/jxl_wasm.js"); await start(); return (b) => picture(decode_jxl_to_png(b), "image/png"); },
};
const get = async (at) => new Uint8Array(await (await fetch(at)).arrayBuffer()), list = async (folder, end) => Promise.all((await (await fetch(`/list/${folder}`)).json()).filter((f) => f.endsWith(end)).map((f) => get(`/${folder}/${f}`)));
const samples = (p, options) => { if (!(p instanceof ImageBitmap)) return p; const c = new OffscreenCanvas(p.width, p.height).getContext("2d", { willReadFrequently: true, ...options }); c.drawImage(p, 0, 0); return c.getImageData(0, 0, p.width, p.height, options && { pixelFormat: "rgba-float16" }).data; };
const small = await list("shown", ".jxl"), large = await list("tiles", "packed.jxl"), median = (l) => l.sort((a, b) => a - b)[l.length >> 1]; let browser;
async function time(decode, files) {
  const rounds = [], from = performance.now(); for (let r = 0; r < 12 && (r < 4 || performance.now() - from < 1500); r++) { const start = performance.now(); for (const b of files) (await decode(b, "jxl")).close?.(); if (r) rounds.push((performance.now() - start) / files.length); }
  return median(rounds).toFixed(2).padStart(6);
}
console.log(`ms per tile for ${small.length} tiles of 240 and 256 and ${large.length} of 512 pixels, WebAssembly memory, and how far from Chrome's pixels on average, of 255`);
for (const [name, open] of Object.entries(PACKAGES)) {
  memories.clear(); const decode = await open(); browser ??= decode; const times = [await time(decode, small), await time(decode, large)], memory = [...memories].reduce((a, m) => a + m.buffer.byteLength, 0) / 1e6; let sum = 0, n = 0;
  for (const b of small.slice(0, 12)) { const a = samples(await browser(b, "jxl")), p = samples(await decode(b, "jxl")), step = (4 * p.length) / a.length; for (let i = 0, j = 0; i < a.length; i += 4, j += step) for (let c = 0; c < 3; c++, n++) sum += Math.abs(a[i + c] - p[j + c]); }
  console.log(`  ${name.padEnd(28)} ${times.join(" ms ")} ms ${memory.toFixed(1).padStart(6)} MB   ${(sum / n).toFixed(2)}`);
}
const values = new Set(samples(await browser(await get("/lossless/ramp.jxl"), "jxl"), { colorType: "float16" }).filter((_, i) => i % 4 === 0));
console.log(`Chrome itself gives ${values.size} different values for a file with 65,536`);
console.log("done");
