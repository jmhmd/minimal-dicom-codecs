// This repo's decoder against OpenJPH, on every HTJ2K tile that the Python scripts have saved, at full size and at three smaller ones.
import { readdirSync, readFileSync } from "node:fs";
import { DECODERS } from "../rivals.mjs";
import { createDecoder } from "../../web/htj2k.mjs";

process.chdir(new URL("../..", import.meta.url).pathname);
const ours = await createDecoder(readFileSync("build/dist/htj2k.wasm")), theirs = await DECODERS.openjph.load(), count = { equal: 0, "within 1": 0, wrong: 0 };
// Half: colour at half width, which this decoder does not take.
for (const folder of ["tiles", "views", "jpeg2000", "converted", "fluorescence", "lossless"]) for (const file of readdirSync(`build/pathology/${folder}`).filter((f) => f.endsWith(".j2c") && !f.startsWith("half"))) for (const reduce of [0, 1, 2, 3]) {
  const bytes = readFileSync(`build/pathology/${folder}/${file}`), a = ours.decode(bytes, { reduce }).pixels, b = new a.constructor(theirs.decode(bytes, a.byteLength, reduce).pixels.slice().buffer); let most = 0;
  if (a.length !== b.length) throw new Error(`${file}: ${a.length} samples instead of ${b.length}`);
  for (let i = 0; i < a.length; i++) most = Math.max(most, Math.abs(a[i] - b[i]));
  const verdict = most === 0 ? "equal" : most === 1 && !["fluorescence", "lossless"].includes(folder) ? "within 1" : "wrong"; count[verdict]++; if (verdict === "wrong") console.log(`${folder}/${file}, size 1/${2 ** reduce}: off by ${most}`);
}
console.log(`decodes compared with OpenJPH's: ${Object.entries(count).map(([k, n]) => `${n} ${k}`).join(", ")}`); process.exit(count.wrong ? 1 : 0);
