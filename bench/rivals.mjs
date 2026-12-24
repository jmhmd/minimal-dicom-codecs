// Other decoders as WebAssembly, for bench/compare.mjs. scripts/build-rivals.sh fetches and builds them.
// Each is called as an application would call it, one frame after another, and leaves the pixels in an array of JavaScript's, as the
// decoders in frame.mjs do. What a package publishes is used as it is; the others have a thin wrapper from bench/ref/.
// `raw` undoes, for comparing only, what a decoder does to 16-bit samples. The time that an application would need for it is not counted.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { blood, keeper, wrapped } from "./frame.mjs";

const NPM = ".tools/refs/npm", OWN = "build/rivals/wasm", HTML = "build/rivals/ohtj2k-web/html", OJPH = ".tools/refs/OpenJPH/subprojects/js/html";
const QUIET = { print() {}, printErr() {} };
const words = (p, f) => { const out = new Uint8Array(p.length), v = new DataView(p.buffer, p.byteOffset, p.length), o = new DataView(out.buffer); for (let i = 0; i < p.length; i += 2) o.setUint16(i, f(v, i), true); return out; };

// The module in OpenJPH's repository, called as its page there does: it hands out rows of 32-bit samples, one component after another, and
// JavaScript packs them. So the image is never in WebAssembly memory.
async function openjphOwn() {
  const { default: create } = await import(`../${OJPH}/libopenjph_simd.js`), M = await create({ ...QUIET, wasmBinary: readFileSync(`${OJPH}/libopenjph_simd.wasm`) });
  const keep = keeper(); let room = 0, data = 0;
  return { decode(bytes, size, reduce = 0) {
    if (room < bytes.length) { M._free(data); data = M._malloc((room = bytes.length)); }
    M.writeArrayToMemory(bytes, data);
    const c = M._create_j2c_data(); M._init_j2c_data(c, data, bytes.length); M._restrict_input_resolution(c, reduce, reduce);
    const w = M._get_j2c_width(c, 0), h = M._get_j2c_height(c, 0), comps = M._get_j2c_num_components(c), depth = M._get_j2c_bit_depth(c, 0), signed = M._get_j2c_is_signed(c, 0);
    const pixels = keep(size), out = depth > 8 ? new Uint16Array(pixels.buffer, pixels.byteOffset, size / 2) : pixels, lo = signed ? -(2 ** (depth - 1)) : 0, hi = lo + 2 ** depth - 1;
    M._parse_j2c_data(c);
    for (let y = 0; y < h; y++) for (let k = 0; k < comps; k++) {
      const p = M._pull_j2c_line(c) >> 2, heap = M.HEAP32;
      for (let x = 0, o = y * w * comps + k; x < w; x++, o += comps) { const v = heap[p + x]; out[o] = v < lo ? lo : v > hi ? hi : v; }
    }
    M._release_j2c_data(c);
    return { status: 0, w, h, comps, depth, signed, pixels };
  } };
}

// OpenJPH as published for the cornerstone.js medical image viewer, called as that calls it.
async function cornerstone() {
  const at = `${NPM}/codec-openjph/package/dist/openjphjs`, M = await createRequire(import.meta.url)(`../${at}.js`)({ ...QUIET, wasmBinary: readFileSync(`${at}.wasm`) });
  const d = new M.HTJ2KDecoder(), keep = keeper();
  return { decode(bytes, size, reduce = 0) {
    d.getEncodedBuffer(bytes.length).set(bytes);
    d.decodeSubResolution(reduce);
    const { width, height, bitsPerSample: depth, componentCount: comps, isSigned } = d.getFrameInfo(), half = (v) => Math.ceil(v / 2 ** reduce);
    const out = d.getDecodedBuffer(), pixels = keep(out.length); pixels.set(new Uint8Array(out.buffer, out.byteOffset, out.length));
    return { status: 0, w: half(width), h: half(height), comps, depth, signed: isSigned ? 1 : 0, pixels };
  } };
}

