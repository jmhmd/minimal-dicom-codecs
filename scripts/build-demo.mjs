// Brings the pages in docs/ up to date (for GitHub Pages or local HTTP serving): the modules, hosts and samples of the demos, and from the benchmarks every
// graph, table and number.
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

// The samples are images of the benchmarks, so that the times can be compared. This tile and this ultrasound image are the nearest to the average of their sets.
const FRAMES = ".tools/refs/openjphjs/test/fixtures/j2c", CORPUS = "build/jxl/corpus";
const FILES = {
  "htj2k/htj2k.wasm": "build/dist/htj2k.wasm",
  "htj2k/htj2k.mjs": "web/htj2k.mjs",
  "htj2k/NOTICE": "htj2k/NOTICE",
  "htj2k/samples/CT1.j2c": `${FRAMES}/CT1.j2c`,
  "htj2k/samples/RG3.j2c": `${FRAMES}/RG3.j2c`,
  "htj2k/samples/RG3_lossy.j2c": "build/lossy/RG3_lossy.j2c",
  "htj2k/samples/US1.j2c": `${FRAMES}/US1.j2c`,
  "jxl/jxl.wasm": "build/dist/jxl.wasm",
  "jxl/jxl.mjs": "web/jxl.mjs",
  "jxl/NOTICE": "jxl/NOTICE",
  "jxl/samples/tile.jxl": `${CORPUS}/tile-A600-00-prog.jxl`,
  "jxl/samples/tissue.jxl": `${CORPUS}/area-444-prog.jxl`,
  "jxl/samples/ultrasound.jxl": `${CORPUS}/us-2x1-prog.jxl`,
};
for (const [to, from] of Object.entries(FILES)) {
  if (!existsSync(from)) {
    console.warn(`docs/${to} stays as it is, because this is missing: ${from}`);
    continue;
  }
  mkdirSync(dirname(`docs/${to}`), { recursive: true });
  copyFileSync(from, `docs/${to}`);
}

const { wasm, native, held } = JSON.parse(readFileSync("bench/results.json", "utf8")).at(-1), { modules, pictures } = JSON.parse(readFileSync("bench/jxl/results.json", "utf8"));
// The decoders by the names of their builds in the benchmarks. Each number is that of the best build.
const HTJ2K = { "This decoder": ["blood"], j2k: ["j2k"], "nd-image-codecs": ["ndic"], OpenHTJ2K: ["openhtj2k"], OpenJPH: ["openjph", "openjph-own", "cornerstone"] };
const JXL = { "This decoder": ["blood"], "Chrome's own": ["chrome"], libjxl: ["libjxl", "jsquash"], "jxl-rs": ["jxlrs"] };
const tile = pictures.find((p) => p.title === "tissue tiles, 512 px"), moduleOf = (who) => modules[who === "blood" ? "jxl" : who];
const MB = 1048576, short = (v) => v.toFixed(v >= 10 ? 0 : v >= 1 ? 1 : 2), best = (builds, value) => Math.min(...builds.map(value).filter((v) => v !== undefined));

