// Decoders for the test pages. Each takes the bytes of a tile and gives its samples, or an ImageBitmap where the browser decodes.
import { createDecoder } from "/htj2k.mjs";

const get = async (url) => new Uint8Array(await (await fetch(url)).arrayBuffer());

/** A module made by emscripten, whether the package ships it as an ES module or not. */
export async function emscripten(at) {
  const options = { wasmBinary: await get(`${at}.wasm`), print() {}, printErr() {} }, text = new TextDecoder().decode(await get(`${at}.js`));
  if (/import\.meta|export default/.test(text)) return (await import(`${at}.js`)).default(options);
  const module = { exports: {} }; new Function("module", "exports", text)(module, module.exports); return (module.exports.default ?? module.exports)(options);
}
async function cornerstone(file, name) {
  const decoder = new (await emscripten(`/npm/@cornerstonejs/${file}`))[name]();
  return (bytes) => { decoder.getEncodedBuffer(bytes.length).set(bytes); decoder.decode(); return decoder.getDecodedBuffer(); };
}
const TYPES = { jpg: "image/jpeg", jxl: "image/jxl", avif: "image/avif" };

export const load = {
  browser: async () => (bytes, type) => createImageBitmap(new Blob([bytes], { type: TYPES[type] }), { colorSpaceConversion: "none" }),
  htj2k: async () => { const decoder = await createDecoder(await fetch("/htj2k.wasm")); return (bytes) => decoder.decode(bytes).pixels; },
  htj2krgb: async () => { const decoder = await createDecoder(await fetch("/htj2k.wasm")); return (bytes) => decoder.decode(bytes, { rgb: true }).pixels; },
  openjph: () => cornerstone("codec-openjph/dist/openjphjs", "HTJ2KDecoder"),
  jxl: () => cornerstone("codec-libjxl/dist/jpegxlwasm_decode", "JpegXLDecoder"),
  openjpeg: () => cornerstone("codec-openjpeg/dist/openjpegwasm_decode", "J2KDecoder"),
  /** Three colours of 8 bits and up to 65,536 pixels. It hands them out separately, each at its own size. */
  openhtj2k: async () => {
    const { default: create } = await import("/openhtj2k/libopen_htj2k_simd.js"), M = await create({ print() {}, printErr() {} }), data = M._malloc(1 << 20), parts = [0, 1, 2].map(() => M._malloc(1 << 16));
    return (bytes) => {
      M.HEAPU8.set(bytes, data); const d = M._create_decoder(data, bytes.length, 0); M._parse_j2c_data(d); const sizes = parts.map((_, i) => M._get_width(d, i) * M._get_height(d, i));
      M._invoke_decoder_planar_u8(d, ...parts); M._release_j2c_data(d); return parts.map((p, i) => M.HEAPU8.subarray(p, p + sizes[i]));
    };
  },
};