// OpenHTJ2K's own module, called as its own benchmark (web/wasm_bench.mjs) does. 16-bit samples come out with the high byte first, and
// signed ones moved up by half their range.
async function openhtj2k() {
  const { default: create } = await import(`../${HTML}/libopen_htj2k_simd.js`), M = await create({ ...QUIET, wasmBinary: readFileSync(`${HTML}/libopen_htj2k_simd.wasm`) });
  const keep = keeper(), room = {}, need = (k, n) => { if (!(room[k]?.n >= n)) { if (room[k]) M._free(room[k].at); room[k] = { n, at: M._malloc(n) }; } return room[k].at; };
  return { decode(bytes, size, reduce = 0) {
    const data = need("data", bytes.length); M.HEAPU8.set(bytes, data);
    const d = M._create_decoder(data, bytes.length, reduce); M._parse_j2c_data(d);
    const half = (v) => Math.ceil(v / 2 ** reduce), w = half(M._get_width(d, 0)), h = half(M._get_height(d, 0)), comps = M._get_num_components(d), depth = M._get_depth(d, 0), signed = M._get_signed(d, 0);
    const n = depth > 8 ? 2 : 1, out = need("out", w * h * comps * n); M._invoke_decoder_stream(d, out, 2 ** depth - 1, n, 1); M._release_j2c_data(d);
    const pixels = keep(size); pixels.set(M.HEAPU8.subarray(out, out + size));
    return { status: 0, w, h, comps, depth, signed, pixels };
  }, raw: ({ pixels, depth, signed }) => (depth > 8 ? words(pixels, (v, i) => v.getUint16(i, false) - (signed ? 2 ** (depth - 1) : 0)) : pixels) };
}

// PrimeJPEG's own package. Signed samples come out moved up by half their range.
async function primejpeg() {
  const at = `${NPM}/primejpeg-wasm/package/plain/primejpeg_wasm`, { initSync, Decoder } = await import(`../${at}.js`);
  initSync({ module: readFileSync(`${at}_bg.wasm`) });
  return { decode(bytes, size, reduce = 0) {
    const d = new Decoder(bytes), depth = (bytes[42] & 127) + 1, signed = bytes[42] >> 7, i = d.decode({ reduce, bits: depth > 8 ? 16 : 8, interleaved: true });
    const { width: w, height: h, channels: comps } = i, p = i.data; i.free(); d.free();
    return { status: 0, w, h, comps, depth, signed, pixels: new Uint8Array(p.buffer, p.byteOffset, p.byteLength) };
  }, raw: ({ pixels, depth, signed }) => (depth > 8 && signed ? words(pixels, (v, i) => v.getUint16(i, true) - 2 ** (depth - 1)) : pixels) };
}

const own = (name) => async () => wrapped(name, `${OWN}/${name}.wasm`);
/** `load` makes a decoder, `files` are what a page has to download for it. */
export const DECODERS = {
  blood: { load: async () => { const d = await blood(); return { ...d, decode: (bytes, size, reduce) => d.decode(bytes, reduce) }; }, files: ["build/dist/htj2k.wasm", "web/htj2k.mjs"] },
  openjph: { load: async () => wrapped("openjph", process.env.OPENJPH_WASM ?? "build/ojph_frame.wasm"), files: ["build/ojph_frame.wasm"] },
  "openjph-own": { load: openjphOwn, files: ["wasm", "js"].map((e) => `${OJPH}/libopenjph_simd.${e}`) },
  cornerstone: { load: cornerstone, files: [`${NPM}/codec-openjph/package/dist/openjphjs.wasm`, `${NPM}/codec-openjph/package/dist/openjphjs.js`] },
  openhtj2k: { load: openhtj2k, files: [`${HTML}/libopen_htj2k_simd.wasm`, `${HTML}/libopen_htj2k_simd.js`] },
  primejpeg: { load: primejpeg, files: ["primejpeg_wasm_bg.wasm", "primejpeg_wasm.js"].map((f) => `${NPM}/primejpeg-wasm/package/plain/${f}`) },
  prime: { load: own("prime"), files: [`${OWN}/prime.wasm`] },
  j2k: { load: own("j2k"), files: [`${OWN}/j2k.wasm`] },
  ndic: { load: own("ndic"), files: [`${OWN}/ndic.wasm`] },
};