/** One bar for each of `rows`, the shortest first: { name, note, value, ours, tip }. `shared` of each value is the same for all, and drawn lighter. */
function bars(title, unit, rows, shared = 0) {
  const most = Math.max(...rows.map((r) => r.value));
  const bars = rows.toSorted((a, b) => a.value - b.value).map((r) => `
                <div class="bar-row${r.ours ? " ours" : ""}" title="${r.name}: ${short(r.value)} ${unit}${r.tip}">
                  <div class="bar-label">${r.name}${r.note ? `<span class="note">${r.note}</span>` : ""}</div>
                  <div class="bar-track">${shared ? `<div class="bar-fill shared" style="width:${((100 * shared) / most).toFixed(1)}%"></div>` : ""}<div class="bar-fill" style="width:${((100 * (r.value - shared)) / most).toFixed(1)}%"></div></div>
                  <div class="bar-val">${short(r.value)} ${unit}</div>
                </div>`);
  return `
            <div>
              <h4>${title}</h4>${shared ? `
              <p class="key"><i class="shared"></i>file and image, ${short(shared)} ${unit} for each <i></i>WebAssembly</p>` : ""}
              <div class="bar-chart">${bars.join("")}
              </div>
            </div>`;
}
/** Every decoder that `value` knows. The first of `names` is the one here. */
function graph(title, unit, names, value, shared) {
  const rows = Object.entries(names).map(([name, builds]) => ({ name, value: best(builds, value) })).filter((r) => r.value < Infinity);
  const [own] = rows;
  const inside = (r) => (shared ? `, ${short(r.value - shared)} ${unit} of it in WebAssembly` : "");
  return bars(title, unit, rows.map((r) => ({ ...r, ours: r === own, tip: inside(r) + (r === own ? "" : `, ${short(r.value / own.value)} times this decoder`) })), shared);
}
/** The two decoders here on the same tile, with how much of the file it takes. */
function both(title, reduce) {
  const time = (form) => tile.chrome[`blood ${form} ${reduce}`], jxl = time("steps");
  return bars(title, "ms", Object.entries({ "JPEG XL": "steps", "HTJ2K, lossless": "lossless", "HTJ2K, lossy": "same" }).map(([name, form]) => (
    { name, note: `${short((tile.bytes[form] * tile.needs[form][reduce]) / 1000)} KB`, value: time(form), ours: true, tip: form === "steps" ? "" : `, JPEG XL takes ${short(jxl / time(form))} times as long` })));
}
/** A column for each decoder, the one here first. `groups` are pairs of a title and its rows, `rows` pairs of a name and a value. */
function table(names, groups) {
  const cells = (tag, texts) => texts.map((text, i) => `<${tag}${i === 1 ? ' class="ours"' : ""}>${text}</${tag}>`).join("");
  const row = ([name, value]) => `
              <tr>${cells("td", [name, ...Object.values(names).map((builds) => best(builds, value)).map((v) => (v < Infinity ? short(v) : "–"))])}</tr>`;
  return `
        <div class="table-wrap">
          <table class="data">${groups.map(([title, rows], i) => `
            <tbody>
              <tr>${i ? `<th colspan="${Object.keys(names).length + 1}">${title}</th>` : cells("th", [title, ...Object.keys(names)])}</tr>${rows.map(row).join("")}
            </tbody>`).join("")}
          </table>
        </div>
        `;
}

const IMAGES = { CT1: "CT, 512 × 512", XA1: "Angiogram, 1024 × 1024", RG3: "X-ray, 1760 × 1760", MG1: "Mammogram, 3064 × 4774", US1: "Ultrasound in color, 640 × 480", "4K": "Color with 12 bits, 3840 × 2160" };
const ids = Object.keys(wasm.blood.ms), timed = (some) => some.map((id) => [IMAGES[id.split(" ")[0]], (who) => wasm[who].ms[id]]);
const lossless = ids.filter((id) => id in IMAGES), lossy = ids.filter((id) => id.endsWith("lossy"));
const SETS = { "slide tiles, 240 and 256 px": "Slide tile, 240 or 256 pixels each way", "tissue tiles, 512 px": "Tissue tile, 512 × 512", "ultrasound, 320 x 240": "Ultrasound, 320 × 240", "ultrasound, 640 x 480": "Ultrasound, 640 × 480", "tissue, 2268 x 1512": "Tissue, 2268 × 1512" };

