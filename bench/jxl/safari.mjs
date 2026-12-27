// This repo's decoders in JavaScriptCore, Safari's engine, with the shell that macOS ships:
//   /System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc -m bench/jxl/safari.mjs [-- check]
// Measures for compare.mjs, or checks that the corpus gives the same pixels as the native library, whose hashes scripts/verify-jxl.sh leaves behind.
import { createDecoder as createHtj2k } from "../../web/htj2k.mjs";
import { createDecoder as createJxl } from "../../web/jxl.mjs";
import { hash } from "./common.mjs";
import { FORMS, measure, SIZES } from "./measure.mjs";

globalThis.performance ??= { now: () => preciseTime() * 1000 };
const bytes = (path) => readFile(path, "binary"), jxl = await createJxl(bytes("build/dist/jxl.wasm"));

if (globalThis.arguments?.[0] === "check") {
  const lines = readFile("build/jxl/corpus/hashes.txt").trim().split("\n");
  for (const line of lines) {
    const [, name, ...hashes] = line.split(" "), file = bytes(`build/jxl/corpus/${name}.jxl`);
    for (const reduce of SIZES) if (hash(jxl.decode(file, { reduce }).pixels) !== +hashes[reduce]) throw new Error(`${name} differs at 1:${1 << reduce}`);
  }
  print(`ok: ${lines.length} files give the same pixels in Safari's engine, at every size`);
} else {
  const htj2k = await createHtj2k(bytes("build/dist/htj2k.wasm")), target = new Uint8Array(1 << 24), forms = Object.keys(FORMS).filter((form) => form !== "jpeg");
  const blood = (file, reduce) => void (file[1] === 0x4f ? htj2k : jxl).decode(file, { reduce, target }), ways = forms.flatMap((form) => SIZES.map((reduce) => ({ who: "blood", form, reduce })));
  for (const { title, names } of JSON.parse(readFile("build/jxl/htj2k/sets.json"))) {
    const files = Object.fromEntries(forms.map((form) => [form, names.map((name) => bytes(`build/jxl/${FORMS[form].endsWith("j2c") ? "htj2k" : "corpus"}/${name}${FORMS[form]}`))]));
    print(JSON.stringify({ title, times: await measure(ways, files, { blood }, 15, 5) }));
  }
}
