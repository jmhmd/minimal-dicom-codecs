// The standard encoders and the decoders for what arrives, as plain functions. Who does the work is up to `call`: WebAssembly here, or the addon in node.mjs.
import { arrayFor, bytesOf } from "./pixels.mjs";

/** What a codec throws if it cannot do an image. Every other error ends ingest() too, instead of counting as a decision about the image. */
export class CodecError extends Error {
  constructor(message) {
    super(message);
    this.name = "CodecError";
  }
}

export function standardCodecs(call) {
  const bytes = async (name, input, numbers) => (await call(name, input, Uint32Array.from({ length: 8 }, (_, i) => Number(numbers?.[i] ?? 0)))).bytes;
  const pixels = async (name, input) => {
    const { bytes: b, numbers: [width, height, components, bits, signed] } = await call(name, input, new Uint32Array(8));
    const type = arrayFor(bits, signed === 1);
    return { width, height, components, bits, signed: signed === 1, pixels: new type(b.buffer, b.byteOffset, b.length / type.BYTES_PER_ELEMENT) };
  };
  return {
    pixelsToHtj2k: ({ pixels: p, width, height, components, bits, signed }, { transform, levels }) =>
      bytes("htj2k_from_pixels", bytesOf(p), [width, height, components, bits, signed, transform, levels]),
    jpeg2000ToHtj2k: (input) => bytes("htj2k_from_j2k", input),
    jpegToJxl: (input, { steps }) => bytes("jxl_from_jpeg", input, [steps]),
    jxlToJpeg: (input) => bytes("jpeg_from_jxl", input),
    jpegToPixels: (input) => pixels("pixels_from_jpeg", input),
    jpegLsToPixels: (input) => pixels("pixels_from_jpegls", input),
    jpeg2000ToPixels: (input) => pixels("pixels_from_j2k", input),
    jxlHead: async (input) => {
      const { numbers: [width, height, components, bits, signed, other] } = await call("pixels_from_jxl", input, Uint32Array.of(1, 0, 0, 0, 0, 0, 0, 0));
      return { width, height, components, bits, signed: signed === 1, other: other === 1 };
    },
    jxlToPixels: (input) => pixels("pixels_from_jxl", input),
    deflate: () => new CompressionStream("deflate-raw"),
  };
}

const MODULES = {
  htj2k_from_pixels: "openjph", htj2k_from_j2k: "openhtj2k", jxl_from_jpeg: "libjxl", jpeg_from_jxl: "libjxl",
  pixels_from_jpeg: "libjpeg", pixels_from_jpegls: "charls", pixels_from_j2k: "openjpeg", pixels_from_jxl: "libjxl",
};
const KEPT = 32 << 20; // An instance with more memory than this is given up after an image, because its memory never shrinks.

/** Runs the codecs as WebAssembly. load(name) gives a module: a Response, bytes or a WebAssembly.Module. */
export function webAssembly(load) {
  const modules = {}, instances = {};
  const compiled = async (file) => {
    let source = await load(file);
    if (typeof source.arrayBuffer === "function") {
      if (source.ok === false) throw new Error(`${file}.wasm could not be fetched: status ${source.status}`);
      source = await source.arrayBuffer();
    }
    return source instanceof WebAssembly.Module ? source : WebAssembly.compile(source);
  };
  async function instance(file) {
    const module = await (modules[file] ??= compiled(file).catch((e) => { delete modules[file]; throw e; }));
    if (instances[file]) return instances[file];
    // The modules can write messages and end the program, which no codec here does. So nothing has to happen.
    const imports = {};
    for (const { module: m, name } of WebAssembly.Module.imports(module)) (imports[m] ??= {})[name] = () => 0;
    const { exports } = await WebAssembly.instantiate(module, imports);
    exports._initialize();
    return (instances[file] ??= exports);
  }
  async function call(name, input, ask) {
    const file = MODULES[name], wasm = await instance(file);
    let size;
    try {
      const at = wasm.input(input.length) >>> 0;
      new Uint8Array(wasm.memory.buffer, at, input.length).set(input);
      new Uint32Array(wasm.memory.buffer, wasm.numbers() >>> 0, 8).set(ask);
      size = wasm[name]();
    } catch (e) {
      // A trap, or an exception that got through: mostly for want of memory. The instance is not to be trusted after it.
      delete instances[file];
      throw new CodecError(e instanceof WebAssembly.RuntimeError ? String(e.message) : "out of memory");
    }
    const numbers = new Uint32Array(wasm.memory.buffer, wasm.numbers() >>> 0, 8).slice();
    const bytes = new Uint8Array(wasm.memory.buffer, wasm.output() >>> 0, size < 0 ? numbers[0] : size >>> 0).slice();
    if (size < 0) throw new CodecError(new TextDecoder().decode(bytes));
    return { bytes, numbers };
  }
  const tidy = () => { for (const file in instances) if (instances[file].memory.buffer.byteLength > KEPT) delete instances[file]; };
  return { call, tidy };
}
