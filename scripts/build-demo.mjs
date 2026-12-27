// Builds static assets for the interactive demo page in docs/ (suitable for GitHub Pages or local HTTP serving).
// Copies the compiled wasm module, JS host, NOTICE, six compact medical HTJ2K sample frames, and the latest benchmark run.
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

const SAMPLES = [
  { id: "CT1", file: "CT1.j2c", src: ".tools/refs/openjphjs/test/fixtures/j2c/CT1.j2c", label: "CT Scan", kind: "Lossless 5/3 · 16-bit signed", note: "Abdominal CT (512×512, signed Hounsfield units)" },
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

mkdirSync("docs/samples", { recursive: true });
copyFileSync("build/dist/htj2k.wasm", "docs/htj2k.wasm");
copyFileSync("web/htj2k.mjs", "docs/htj2k.mjs");
copyFileSync("htj2k/NOTICE", "docs/NOTICE");
writeFileSync("docs/.nojekyll", "");

const manifest = [];
for (const s of SAMPLES) {
  if (!existsSync(s.src)) {
    console.warn(`skipping missing sample: ${s.src}`);
    continue;
  }
  copyFileSync(s.src, `docs/samples/${s.file}`);
  const bytes = readFileSync(`docs/samples/${s.file}`).length;
  manifest.push({ id: s.id, file: `samples/${s.file}`, label: s.label, kind: s.kind, note: s.note, bytes });
}
writeFileSync("docs/samples/manifest.json", JSON.stringify(manifest, null, 2) + "\n");

const runs = JSON.parse(readFileSync("bench/results.json", "utf8"));
const latest = runs.at(-1);
writeFileSync("docs/benchmarks.json", JSON.stringify({ ...latest, frames: FRAMES_META }, null, 2) + "\n");

console.log(`docs/ ready: ${manifest.length} samples, wasm=${readFileSync("docs/htj2k.wasm").length} B`);
