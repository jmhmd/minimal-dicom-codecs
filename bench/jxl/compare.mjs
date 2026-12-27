// This repo's JPEG XL decoder against its HTJ2K decoder, libjxl, OpenJPH and libjpeg-turbo, on the same pictures.
//   node bench/jxl/compare.mjs            measures everything in about two minutes and writes jxl/BENCHMARKS.md
//   node bench/jxl/compare.mjs PART...    measures only some of it again: native, wasm, chrome, safari, modules
//   node bench/jxl/compare.mjs table      writes the file again from what is there
// Needs what jxl/README.md says about running it, and a quiet machine.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { cpus, release, type } from "node:os";
import { fileURLToPath } from "node:url";
import { brotliCompressSync, gzipSync } from "node:zlib";
import { createDecoder } from "../../web/jxl.mjs";
import { blood, keeper } from "../frame.mjs";
import { run } from "../pathology/common.mjs";
import { DECODERS } from "../rivals.mjs";
import { FORMS, measure, SIZES } from "./measure.mjs";

const self = fileURLToPath(import.meta.url), LIBJXL = "build/pathology/npm/node_modules/@cornerstonejs/codec-libjxl/dist/jpegxlwasm_decode", OPENJPH = DECODERS.cornerstone.files;
const sets = JSON.parse(readFileSync("build/jxl/htj2k/sets.json")), file = (name, form) => readFileSync(`build/jxl/${FORMS[form].endsWith("j2c") ? "htj2k" : "corpus"}/${name}${FORMS[form]}`);
const JSC = "/System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc";
const RESULTS = "build/jxl/results.json", PARTS = ["native", "wasm", "chrome", "safari", "modules"];
const ask = (...args) => execFileSync(process.execPath, [self, "run", ...args], { encoding: "utf8", maxBuffer: 1 << 26 }).trim().split("\n").map((l) => JSON.parse(l));
const median = (l) => l.sort((a, b) => a - b)[l.length >> 1];

const load = {
  async jxl() { const d = await createDecoder(readFileSync("build/dist/jxl.wasm")), room = new Uint8Array(1 << 24); return (bytes, reduce) => d.decode(bytes, { reduce, target: room }); },
  async htj2k() { const d = await blood(); return (bytes, reduce) => d.decode(bytes, reduce); },
  async libjxl() {
    const { default: create } = await import(`../../${LIBJXL}.js`), M = await create({ print() {}, printErr() {}, wasmBinary: readFileSync(`${LIBJXL}.wasm`) }), d = new M.JpegXLDecoder(), keep = keeper();
    return (bytes) => { d.getEncodedBuffer(bytes.length).set(bytes); d.decode(); const out = d.getDecodedBuffer(); keep(out.length).set(out); };
  },
  async openjph() { const d = await DECODERS.cornerstone.load(); return (bytes, reduce) => d.decode(bytes, 0, reduce); },
};
const FILES = { jxl: ["build/dist/jxl.wasm", "web/jxl.mjs"], libjxl: [`${LIBJXL}.wasm`, `${LIBJXL}.js`], htj2k: DECODERS.blood.files, openjph: OPENJPH };
const TESTS = { jxl: "steps", libjxl: "steps", htj2k: "same", openjph: "same" };

