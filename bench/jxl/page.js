// What bench/jxl/compare.mjs measures in Chrome.
import { load } from "/decoders.js";
import { createDecoder } from "/jxl.mjs";
import { FORMS, measure, SIZES } from "/measure.mjs";

const get = async (at) => new Uint8Array(await (await fetch(at)).arrayBuffer()), room = new Uint8Array(1 << 24);
const jxl = await createDecoder(await fetch("/jxl.wasm")), [htj2k, libjxl, openjph, chrome] = await Promise.all([load.htj2k(), load.jxl(), load.openjph(), load.browser()]);
const copied = (decode) => (bytes) => { const p = decode(bytes); room.set(new Uint8Array(p.buffer, p.byteOffset, p.byteLength)); };
const decoders = {
  blood: (bytes, reduce) => { if (bytes[1] === 0x4f) htj2k(bytes); else jxl.decode(bytes, { reduce, target: room }); },
  libjxl: copied(libjxl), openjph: copied(openjph), chrome: (bytes) => chrome(bytes, bytes[0] === 0xff ? "jpg" : "jxl"),
};
const ways = [];
for (const form of ["steps", "plain", "gradient"]) ways.push({ who: "blood", form, reduce: 0 }, { who: "libjxl", form, reduce: 0 }, { who: "chrome", form, reduce: 0 });
for (const reduce of SIZES.slice(1)) ways.push({ who: "blood", form: "steps", reduce });
for (const form of ["same", "lossless"]) ways.push({ who: "blood", form, reduce: 0 }, { who: "openjph", form, reduce: 0 });
ways.push({ who: "chrome", form: "jpeg", reduce: 0 });
for (const { title, names } of JSON.parse(new TextDecoder().decode(await get("/jxl/htj2k/sets.json")))) {
  const files = {};
  for (const [form, end] of Object.entries(FORMS)) files[form] = await Promise.all(names.map((n) => get(`/jxl/${end.endsWith("j2c") ? "htj2k" : "corpus"}/${n}${end}`)));
  // Chrome's clock has steps of 0.1 ms.
  console.log(JSON.stringify({ title, times: await measure(ways, files, decoders, 15, 10) }));
}
console.log("done");
