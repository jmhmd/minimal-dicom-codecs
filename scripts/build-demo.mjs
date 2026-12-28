// Brings the pages in docs/ up to date (for GitHub Pages or local HTTP serving). The HTJ2K demo gets the compiled wasm module, JS host, NOTICE,
// six compact medical HTJ2K sample frames, and the latest benchmark run; the landing page the numbers in its text.
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

const SAMPLES = [
  { id: "CT1", file: "CT1.j2c", src: ".tools/refs/openjphjs/test/fixtures/j2c/CT1.j2c", label: "CT Scan", kind: "Lossless 5/3 · 16-bit signed", note: "Chest CT (512×512, signed)" },
  { id: "MR1", file: "MR1.j2c", src: ".tools/refs/openjphjs/test/fixtures/j2c/MR1.j2c", label: "MRI Brain", kind: "Lossless 5/3 · 16-bit signed", note: "Brain MR (512×512, high dynamic range)" },
  { id: "RG3", file: "RG3.j2c", src: ".tools/refs/openjphjs/test/fixtures/j2c/RG3.j2c", label: "X-Ray", kind: "Lossless 5/3 · 16-bit", note: "Chest radiograph (1760×1760, 868 KB lossless)" },
  { id: "RG3_lossy", file: "RG3_lossy.j2c", src: "build/lossy/RG3_lossy.j2c", label: "X-Ray 9/7", kind: "Lossy 9/7 · 16-bit", note: "Same 1760×1760 radiograph in 38.5 KB (22× smaller)" },
  { id: "US1", file: "US1.j2c", src: ".tools/refs/openjphjs/test/fixtures/j2c/US1.j2c", label: "Ultrasound", kind: "Lossless 5/3 · 8-bit RGB", note: "Color ultrasound with RCT color transform (640×480)" },
  { id: "VL1", file: "VL1.j2c", src: ".tools/refs/openjphjs/test/fixtures/j2c/VL1.j2c", label: "Endoscopy", kind: "Lossless 5/3 · 8-bit RGB", note: "Visible-light clinical color frame (756×486)" },
];

const FRAMES_META = [
  { id: "CT1", size: "512×512", format: "16-bit signed", codedMB: 0.19, bpp: 5.65 },
  { id: "XA1", size: "1024×1024", format: "16-bit", codedMB: 0.43, bpp: 3.28 },
  { id: "RG3", size: "1760×1760", format: "16-bit", codedMB: 0.89, bpp: 2.30 },
  { id: "MG1", size: "3064×4774", format: "16-bit", codedMB: 12.86, bpp: 7.04 },
  { id: "US1", size: "640×480 RGB", format: "8-bit", codedMB: 0.17, bpp: 1.45 },
  { id: "4K", size: "3840×2160 RGB", format: "12-bit", codedMB: 20.00, bpp: 6.43 },
  { id: "XA1 lossy", size: "1024×1024", format: "16-bit 9/7", codedMB: 0.03, bpp: 0.23 },
  { id: "RG3 lossy", size: "1760×1760", format: "16-bit 9/7", codedMB: 0.04, bpp: 0.10 },
  { id: "US1 lossy", size: "640×480 RGB", format: "8-bit 9/7", codedMB: 0.17, bpp: 1.50 },
  { id: "4K lossy", size: "3840×2160 RGB", format: "12-bit 9/7", codedMB: 1.93, bpp: 0.62 },
];

const DEMO = "docs/htj2k";
mkdirSync(`${DEMO}/samples`, { recursive: true });
copyFileSync("build/dist/htj2k.wasm", `${DEMO}/htj2k.wasm`);
copyFileSync("web/htj2k.mjs", `${DEMO}/htj2k.mjs`);
copyFileSync("htj2k/NOTICE", `${DEMO}/NOTICE`);
writeFileSync("docs/.nojekyll", "");

const manifest = [];
for (const s of SAMPLES) {
  if (!existsSync(s.src)) {
    console.warn(`skipping missing sample: ${s.src}`);
    continue;
  }
  copyFileSync(s.src, `${DEMO}/samples/${s.file}`);
  const bytes = readFileSync(`${DEMO}/samples/${s.file}`).length;
  manifest.push({ id: s.id, file: `samples/${s.file}`, label: s.label, kind: s.kind, note: s.note, bytes });
}
writeFileSync(`${DEMO}/samples/manifest.json`, JSON.stringify(manifest, null, 2) + "\n");

const runs = JSON.parse(readFileSync("bench/results.json", "utf8"));
const latest = runs.at(-1);
writeFileSync(`${DEMO}/benchmarks.json`, JSON.stringify({ ...latest, frames: FRAMES_META }, null, 2) + "\n");