const parts = {
  async wasm() {
    const [jxl, htj2k, libjxl, openjph] = await Promise.all([load.jxl(), load.htj2k(), load.libjxl(), load.openjph()]), decoders = { blood: (bytes, reduce) => (bytes[1] === 0x4f ? htj2k : jxl)(bytes, reduce), libjxl, openjph }, ways = [];
    for (const form of ["steps", "plain", "gradient"]) { for (const reduce of SIZES) ways.push({ who: "blood", form, reduce }); ways.push({ who: "libjxl", form, reduce: 0 }); }
    for (const form of ["same", "lossless"]) for (const who of ["blood", "openjph"]) for (const reduce of SIZES) ways.push({ who, form, reduce });
    for (const { title, names } of sets) {
      const files = Object.fromEntries(Object.keys(FORMS).map((form) => [form, names.map((n) => file(n, form))]));
      console.log(JSON.stringify({ title, times: await measure(ways, files, decoders, 15, 5) }));
    }
  },
  chrome: () => run("page.js"),
  safari: () => console.log(execFileSync(JSC, ["-m", "bench/jxl/safari.mjs"], { encoding: "utf8" }).trim()),
  native() { for (const { title, names } of sets) console.log(JSON.stringify({ title, times: execFileSync("build/jxl/speed", ["15", ...names], { encoding: "utf8" }).trim().split("\n").map((l) => JSON.parse(l)) })); },
  modules() {
    for (const [who, files] of Object.entries(FILES)) {
      const all = files.map((f) => readFileSync(f)), sum = (f) => all.reduce((n, b) => n + f(b).length, 0), tile = sets[1].names[0], runs = Array.from({ length: 9 }, () => ask("one", who, tile)[0]);
      console.log(JSON.stringify({ who, module: all[0].length, gzip: sum((b) => gzipSync(b, { level: 9 })), brotli: sum((b) => brotliCompressSync(b)), load: median(runs.map((r) => r.load)), first: median(runs.map((r) => r.first)), small: runs[0], large: ask("one", who, sets[4].names[0])[0] }));
    }
  },
  // One decoder in a process of its own. `touched`: the 16 KB pages of WebAssembly memory with anything but zeros in them.
  async one(who, name) {
    let memory; const { instantiate } = WebAssembly; WebAssembly.instantiate = async (...a) => { const made = await instantiate(...a); memory = (made.instance ?? made).exports; return made; };
    const bytes = file(name, TESTS[who]), t0 = performance.now(), decode = await load[who](), t1 = performance.now(); decode(bytes, 0); const t2 = performance.now();
    const all = new BigUint64Array(Object.values(memory).find((e) => e instanceof WebAssembly.Memory).buffer); let touched = 0;
    for (let p = 0; p < all.length; p += 2048) if (all.subarray(p, p + 2048).some((v) => v !== 0n)) touched += 16384;
    console.log(JSON.stringify({ load: t1 - t0, first: t2 - t1, linear: all.byteLength, touched }));
  },
};

const row = (cells) => `| ${cells.join(" | ")} |`, head = (cells) => `${row(cells)}\n|${cells.map((_, i) => (i ? "--:" : "---")).join("|")}|`;
const ms = (v) => (v === undefined ? "–" : v >= 10 ? v.toFixed(1) : v >= 1 ? v.toFixed(2) : v.toFixed(3)), mb = (v) => (v / 1048576).toFixed(1), kb = (v) => (v / 1000).toFixed(v < 99500 ? 1 : 0);
const NAMES = { blood: "**this repo's**", libjxl: "libjxl", openjph: "OpenJPH", turbo: "libjpeg-turbo", chrome: "Chrome's own" };
const TITLES = { steps: "JPEG XL with steps", plain: "JPEG XL, plain", gradient: "JPEG XL with steps, gradient", same: "HTJ2K, same size", lossless: "HTJ2K, lossless", jpeg: "JPEG" };

function grid(results) {
  const ways = results[0].times, find = (r, w) => r.times.find((t) => t.who === w.who && t.form === w.form && t.reduce === w.reduce)?.ms, order = Object.keys(TITLES);
  const table = (first, keep, name) => [head([first, ...results.map((r) => r.title)]), ...ways.filter(keep).sort((a, b) => order.indexOf(a.form) - order.indexOf(b.form)).map((w) => row([...name(w), ...results.map((r) => ms(find(r, w)))]))].join("\n");
  return `${table("full size, ms", (w) => !w.reduce, (w) => [`${TITLES[w.form]}: ${NAMES[w.who]}`])}\n\n${table("smaller sizes, ms", (w) => w.reduce, (w) => [`1:${1 << w.reduce}, ${TITLES[w.form]}: ${NAMES[w.who]}`])}`;
}

