// The part of scripts/check-ingest.mjs that also runs in a browser: what becomes of the files in testdata/, against expected.json.
const ok = (right, what) => { if (!right) throw new Error(typeof what === "function" ? what() : what); };
const same = (a, b, what) => ok(JSON.stringify(a) === JSON.stringify(b), () => `${what} is ${JSON.stringify(a)?.slice(0, 300)} instead of ${JSON.stringify(b)?.slice(0, 300)}`);
const hash = async (parts) => [...new Uint8Array(await crypto.subtle.digest("SHA-1", await new Blob(parts).arrayBuffer()))].map((v) => v.toString(16).padStart(2, "0")).join("");
const SYNTAXES = "00083002";

/** `ingest` as it comes from createIngest(), our two decoders, and read(name), which gives the bytes of a file. */
export async function check(ingest, decoders, read) {
  const expected = JSON.parse(new TextDecoder().decode(await read("expected.json"))), wrong = [];
  for (const [name, wanted] of Object.entries(expected)) {
    try {
      await (wanted.reason ? refused : converted)(ingest, decoders, await read(`${name}.dcm`), wanted);
    } catch (e) {
      wrong.push(`${name}: ${e.message}`);
    }
  }
  return { count: Object.keys(expected).length, wrong };
}

async function refused(ingest, _, bytes, { reason }) {
  const { rejected } = await ingest(bytes), early = (await ingest.check(bytes)).rejected;
  ok(rejected, "it was not refused");
  same(rejected.reason, reason, "the reason");
  ok(!early || early.reason === reason, `check() refuses it for another reason, ${early?.reason}`);
}

async function converted(ingest, decoders, bytes, wanted) {
  const r = await ingest(bytes);
  ok(!r.rejected, () => `it was refused: ${r.rejected.reason}, ${r.rejected.message}`);
  const { from, transferSyntax, format, metadata, frames } = r, jxl = format === "jpeg-xl", { [SYNTAXES]: syntax, ...changes } = r.changes;
  same({ from, transferSyntax, label: metadata["00280004"].Value[0], frames: frames.length, changes: Object.keys(changes).sort() },
    { from: wanted.from, transferSyntax: wanted.transferSyntax, label: wanted.label, frames: wanted.frames, changes: wanted.changes }, "the result");
  same([syntax.Value, metadata[SYNTAXES].Value], [[transferSyntax], [transferSyntax]], "the transfer syntax");
  for (const [tag, value] of Object.entries(wanted.values ?? {})) same(metadata[tag], value, tag);
  same(await ingest.check(bytes), { format, transferSyntax, from }, "check()");
  const pixels = [];
  for (const [i, { bytes: b, breakpoints, brightness }] of frames.entries()) {
    const decoder = decoders[jxl ? "jxl" : "htj2k"], p = decoder.decode(b), last = breakpoints.length - 1;
    same([p.width, p.height, p.components, p.pixels.constructor.name], [metadata["00280011"].Value[0], metadata["00280010"].Value[0], metadata["00280002"].Value[0], wanted.type], "a frame");
    pixels.push(p.pixels);
    // Without steps only the smallest size of a JPEG XL file can come before the rest, and does not in files as small as here.
    ok(breakpoints.every((n, k) => (k === 0 ? n <= b.length : wanted.steps ? n < breakpoints[k - 1] : n === breakpoints[k - 1])), `the sizes take ${breakpoints}`);
    if (wanted.sizes) same(breakpoints.length, wanted.sizes, "the number of sizes");
    const small = (bytes) => decoder.decode(bytes, { reduce: last }).pixels;
    same([...small(b.subarray(0, breakpoints[last]))], [...small(b)], "the smallest size from the beginning of the file");
    if (wanted.means) wanted.means[i].forEach((mean, c) => {
      let sum = 0;
      for (let k = c; k < p.pixels.length; k += p.components) sum += p.pixels[k];
      const is = sum / (p.width * p.height) + (brightness?.[c] ?? 0);
      ok(Math.abs(is - mean) < 1, `colour ${c} is ${is} on average instead of ${mean}`);
    });
  }
  if (wanted.pixels) same(await hash(pixels), wanted.pixels, "the hash of the pixels");
  if (wanted.jpeg) same(await hash(await Promise.all(frames.map((f) => ingest.restoreJpeg(f.bytes)))), wanted.jpeg, "the hash of the JPEG files");
  if (wanted.metadata) header(metadata, wanted.metadata);
  // The complete file has the same in it, and stays as it is from now on.
  const again = await ingest(r.toFile()), bare = (frames) => frames.map((f) => ({ ...f, bytes: undefined }));
  same([again.from, again.transferSyntax, Object.keys(again.changes)], [format, transferSyntax, [SYNTAXES]], "the complete file");
  same(again.metadata, metadata, "the header of the complete file");
  same(bare(again.frames), bare(frames), "what comes with the frames of the complete file");
  same(await hash(again.frames.map((f) => f.bytes)), await hash(frames.map((f) => f.bytes)), "the hash of its frames");
}

/** DICOM JSON as pydicom makes it, which has "" for a missing value, an empty list for a sequence without items, and large numbers as numbers. */
function header(is, wanted) {
  const tidy = (e) => (e.vr !== "SQ" ? { vr: e.vr, Value: e.Value?.map((v) => (v === "" ? null : e.vr[1] === "V" ? Number(v) : v)), InlineBinary: e.InlineBinary }
    : { vr: "SQ", Value: e.Value?.length ? e.Value.map((item) => Object.fromEntries(Object.entries(item).map(([k, v]) => [k, tidy(v)]))) : undefined });
  for (const tag of new Set([...Object.keys(is), ...Object.keys(wanted)])) if (tag !== SYNTAXES) {
    ok(is[tag] && wanted[tag], `${tag} is ${is[tag] ? "not in the header of the source" : "missing"}`);
    same(tidy(is[tag]), tidy(wanted[tag]), tag);
  }
}
