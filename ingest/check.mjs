// The part of scripts/check-ingest.mjs that also runs in a browser: what becomes of the files in testdata/, against expected.json.
const ok = (right, what) => { if (!right) throw new Error(typeof what === "function" ? what() : what); };
const same = (a, b, what) => ok(JSON.stringify(a) === JSON.stringify(b), () => `${what} is ${JSON.stringify(a)?.slice(0, 300)} instead of ${JSON.stringify(b)?.slice(0, 300)}`);
const hash = async (parts) => [...new Uint8Array(await crypto.subtle.digest("SHA-1", await new Blob(parts).arrayBuffer()))].map((v) => v.toString(16).padStart(2, "0")).join("");
const SYNTAXES = "00083002";

/** `ingest` as it comes from createIngest(), our two decoders, and read(name), which gives the bytes of a file. */
export async function check(ingest, decoders, read) {
  const expected = JSON.parse(new TextDecoder().decode(await read("expected.json"))), wrong = [], seen = {};
  for (const [name, wanted] of Object.entries(expected)) {
    try {
      const { picture, file } = (await (wanted.reason ? refused : wanted.deflated ? deflated : converted)(ingest, decoders, await read(`${name}.dcm`), wanted)) ?? {};
      if (picture) same(file, (seen[picture] ??= file), "the hash of the frames, which are the same picture as in another file,");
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

/** The settings in the header of an HTJ2K frame, the lengths of its parts according to the header, and those that they have. */
function built(b) {
  const v = new DataView(b.buffer, b.byteOffset, b.length), told = [], parts = [];
  let settings, at = 2;
  for (let end; v.getUint16(at) !== 0xff90; at = end) {
    end = at + 2 + v.getUint16(at + 2);
    if (v.getUint16(at) === 0xff52) settings = [...b.subarray(at + 4, end)];
    if (v.getUint16(at) === 0xff55) for (let k = at + 8; k < end; k += 6) told.push(v.getUint32(k));
  }
  for (; v.getUint16(at) === 0xff90; at += v.getUint32(at + 6)) parts.push(v.getUint32(at + 6));
  return { settings, told, parts };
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
    if (!jxl) {
      const { settings, told, parts } = built(b), [flags, order, , layers, transform, levels, ...blocks] = settings;
      same([order, layers, told, parts.length], [2, 1, parts, levels + 1], "the order, the quality layers, the lengths in the header and the number of parts");
      if (transferSyntax.endsWith(".202")) same([flags, transform === 1, blocks], [0, wanted.label === "YBR_RCT", [4, 4, 0x40, 1]], "the settings of HTJ2K without loss");
    }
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
  same([again.from, again.transferSyntax, Object.keys(again.changes)], [transferSyntax.endsWith(".203") ? "htj2k-lossy" : format, transferSyntax, [SYNTAXES]], "the complete file");
  same(again.metadata, metadata, "the header of the complete file");
  same(bare(again.frames), bare(frames), "what comes with the frames of the complete file");
  const file = await hash(frames.map((f) => f.bytes));
  same(await hash(again.frames.map((f) => f.bytes)), file, "the hash of its frames");
  // However a picture arrives, it becomes the same file. Only what is recoded without going through pixels keeps some settings.
  return transferSyntax.endsWith(".203") ? undefined : { picture: [transferSyntax, wanted.label, metadata["00280101"].Value, wanted.pixels ?? wanted.jpeg, wanted.steps].join(), file };
}

async function inflated(bytes, inFile = false) {
  const through = (b) => new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer();
  // In files DICOM adds a zero to odd lengths, which browsers refuse.
  return new Uint8Array(await through(bytes).catch((e) => { if (!inFile) throw e; return through(bytes.subarray(0, -1)); }));
}

/** Masks and floating-point numbers. */
async function deflated(ingest, _, bytes, wanted) {
  const r = await ingest(bytes), { from, transferSyntax } = wanted, text = (b) => String.fromCharCode(...b);
  ok(!r.rejected, () => `it was refused: ${r.rejected.reason}, ${r.rejected.message}`);
  const { frames, metadata } = r, { [SYNTAXES]: syntax, ...changes } = r.changes, hashes = (frames) => frames && Promise.all(frames.map(async (f) => hash([await inflated(f.bytes)])));
  same([r.format, r.from, r.transferSyntax, Object.keys(changes).sort()], ["deflate", from, transferSyntax, wanted.changes], "the result");
  same([syntax.Value, metadata[SYNTAXES].Value], [[transferSyntax], [transferSyntax]], "the transfer syntax");
  same(await ingest.check(bytes), { format: "deflate", transferSyntax, from }, "check()");
  same(await hashes(frames), wanted.frames, "the hashes of the frames");
  same(frames?.map((f) => f.breakpoints), frames?.map((f) => [f.bytes.length]), "what the sizes take");
  // Of the complete file only the beginning can be read without inflating the rest, and it tells that.
  const file = new Uint8Array(await r.toFile().arrayBuffer()), start = 144 + new DataView(file.buffer).getUint32(140, true);
  same([text(file.subarray(128, 132)), /1\.2\.840\.10008\.1\.2\.1\.99/.test(text(file.subarray(132, start))), file.length % 2], ["DICM", true, 0], "the beginning of the complete file");
  const set = await inflated(file.subarray(start), true), tag = parseInt(wanted.tag, 16), head = new Uint8Array(12), view = new DataView(head.buffer);
  view.setUint16(0, tag >>> 16, true); view.setUint16(2, tag & 0xffff, true); head.set([...wanted.vr].map((c) => c.charCodeAt()), 4); view.setUint32(8, wanted.length, true);
  let at = set.length - 12 - wanted.length;
  while (at >= 0 && head.some((v, i) => set[at + i] !== v)) at--;
  ok(at >= 0, "the complete file has no pixels of the right type and length");
  same(await hash([set.subarray(at + 12, at + 12 + wanted.length)]), wanted.pixels, "the hash of its pixels");
  const again = await ingest(file);
  same([again.format, again.from, again.transferSyntax, Object.keys(again.changes)], ["deflate", "deflate", transferSyntax, [SYNTAXES]], "the complete file when it is read again");
  same(again.metadata, metadata, "its header");
  same(await hashes(again.frames), wanted.frames, "the hashes of its frames");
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