const PARTS = {
  graphs: `
          <div>
            <h3>HTJ2K decoder</h3>${[
    graph("Time to decode a lossless CT image, 512 × 512", "ms", HTJ2K, (who) => wasm[who].ms.CT1),
    graph("Download, with brotli", "KB", HTJ2K, (who) => wasm[who].size.brotli / 1000),
    graph("Memory for a mammogram, 3064 × 4774", "MB", HTJ2K, (who) => (held.MG1 + wasm[who].used.MG1) / MB, held.MG1 / MB),
  ].join("")}
          </div>
          <div>
            <h3>JPEG XL decoder</h3>${[
    graph("Time to decode a tissue tile, 512 × 512", "ms", JXL, (who) => tile.chrome[`${who} steps 0`]),
    graph("Download, with brotli", "KB", JXL, (who) => moduleOf(who) && moduleOf(who).brotli / 1000),
    graph("Memory for the same tile", "MB", JXL, (who) => moduleOf(who) && moduleOf(who).total / MB, (modules.jxl.total - modules.jxl.memory) / MB),
  ].join("")}
          </div>
          <h3>Both decoders on the same tissue tiles</h3>${both("Time to decode at full resolution, 512 × 512", 0)}${both("Time to decode a subresolution, 128 × 128", 2)}
          `,
  "htj2k-table": table(HTJ2K, [
    ["Lossless images, ms", timed(lossless)],
    ["Lossy images, ms", timed(lossy)],
    ["Subresolution 1:4, ms", timed(["RG3 /4", "MG1 /4"])],
    ["Decoder", [["Download with brotli, KB", (who) => wasm[who].size.brotli / 1000], ["Memory for the mammogram, with file and image, MB", (who) => (held.MG1 + wasm[who].used.MG1) / MB], ["Of that in WebAssembly, MB", (who) => wasm[who].used.MG1 / MB]]],
  ]),
  "jxl-table": table({ ...JXL, "JPEG file in Chrome": ["jpeg"] }, [
    ["Images, ms", pictures.map(({ title, chrome }) => [SETS[title], (who) => (who === "jpeg" ? chrome["chrome jpeg 0"] : chrome[`${who} steps 0`])])],
    ["Decoder", [["Download with brotli, KB", (who) => moduleOf(who) && moduleOf(who).brotli / 1000], ["Memory for a tissue tile, with file and image, MB", (who) => moduleOf(who) && moduleOf(who).total / MB], ["Of that in WebAssembly, MB", (who) => moduleOf(who) && moduleOf(who).memory / MB]]],
  ]),
};

// What ingest() makes of each transfer syntax, as in FORMATS.md. The numbers follow 1.2.840.10008.1.2.
const SYNTAXES = [
  ["HTJ2K, lossless", ".4.202", "every pixel stays the same", [
    ["Implicit VR Little Endian", ""], ["Explicit VR Little Endian", ".1"], ["Explicit VR Big Endian", ".2"], ["Encapsulated Uncompressed", ".1.98"],
    ["Deflated Explicit VR", ".1.99"], ["Deflated Image Frame", ".8.1"], ["RLE Lossless", ".5"], ["JPEG Lossless", ".4.57"], ["JPEG Lossless SV1", ".4.70"],
    ["JPEG-LS Lossless", ".4.80"], ["JPEG-LS Near-Lossless", ".4.81"], ["JPEG 2000 Lossless", ".4.90"], ["JPEG XL Lossless", ".4.110"],
    ["HTJ2K Lossless", ".4.201"], ["HTJ2K Lossless RPCL", ".4.202"], ["JPEG Extended, 12 bits", ".4.51"],
  ]],
  ["JPEG XL", ".4.111", "the JPEG file can be rebuilt byte for byte", [
    ["JPEG Extended, 8 bits", ".4.51"], ["JPEG Baseline", ".4.50"], ["JPEG XL Recompression", ".4.111"], ["JPEG XL, from a JPEG file", ".4.112"],
  ]],
  ["HTJ2K, lossy", ".4.203", "pixels within 1, from rounding", [["JPEG 2000", ".4.91"], ["HTJ2K", ".4.203"]]],
  ["Deflate", ".1.99, .8.1", "every pixel stays the same", [["Segmentations, 1-bit images", ""], ["Floating-point maps", ""]]],
  ["Not converted", "", "the file stays as it came", [
    ["JPEG XL, from pixels", ".4.112"], ["JPEG 2000 Part 2", ".4.92–93"], ["JPIP", ".4.94–95, .4.204–205"],
    ["Video and audio", ".4.100–108, .7"],
  ]],
];
/** A line from each transfer syntax to its result. The results stand between the middle of their lines and an even distribution, so that they do not touch. */
function flow(groups) {
  const [ROW, GAP] = [22, 10], rows = groups.reduce((n, g) => n + g[3].length, 0), height = rows * ROW + (groups.length - 1) * GAP;
  let top = 0;
  const parts = groups.map(([name, uid, kept, from], i) => {
    const middle = top + (from.length * ROW) / 2, to = Math.round((middle + ((i + 0.5) * height) / groups.length) / 2), last = i === groups.length - 1;
    const lines = from.map((_, k) => top + (k + 0.5) * ROW).map((y) => `M0 ${y}C50 ${y} 50 ${to} 100 ${to}`).join("");
    top += from.length * ROW + GAP;
    return {
      list: `
              <ul aria-label="${last ? name : `Become ${name}`}">${from.map(([n, u]) => `<li>${n}<span>${u}</span></li>`).join("")}</ul>`,
      path: `<path${last ? ' class="kept"' : ""} d="${lines}"/>`,
      box: `
              <li${last ? ' class="kept"' : ""} style="top:${to}px"><b>${name}</b> <span>${uid}</span><br>${kept}</li>`,
    };
  });
  return `
          <div class="flow">
            <h3>Arrives as</h3><h3>Stored as</h3>
            <div class="flow-from">${parts.map((p) => p.list).join("")}
            </div>
            <svg viewBox="0 0 100 ${height}" height="${height}" preserveAspectRatio="none" aria-hidden="true">${parts.map((p) => p.path).join("")}</svg>
            <ul class="flow-to">${parts.map((p) => p.box).join("")}
            </ul>
          </div>
          `;
}
PARTS.syntaxes = flow(SYNTAXES);

