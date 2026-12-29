// What bench/jxl/compare.mjs measures in Chrome.
import { emscripten, load } from "/decoders.js";
import { createDecoder as createHtj2k } from "/htj2k.mjs";
import { createDecoder as createJxl } from "/jxl.mjs";
import { FORMS, measure, SIZES } from "/measure.mjs";

const get = async (at) => new Uint8Array(await (await fetch(at)).arrayBuffer()), room = new Uint8Array(1 << 24);
// With the interface that bench/ref/ojph_frame.cpp describes, and memory for the largest picture.
async function rust(name) {
  const { memory, c_alloc, c_frame } = (await WebAssembly.instantiateStreaming(fetch(`/rivals/${name}.wasm`))).instance.exports, data = c_alloc(1 << 21), out = c_alloc(room.length), info = c_alloc(20);
  return (bytes) => {
    new Uint8Array(memory.buffer).set(bytes, data);
    if (c_frame(data, bytes.length, out, room.length, info, 0)) throw new Error(`${name} cannot decode one`);
    const [w, h, comps] = new Uint32Array(memory.buffer, info, 3); room.set(new Uint8Array(memory.buffer, out, w * h * comps));
  };
}
const [jxl, htj2k] = await Promise.all([createJxl(fetch("/jxl.wasm")), createHtj2k(fetch("/htj2k.wasm"))]);
const [libjxl, jsquash, openjph, chrome, jxlrs, oxide] = await Promise.all([load.jxl(), emscripten("/npm/@jsquash/jxl/codec/dec/jxl_dec"), load.openjph(), load.browser(), rust("jxlrs"), rust("oxide")]);
const copied = (decode) => (bytes) => { const p = decode(bytes); room.set(new Uint8Array(p.buffer, p.byteOffset, p.byteLength)); };
const decoders = {
  blood: (bytes, reduce) => void (bytes[1] === 0x4f ? htj2k : jxl).decode(bytes, { reduce, target: room }),
  libjxl: copied(libjxl), openjph: copied(openjph), jxlrs, oxide, jsquash: (bytes) => void jsquash.decode(bytes), chrome: (bytes) => chrome(bytes, bytes[0] === 0xff ? "jpg" : "jxl"),
};
const ways = [];
for (const form of ["steps", "plain", "gradient"]) for (const who of ["blood", "libjxl", ...(form === "steps" ? ["jxlrs", "oxide", "jsquash"] : []), "chrome"]) ways.push({ who, form, reduce: 0 });
for (const form of ["steps", "same", "lossless"]) for (const reduce of SIZES.slice(1)) ways.push({ who: "blood", form, reduce });
for (const form of ["same", "lossless"]) ways.push({ who: "blood", form, reduce: 0 }, { who: "openjph", form, reduce: 0 });
ways.push({ who: "chrome", form: "jpeg", reduce: 0 });
for (const { title, names } of JSON.parse(new TextDecoder().decode(await get("/jxl/htj2k/sets.json")))) {
  const files = {};
  for (const [form, end] of Object.entries(FORMS)) files[form] = await Promise.all(names.map((n) => get(`/jxl/${end.endsWith("j2c") ? "htj2k" : "corpus"}/${n}${end}`)));
  // Chrome's clock has steps of 0.1 ms.
  console.log(JSON.stringify({ title, times: await measure(ways, files, decoders, 15, 10) }));
}
console.log("done");