async function write(wanted) {
  const all = existsSync(RESULTS) ? JSON.parse(readFileSync(RESULTS)) : {};
  for (const part of wanted) {
    all[part] = { date: new Date().toISOString().slice(0, 16).replace("T", " "), found: ask(part) };
    writeFileSync(RESULTS, JSON.stringify(all));
  }
  const missing = PARTS.filter((part) => !all[part]);
  if (missing.length) return console.log(`still to be measured: ${missing.join(", ")}`);
  const [native, wasm, chrome, safari, modules] = PARTS.map((part) => all[part].found), jxl = await createDecoder(readFileSync("build/dist/jxl.wasm")), htj2k = await blood();
  const total = (names, f) => names.reduce((n, name) => n + f(name), 0), size = (names, form) => total(names, (n) => file(n, form).length);
  const needed = (form, reduce) => (s) => `${((100 * total(s.names, (n) => (form === "steps" ? jxl : htj2k).breakpoints(file(n, form))[reduce])) / size(s.names, "jpeg")).toFixed(0)}%`;
  const text = `# Benchmarks of the JPEG XL decoder

Written by \`node bench/jxl/compare.mjs\`, which measures everything again. Do not edit. [README.md](README.md#results) says what follows from it.
Last runs, UTC: ${PARTS.map((part) => `${part} ${all[part].date}`).join(", ")}. On ${cpus()[0].model}, node ${process.versions.node}, ${type()} ${release()}. One thread each, except for Chrome's own decoders.

## The pictures

${head(["KB for a picture", ...sets.map((s) => s.title)])}
${row(["pictures", ...sets.map((s) => s.names.length)])}
${Object.keys(TITLES).map((form) => row([TITLES[form], ...sets.map((s) => kb(size(s.names, form) / s.names.length))])).join("\n")}
${row(["HTJ2K, same size: difference from the JPEG", ...sets.map((s) => `${s.psnr.toFixed(1)} dB`)])}

- *JPEG XL* files are made from the JPEG files with \`cjxl --lossless_jpeg=1\`, and give them back byte for byte. *With steps*: \`--progressive_ac\`.
  *Gradient*: also \`--faster_decoding=1\`.
- *HTJ2K* files are made by OpenJPH from the pixels of the JPEG files. *Same size* means as large as JPEG XL with steps. These lose quality a second time.

Share of the JPEG file that a size takes, from the beginning of the file:

${head(["", ...sets.map((s) => s.title)])}
${["steps", "same", "lossless"].flatMap((form) => [3, 2, 1, 0].map((r) => row([`${TITLES[form]}, 1:${1 << r}`, ...sets.map(needed(form, r))]))).join("\n")}

## WebAssembly

In node, whose engine is Chrome's. *libjxl* and *OpenJPH* are Cornerstone's npm packages, \`codec-libjxl\` 1.2.1 and \`codec-openjph\` 2.4.12, both with SIMD.

${grid(wasm)}

## In Chrome

WebAssembly again, and Chrome's own decoders behind \`createImageBitmap\`. These work outside the page's thread, and seem to share large pictures among several:
the largest takes them less time than libjxl needs natively.

${grid(chrome)}

## In Safari's engine

The same modules in JavaScriptCore on the same machine, without a browser. iPhones have this engine too, but none was measured.

${grid(safari)}

## Native

libjxl \`191cf7e1\`, OpenJPH 0.33.0 and libjpeg-turbo 3.2.1, compiled for this machine. libjxl has no smaller sizes: the time at 1:8 is that of its first preview, at full
size. libjpeg-turbo has them, but needs the whole file for each.

${grid(native)}

## Module, memory and first picture

In fresh processes. *First picture*: from the module's bytes to the pixels of one ${sets[1].title.replace(/^.*, /, "")} tile. *Memory*: what holds data in WebAssembly memory afterwards,
and in brackets how much is reserved.

${head(["", "module, KB", "download with gzip, KB", "with brotli, KB", "first picture, ms", "memory for the tile, MB", `for ${sets[4].title.replace(/^.*, /, "")}, MB`])}
${modules.map((m) => row([{ jxl: "JPEG XL: **this repo's**", libjxl: "JPEG XL: libjxl", htj2k: "HTJ2K: **this repo's**", openjph: "HTJ2K: OpenJPH" }[m.who], kb(m.module), kb(m.gzip), kb(m.brotli), (m.load + m.first).toFixed(1), `${mb(m.small.touched)} (${mb(m.small.linear)})`, `${mb(m.large.touched)} (${mb(m.large.linear)})`])).join("\n")}

Downloads include the JavaScript that belongs to the module.
`;
  writeFileSync("jxl/BENCHMARKS.md", text);
  console.log("jxl/BENCHMARKS.md is written");
}

const [, , first, ...rest] = process.argv;
if (first === "run") await parts[rest[0]](...rest.slice(1));
else await write(first === "table" ? [] : first ? [first, ...rest] : PARTS);
