// For servers with Node: the same as index.mjs, with the codecs as native code that works on several frames at once.
import { openAsBlob } from "node:fs";
import { access, readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { availableParallelism } from "node:os";
import { CodecError, standardCodecs, webAssembly } from "./codecs.mjs";
import { createDecoder as createHtj2k } from "./htj2k.mjs";
import { makeIngest } from "./ingest.mjs";
import { createDecoder as createJxl } from "./jxl.mjs";

export { CodecError };

const load = (name) => readFile(new URL(`./${name}.wasm`, import.meta.url));

function addon() {
  const system = `${process.platform}-${process.arch}`;
  let call;
  try {
    ({ call } = createRequire(import.meta.url)(`./native/${system}.node`));
  } catch (cause) {
    throw new Error(`no native codecs for ${system}: build them with scripts/build-ingest.sh native, or take { native: false }`, { cause });
  }
  return { call: (...a) => call(...a).catch((e) => { throw new CodecError(e.message); }), tidy() {} };
}

export async function createIngest({ codecs = {}, native = true, parallel = native ? Math.min(4, availableParallelism()) : 1 } = {}) {
  const [htj2k, jxl] = await Promise.all([createHtj2k(load("htj2k")), createJxl(load("jxl"))]), { call, tidy } = native ? addon() : webAssembly(load);
  const ingest = makeIngest({ codecs: { ...standardCodecs(call), ...codecs }, htj2k, jxl, tidy, parallel });
  // A path is opened without reading the whole file.
  const opened = async (source) => (typeof source === "string" ? access(source).then(() => openAsBlob(source)) : source);
  return Object.assign((source, options) => ingest(opened(source), options), { ...ingest, check: (source) => ingest.check(opened(source)) });
}