// The landing page: the bar graphs between its two comments, and the text of every element with data-number.
const { wasm } = latest, { modules, pictures } = JSON.parse(readFileSync("docs/jxl/benchmarks.json", "utf8"));
// The decoders by the names of their builds in the benchmarks. Each graph takes the best build.
const HTJ2K = { "This decoder": ["blood"], j2k: ["j2k"], "nd-image-codecs": ["ndic"], OpenHTJ2K: ["openhtj2k"], OpenJPH: ["openjph", "openjph-own", "cornerstone"] };
const JXL = { "This decoder": ["blood"], "Chrome's own": ["chrome"], libjxl: ["libjxl", "jsquash"], "jxl-rs": ["jxlrs"] };
const tile = pictures.find((p) => p.title === "tissue tiles, 512 px").chrome, moduleOf = (who) => modules[who === "blood" ? "jxl" : who];
const short = (v) => v.toFixed(v >= 10 ? 0 : v >= 1 ? 1 : 2);

/** One bar for each decoder that `value` knows, the shortest first. The first of `names` is the decoder here. */
function graph(title, unit, names, value) {
  const rows = Object.entries(names).map(([name, builds]) => ({ name, value: Math.min(...builds.map(value).filter((v) => v !== undefined)) })).filter((r) => r.value < Infinity);
  const [own] = rows, most = Math.max(...rows.map((r) => r.value));
  const bars = rows.toSorted((a, b) => a.value - b.value).map((r) => {
    const tip = `${r.name}: ${short(r.value)} ${unit}${r === own ? "" : `, ${short(r.value / own.value)} times this decoder`}`;
    return `
                <div class="bar-row${r === own ? " ours" : ""}" title="${tip}">
                  <div class="bar-label">${r.name}</div>
                  <div class="bar-track"><div class="bar-fill" style="width:${((100 * r.value) / most).toFixed(1)}%"></div></div>
                  <div class="bar-val">${short(r.value)} ${unit}</div>
                </div>`;
  });
  return `
            <div>
              <h4>${title}</h4>
              <div class="bar-chart">${bars.join("")}
              </div>
            </div>`;
}
const GRAPHS = `
          <div>
            <h3>HTJ2K decoder</h3>${[
    graph("Time to decode a lossless CT image, 512 × 512", "ms", HTJ2K, (who) => wasm[who].ms.CT1),
    graph("Download, with brotli", "KB", HTJ2K, (who) => wasm[who].size.brotli / 1000),
    graph("Memory for a mammogram, 3064 × 4774", "MB", HTJ2K, (who) => wasm[who].used.MG1 / 1048576),
  ].join("")}
          </div>
          <div>
            <h3>JPEG XL decoder</h3>${[
    graph("Time to decode a tissue tile, 512 × 512", "ms", JXL, (who) => tile[`${who} steps 0`]),
    graph("Download, with brotli", "KB", JXL, (who) => moduleOf(who) && moduleOf(who).brotli / 1000),
    graph("Memory for the same tile", "MB", JXL, (who) => moduleOf(who) && moduleOf(who).memory / 1048576),
  ].join("")}
          </div>
          `;

const lossy = Object.keys(wasm.blood.ms).filter((id) => id.endsWith("lossy"));
const mean = (who) => Math.exp(lossy.reduce((sum, id) => sum + Math.log(wasm[who].ms[id] / wasm.blood.ms[id]), 0) / lossy.length);
const saving = pictures.map(({ bytes }) => 100 * (1 - bytes.steps / bytes.jpeg)), slower = pictures.map(({ chrome }) => chrome["blood steps 0"] / chrome["chrome jpeg 0"]);
const NUMBERS = {
  "openhtj2k-lossy": `${mean("openhtj2k").toFixed(1)} times`,
  "jpeg-saving": `${Math.min(...saving).toFixed(0)} to ${Math.max(...saving).toFixed(0)}%`,
  "jpeg-slower": `${Math.min(...slower).toFixed(1)} to ${Math.max(...slower).toFixed(1)} times`,
};
const page = readFileSync("docs/index.html", "utf8")
  .replace(/(<!-- graphs[^>]*-->)[^]*(<!-- end of graphs -->)/, (_, before, after) => before + GRAPHS + after)
  .replace(/(<\w+ data-number="([\w-]+)">)[^<]*/g, (_, tag, name) => {
    if (!(name in NUMBERS)) throw new Error(`docs/index.html asks for a number that nobody works out: ${name}`);
    return tag + NUMBERS[name];
  });
writeFileSync("docs/index.html", page);

console.log(`docs/ ready: ${manifest.length} samples, wasm=${readFileSync(`${DEMO}/htj2k.wasm`).length} B`, NUMBERS);
