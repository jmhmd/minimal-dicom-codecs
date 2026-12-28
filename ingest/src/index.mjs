// For browsers and everything else that has fetch() for files next to a module. On a server take node.mjs.
import { standardCodecs, webAssembly } from "./codecs.mjs";
import { createDecoder as createHtj2k } from "./htj2k.mjs";
import { makeIngest } from "./ingest.mjs";
import { createDecoder as createJxl } from "./jxl.mjs";

export { CodecError } from "./codecs.mjs";

// Written out, so that bundlers find them.
const FILES = {
  htj2k: new URL("./htj2k.wasm", import.meta.url),
  jxl: new URL("./jxl.wasm", import.meta.url),
  openjph: new URL("./openjph.wasm", import.meta.url),
  openhtj2k: new URL("./openhtj2k.wasm", import.meta.url),
  libjxl: new URL("./libjxl.wasm", import.meta.url),
  libjpeg: new URL("./libjpeg.wasm", import.meta.url),
  charls: new URL("./charls.wasm", import.meta.url),
  openjpeg: new URL("./openjpeg.wasm", import.meta.url),
};

export async function createIngest({ codecs = {}, load = (name) => fetch(FILES[name]) } = {}) {
  const [htj2k, jxl] = await Promise.all([createHtj2k(load("htj2k")), createJxl(load("jxl"))]), { call, tidy } = webAssembly(load);
  return makeIngest({ codecs: { ...standardCodecs(call), ...codecs }, htj2k, jxl, tidy });
}
