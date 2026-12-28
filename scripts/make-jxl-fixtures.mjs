// Packs some of the drawn pictures of bench/jxl/make-corpus.py into jxl/testdata/frames.bin, for Blood's own tests and check-jxl.mjs. First
// `build/jxl/check` has to find them right: the hashes are of what the decoder itself makes of them.
//   node scripts/make-jxl-fixtures.mjs
// For each picture: the length of the codestream, for each size a hash of its pixels, the full one first, or 0 if the decoder has to refuse it, all of these
// 32-bit numbers, and the codestream, filled up to a multiple of four bytes.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createDecoder } from "../web/jxl.mjs";
import { codestream, hash } from "../bench/jxl/common.mjs";

const CHOICE = {
  "fix-444": "plain prog fd1 e1 e3 e8 e9 fd4 q nocfl", "fix-420": "plain prog fd1 e1 e9", "fix-422": "plain prog", "fix-440": "plain prog", "fix-grey": "plain prog e1 e9",
  "fix-rgb": "plain prog e9", "fix-wide": "plain prog centre", "fix-tall": "prog centre e1", "fix-dot": "plain prog", "fix-small": "prog", "fix-noise": "plain e1", "fix-icc": "plain", "fix-turned": "plain",
  "fix-shades": "plain fd1 e3 e8 e9 e10", "fix-high": "plain prog", "fix-high-grey": "prog", "fix-fine": "plain prog e1", "fix-same": "prog", "fix-odd": "plain",
};
const decoder = await createDecoder(readFileSync("build/dist/jxl.wasm")), parts = [];
for (const [name, forms] of Object.entries(CHOICE)) for (const form of forms.split(" ")) {
  const bytes = codestream(readFileSync(`build/jxl/corpus/${name}-${form}.jxl`));
  const hashes = [0, 1, 2, 3].map((reduce) => (form === "q" || name === "fix-odd" ? 0 : hash(decoder.decode(bytes, { reduce }).pixels)));
  parts.push(Buffer.from(Uint32Array.of(bytes.length, ...hashes).buffer), bytes, Buffer.alloc(-bytes.length & 3));
}
mkdirSync("jxl/testdata", { recursive: true });
const all = Buffer.concat(parts);
writeFileSync("jxl/testdata/frames.bin", all);
console.log(`jxl/testdata/frames.bin: ${parts.length / 3} pictures, ${all.length} bytes`);
