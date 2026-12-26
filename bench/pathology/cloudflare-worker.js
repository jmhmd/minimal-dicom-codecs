// Runs in a Worker: packs JPEG tiles as JPEG XL and gives them back, with two packages, and turns JPEG 2000 into HTJ2K.
import createConverter from "./convert.mjs";
import converterWasm from "./convert.wasm";
import createDecoder from "./decode.js";
import decoderWasm from "./decode.wasm";
import createEncoder from "./encode.js";
import encoderWasm from "./encode.wasm";
import { recompress, restore } from "./jpegxl/jpeg.workerd.mjs";

globalThis.location ??= { href: "https://worker/" }; // Emscripten's loaders read it, and Workers have none
/** Workers do not compile WebAssembly from bytes. It has to come as an imported module. */
const open = (create, wasm) => create({ instantiateWasm(imports, done) { WebAssembly.instantiate(wasm, imports).then((instance) => done(instance, wasm)); return {}; } });

const join = (...parts) => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of parts) { out.set(p, at); at += p.length; } return out; };
const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
/** The segments of a JPEG file's header, up to the one before the coded data, and that data. */
function split(b) { const head = []; for (let p = 2, last; ; ) { const n = 2 + (b[p + 2] << 8 | b[p + 3]); last = b[p + 1] === 0xda; head.push(b.subarray(p, (p += n))); if (last) return [head, b.subarray(p)]; } }

/** libjxl refuses JPEG files with a table for quantisation that no colour uses. */
function withoutUnusedTables(b) {
  const [head, data] = split(b), frame = head.find((s) => s[1] >= 0xc0 && s[1] <= 0xc2), used = new Set(Array.from({ length: frame[9] }, (_, i) => frame[12 + 3 * i]));
  return join(b.subarray(0, 2), ...head.filter((s) => s[1] !== 0xdb || used.has(s[4])), data);
}

async function cornerstone() {
  const E = await open(createEncoder, encoderWasm), D = await open(createDecoder, decoderWasm), encoder = new E.JpegXLEncoder(), decoder = new D.JpegXLDecoder();
  const encode = (b) => { encoder.getJpegBuffer(b.length).set(b); encoder.encodeJpeg(); return encoder.getEncodedBuffer().slice(); };
  return {
    pack(b) { try { return encode(b); } catch { return encode(withoutUnusedTables(b)); } },
    unpack(b) { decoder.getEncodedBuffer(b.length).set(b); decoder.decodeToJpeg(); return decoder.getJpegBuffer().slice(); },
    memory: () => `, ${Math.round((E.HEAPU8.length + D.HEAPU8.length) / 1e6)} MB of memory`,
  };
}
const jpegxl = { pack: async (b) => (await recompress(b, { effort: 3 })).bytes, unpack: async (b) => (await restore(b)).bytes, memory: () => "" };

export default {
  async fetch(_, { FILES }) {
    const read = async (path) => new Uint8Array(await (await FILES.fetch(`http://files/${path}`)).arrayBuffer());
    const load = async (folder, end) => { const names = JSON.parse(new TextDecoder().decode(await read(`${folder}/`))).map((f) => f.name); return Promise.all(names.filter((f) => f.endsWith(end)).sort().map((f) => read(`${folder}/${f}`))); };
    const clock = async () => { await read("jpeg/"); return Date.now(); }; // a Worker's clock stands still until it reads or writes something
    async function time(work, jobs) { for (const job of jobs.slice(0, 60)) await work(job); const out = [], start = await clock(); for (const job of jobs) out.push(await work(job)); return [out, ((await clock()) - start) / jobs.length]; }

    const lines = [], tiles = await load("jpeg", ".jpg"), size = (l) => l.reduce((n, b) => n + b.length, 0);
    for (const [name, codec] of [["@cornerstonejs/codec-libjxl", await cornerstone()], ["jpegxl, effort 3", jpegxl]]) {
      const [packed, packing] = await time(codec.pack, tiles), [back, unpacking] = await time(codec.unpack, packed);
      const exact = back.filter((b, i) => same(b, tiles[i])).length, repaired = back.filter((b, i) => !same(b, tiles[i]) && same(split(b)[1], split(tiles[i])[1])).length;
      lines.push(`${name}: ${packing.toFixed(1)} ms per tile to pack and ${unpacking.toFixed(1)} ms to give the JPEG back${codec.memory()}; ${(size(packed) / size(tiles)).toFixed(3)} of the size`,
        `  of ${tiles.length} tiles ${exact} came back byte for byte, ${repaired} once their original headers are put back, ${tiles.length - exact - repaired} WRONG`);
    }
    const C = await open(createConverter, converterWasm), convert = (b) => { const to = C._input(b.length); C.HEAPU8.set(b, to); const n = C._convert(), from = C._output(); return C.HEAPU8.slice(from, from + n); };
    const [copies, converting] = await time(convert, await load("converted", ".j2k")), wanted = await load("converted", ".j2c"), equal = copies.filter((b, i) => same(b, wanted[i])).length;
    lines.push(`JPEG 2000 to HTJ2K: ${converting.toFixed(1)} ms per tile, ${Math.round(C.HEAPU8.length / 1e6)} MB of memory; of ${copies.length} files ${equal} are the same as natively, ${copies.length - equal} WRONG`);
    return new Response(lines.join("\n"));
  },
};