const range = (values, digits) => `${Math.min(...values).toFixed(digits)} to ${Math.max(...values).toFixed(digits)}`;
const mean = (found, who, some) => Math.exp(some.reduce((sum, id) => sum + Math.log(found[who].ms[id] / found.blood.ms[id]), 0) / some.length);
const lead = (sizes) => pictures.flatMap(({ chrome }) => sizes.map((r) => chrome[`blood steps ${r}`] / chrome[`blood lossless ${r}`]));
const NUMBERS = {
  "htj2k-download": `${short(wasm.blood.size.brotli / 1000)} KB`,
  "openhtj2k-lossy": `${mean(wasm, "openhtj2k", lossy).toFixed(1)} times`,
  "j2k-native": `${mean(native, "j2k", lossless).toFixed(1)} times`,
  "openhtj2k-native": `${mean(native, "openhtj2k", lossy).toFixed(1)} times`,
  "jxl-download": `${short(modules.jxl.brotli / 1000)} KB`,
  "jxl-native": `${range(pictures.flatMap((p) => ["libjxl", "jxlrs"].map((who) => p.native[`${who} steps 0`] / p.native["blood steps 0"])), 1)} times`,
  "steps-cost": `${range(pictures.map(({ bytes }) => 100 * (bytes.steps / bytes.plain - 1)), 0)}%`,
  "jpeg-saving": `${range(pictures.map(({ bytes }) => 100 * (1 - bytes.steps / bytes.jpeg)), 0)}%`,
  "jpeg-growth": `${range(pictures.map(({ bytes }) => bytes.lossless / bytes.jpeg), 0)} times`,
  "jpeg-slower": `${range(pictures.map(({ chrome }) => chrome["blood steps 0"] / chrome["chrome jpeg 0"]), 1)} times`,
  "tile-jpeg": `${short(tile.bytes.jpeg / 1000)} KB`,
  "htj2k-lead": `${range(lead([0]), 1)} times`,
  "htj2k-lead-small": `${range(lead([1, 2, 3]), 0)} times`,
};

for (const page of ["docs/index.html", "docs/htj2k/index.html", "docs/jxl/index.html"]) {
  const known = (all, name) => {
    if (!(name in all)) throw new Error(`${page} asks for something that nobody works out: ${name}`);
    return all[name];
  };
  writeFileSync(page, readFileSync(page, "utf8")
    .replace(/(<!-- begin ([\w-]+) -->)[^]*?(<!-- end \2 -->)/g, (_, before, name, after) => before + known(PARTS, name) + after)
    .replace(/(<\w+ data-number="([\w-]+)">)[^<]*/g, (_, tag, name) => tag + known(NUMBERS, name)));
}
console.log("docs/ is up to date", NUMBERS);
