// Checks build/dist/ingest, as scripts/build-ingest.sh makes it.
//   node scripts/check-ingest.mjs [native|wasm|chrome|safari]             every file in ingest/testdata, whatever can be handed over, and codecs that go wrong;
//                                                                         in Chrome and in Safari's engine only the files. Default: native
//   node scripts/check-ingest.mjs damage [native|wasm] [SECONDS] [SEED]   the same files cut short or altered at random: each soon gives a reason, or a result
//                                                                         whose complete file has the same header when it is read again
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { isDeepStrictEqual, promisify } from "node:util";
import { deflateRawSync } from "node:zlib";
import { check } from "../ingest/check.mjs";

const ROOT = new URL("../", import.meta.url), DATA = new URL("ingest/testdata/", ROOT), read = (name) => readFile(new URL(name, DATA)), args = process.argv.slice(2);
const { CodecError, createIngest } = await import(new URL("build/dist/ingest/node.mjs", ROOT)), { standardCodecs, webAssembly } = await import(new URL("build/dist/ingest/codecs.mjs", ROOT));
const { dicomFile, element, readDicom } = await import(new URL("build/dist/ingest/dicom.mjs", ROOT));

async function files(native) {
  const [htj2k, jxl] = await Promise.all(["htj2k", "jxl"].map(async (name) => (await import(new URL(`web/${name}.mjs`, ROOT))).createDecoder(await readFile(new URL(`build/dist/${name}.wasm`, ROOT)))));
  return report(await check(await createIngest({ native }), { htj2k, jxl }, read));
}

function report({ count, wrong }) {
  assert.deepEqual(wrong, []);
  return `${count} files`;
}

/** Every way to hand over a file, and what comes back while and after converting. */
async function hands(native) {
  const ingest = await createIngest({ native }), bytes = await read("frames.dcm"), { frames, metadata } = await ingest(bytes), path = new URL("frames.dcm", DATA).pathname;
  const buffer = new Uint8Array(bytes).buffer, shifted = new Uint8Array(bytes.length + 3).subarray(3); shifted.set(bytes);
  for (const source of [path, buffer, shifted, new DataView(buffer), new Blob([bytes]), new Response(bytes), Promise.resolve(new Response(bytes))]) assert.deepEqual((await ingest(source)).frames, frames);
  for (const source of [undefined, 5, {}]) await assert.rejects(ingest(source), TypeError);
  await assert.rejects(ingest(new Response("", { status: 404 })), /404/); await assert.rejects(ingest("/no/such/file"), /no.such.file/);
  for (const source of [new Uint8Array(0), new Uint8Array(1000), Buffer.from("not a DICOM file ".repeat(20))]) assert.equal((await ingest(source)).rejected.reason, "not-dicom");
  const saved = [], r = await ingest(bytes, { save: async (frame, i) => { await new Promise((next) => setTimeout(next, 3 - i)); saved.push([i, frame]); } });
  assert.deepEqual(saved, frames.map((f, i) => [i, f])); assert.deepEqual(r.frames, frames.map(({ bytes, ...rest }) => rest)); assert.deepEqual(r.metadata, metadata); assert.throws(() => r.toFile());
  await assert.rejects(ingest(bytes, { save: () => { throw new Error("disk full"); } }), /disk full/);
  // Floating-point numbers have no frames, which must not go unnoticed.
  const float = await read("float.dcm"); assert.equal((await ingest(float, { save: () => assert.fail("there are no frames") })).rejected.reason, "float"); assert.equal((await ingest(float)).frames, undefined);
  // 65 masks of 8192 x 16384 pixels are too many for a complete file, but not one by one.
  const masks = await read("segmentation-deflated.dcm"), start = masks.subarray(0, masks.lastIndexOf(Buffer.from("e07f10004f42", "hex")) + 12), field = (tag) => start.indexOf(Buffer.from(tag, "hex")) + 8;
  start.writeUInt16LE(8192, field("280010005553")); start.writeUInt16LE(16384, field("280011005553")); start.write("65", field("280008004953"));
  const one = deflateRawSync(new Uint8Array(2 ** 24)), item = Buffer.alloc(8 + one.length + (one.length % 2)); item.write("feff00e0", "hex"); item.writeUInt32LE(item.length - 8, 4); one.copy(item, 8);
  const large = Buffer.concat([start, Buffer.from("feff00e000000000", "hex"), ...Array(65).fill(item), Buffer.from("feffdde000000000", "hex")]);
  assert.equal((await ingest(large)).rejected.reason, "too-large"); await assert.rejects(ingest(large, { save: () => { throw new Error("got one"); } }), /got one/);
  // Slides are packed without steps and everything else with them, also if it arrives as JPEG XL that is not.
  const slide = await ingest(await read("slide.dcm")), { set } = await readDicom(new Blob([await read("slide.dcm")])), hasSteps = ({ frames }) => frames.map(({ breakpoints: b }) => b[2] < b[0]);
  const as = (classUid, { transferSyntax, frames }) => ingest(dicomFile(new Map([...set, [0x00080016, element("UI", classUid)]]), transferSyntax, frames.map((f) => f.bytes)));
  const photo = await as("1.2.840.10008.5.1.4.1.1.7", slide), back = await as("1.2.840.10008.5.1.4.1.1.77.1.6", photo);
  assert.deepEqual([hasSteps(slide), hasSteps(photo)], [[false, false], [true, true]]); assert.deepEqual(back.frames, slide.frames);
  // What is in sequences goes into the new file byte for byte. The items of this one have no length.
  const whole = await read("header.dcm"), at = whole.indexOf(Buffer.from("0800401153510000ffffffff", "hex")) + 12, end = whole.indexOf(Buffer.from("feffdde000000000", "hex"), at);
  assert.ok(end > at && whole.readUInt32LE(at + 4) === 0xffffffff && Buffer.from(await (await ingest(whole)).toFile().arrayBuffer()).includes(whole.subarray(at, end)));
  // Several at the same time do not get into each other's way.
  const names = readdirSync(DATA).filter((n) => n.endsWith(".dcm")), all = await Promise.all(names.map((n) => read(n))), alone = [];
  for (const b of all) alone.push(await ingest(b));
  const plain = (r) => r.rejected ?? [r.metadata, r.changes, r.frames], many = await Promise.all(all.map((b) => ingest(b)));
  // Without assert.deepEqual, which takes minutes to show a difference between so many bytes.
  assert.deepEqual(names.filter((_, i) => !isDeepStrictEqual(plain(many[i]), plain(alone[i]))), []);
  return `${names.length} files at once`;
}

/** Codecs that go wrong on purpose. Nothing that they spoil may pass for a result. */
async function codecs(native) {
  const load = (name) => readFile(new URL(`build/dist/ingest/${name}.wasm`, ROOT)), right = standardCodecs(webAssembly(load).call);
  const spoiled = (b, at = b.length >> 1) => { b = b.slice(); b[at] ^= 1; return b; }, brighter = ({ pixels, ...rest }) => ({ ...rest, pixels: pixels.map((v) => v + 2) });
  const changing = (change) => new TransformStream({ transform: (b, out) => out.enqueue(change(b)) });
  const through = ({ readable, writable }, change) => ({ writable, readable: readable.pipeThrough(changing(change)) });
  const before = (change, { readable, writable }) => { const first = changing(change); first.readable.pipeTo(writable).catch(() => {}); return { writable: first.writable, readable }; };
  const withoutLengths = (b) => { const at = b.findIndex((v, i) => v === 0xff && b[i + 1] === 0x55); return Buffer.concat([b.subarray(0, at), b.subarray(at + 4 + b[at + 3] - 2)]); };
  const file = await read("htj2k-dose.dcm"), otherBlocks = file.subarray(file.indexOf("ff4fff51", 0, "hex"), file.lastIndexOf("ffd9", file.length, "hex") + 2);
  const failed = ["check-failed"], cases = [
    ["implicit", { pixelsToHtj2k: (p, o) => right.pixelsToHtj2k({ ...p, pixels: p.pixels.map((v, i) => v ^ (i === 99)) }, o) }, failed],
    ["implicit", { pixelsToHtj2k: async (p, o) => spoiled(await right.pixelsToHtj2k(p, o)) }, failed],
    ["planar", { pixelsToHtj2k: (p, o) => right.pixelsToHtj2k({ ...p, width: p.height, height: p.width }, o) }, failed],
    ["implicit", { pixelsToHtj2k: async () => new Uint8Array(0) }, failed],
    ["implicit", { pixelsToHtj2k: async (p, o) => withoutLengths(await right.pixelsToHtj2k(p, o)) }, failed],
    ["implicit", { pixelsToHtj2k: (p, o) => right.pixelsToHtj2k(p, { ...o, levels: o.levels - 1 }) }, failed],
    ["implicit", { pixelsToHtj2k: (p, o) => right.pixelsToHtj2k({ ...p, bits: p.bits + 1 }, o) }, failed],
    ["planar", { pixelsToHtj2k: (p, o) => right.pixelsToHtj2k(p, { ...o, transform: false }) }, failed],
    ["dose", { pixelsToHtj2k: () => otherBlocks }, failed],
    ["implicit", { pixelsToHtj2k: () => { throw new CodecError("no"); } }, failed],
    ["jpeg", { jpegToJxl: (b) => right.jpegToJxl(b, { steps: false }) }, failed],
    ["slide", { jpegToJxl: (b) => right.jpegToJxl(b, { steps: true }) }, failed],
    ["jpeg", { jpegToJxl: async (b, o) => spoiled(await right.jpegToJxl(b, o)) }, failed],
    ["jpeg", { jxlToJpeg: async (b) => spoiled(await right.jxlToJpeg(b)) }, failed],
    ["jpeg", { jpegToJxl: async () => { throw new CodecError("out of memory"); } }, ["too-large"]],
    ["jpeg-2000-lossy", { jpeg2000ToHtj2k: async (b) => spoiled(await right.jpeg2000ToHtj2k(b)) }, failed],
    ["jpeg-2000-lossy", { jpeg2000ToPixels: async (b) => brighter(await right.jpeg2000ToPixels(b)) }, failed],
    ["jpeg-2000-lossy", { jpeg2000ToHtj2k: async () => new Uint8Array(0) }, failed],
    ["htj2k-lossy", { jpeg2000ToHtj2k: (b) => b }, failed],
    ["htj2k", { jpeg2000ToPixels: async (b) => brighter(await right.jpeg2000ToPixels(b)) }, failed],
    ["jpeg-2000", { jpeg2000ToPixels: () => { throw new CodecError("no"); } }, ["damaged"]],
    ["jpeg-xl", { jxlToJpeg: () => { throw new CodecError("no"); } }, ["damaged"]],
    ["jpeg-ls", { jpegLsToPixels: async (b) => ({ ...(await right.jpegLsToPixels(b)), width: 74 }) }, ["header"]],
    ["jpeg-xl-lossless", { jxlHead: async (b) => ({ ...(await right.jxlHead(b)), bits: 7 }) }, ["header"]],
    ["jpeg-xl-lossless", { jxlToPixels: () => { throw new CodecError("no"); } }, ["damaged"]],
    ["jpeg-xl-lossless", { jxlHead: async (b) => ({ ...(await right.jxlHead(b)), bits: 24 }) }, ["too-many-bits"]],
    ...["segmentation-frames", "float"].flatMap((name) => [
      [name, { deflate: () => through(right.deflate(), (b) => spoiled(b)) }, failed],
      [name, { deflate: () => through(right.deflate(), (b) => b.subarray(0, -1)) }, failed],
      [name, { deflate: () => before((b) => spoiled(b), right.deflate()) }, failed],
      [name, { deflate: () => before((b) => b.subarray(1), right.deflate()) }, failed],
      [name, { deflate: () => new TransformStream() }, failed],
      [name, { deflate: () => new TransformStream({ transform() { throw new CodecError("no"); } }) }, failed],
    ]),
  ];
  for (const [name, wrong, reasons] of cases) {
    const ingest = await createIngest({ native, codecs: wrong }), { rejected } = await ingest(await read(`${name}.dcm`));
    assert.ok(reasons.includes(rejected?.reason), `${Object.keys(wrong)} on ${name}: ${wrong[Object.keys(wrong)[0]]} gave ${JSON.stringify(rejected ?? "a result")}`);
  }
  // What is no decision about the image is an error, and the next image works.
  let bad = true; const ingest = await createIngest({ native, codecs: { pixelsToHtj2k: (...a) => { if (bad) throw new TypeError("a mistake"); return right.pixelsToHtj2k(...a); } } }), bytes = await read("frames.dcm");
  await assert.rejects(ingest(bytes), TypeError); bad = false; assert.equal((await ingest(bytes)).frames.length, 3);
  return `${cases.length} wrong codecs`;
}

async function damage(native, seconds = 20, seed = 1) {
  const ingest = await createIngest({ native }), names = readdirSync(DATA).filter((n) => n.endsWith(".dcm")), all = names.map((n) => readFileSync(new URL(n, DATA))), counts = {};
  let x = (seed * 2654435761) >>> 0 || 1, count = 0, slowest = 0;
  const random = (n) => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x % n; };
  for (const start = performance.now(); performance.now() - start < seconds * 1000; count++) {
    const i = count % all.length, from = all[i], pixels = Math.max(0, from.lastIndexOf(Buffer.from([0xe0, 0x7f, 0x10, 0]))), how = random(5), place = pixels + random(from.length - pixels);
    let b = Buffer.from(from);
    if (how === 0) b = b.subarray(0, random(b.length));
    else if (how === 1) for (let k = random(4); k >= 0; k--) b[Math.min(b.length - 1, pixels + random(700))] = random(256);
    else if (how === 2) for (let k = random(8); k >= 0; k--) b[pixels + random(b.length - pixels)] = random(256);
    else if (how === 3) for (let k = random(3); k >= 0; k--) b[132 + random(Math.max(1, pixels - 132))] = [0, 255, 1, random(256)][random(4)];
    else b = Buffer.concat([b.subarray(0, place), Buffer.alloc(random(2) * random(40), random(256)), b.subarray(place + random(400))]);
    const t = performance.now();
    try {
      const r = await ingest(b), what = r.rejected?.reason ?? "converted";
      counts[what] = (counts[what] ?? 0) + 1;
      if (!r.rejected) {
        const again = await ingest(r.toFile());
        assert.ok(isDeepStrictEqual(again.metadata, r.metadata), "the complete file has another header");
        assert.ok(isDeepStrictEqual(again.frames, r.frames), "the complete file has other frames");
      }
    } catch (e) {
      throw new Error(`file ${count} of seed ${seed}, ${names[i]}: ${e.stack}`);
    }
    slowest = Math.max(slowest, performance.now() - t);
  }
  assert.ok(slowest < 5000, `one took ${slowest} ms`);
  return `${count} damaged files, the slowest took ${slowest.toFixed(0)} ms: ${Object.entries(counts).sort((a, b) => b[1] - a[1]).map((c) => c.join(" ")).join(", ")}`;
}

async function inBrowser(open) {
  const page = `<!doctype html><script type=module>
    import { check } from "/ingest/check.mjs"; import { createIngest } from "/build/dist/ingest/index.mjs"; import * as htj2k from "/web/htj2k.mjs"; import * as jxl from "/web/jxl.mjs";
    const decoders = { htj2k: await htj2k.createDecoder(fetch("/build/dist/htj2k.wasm")), jxl: await jxl.createDecoder(fetch("/build/dist/jxl.wasm")) };
    const read = async (name) => new Uint8Array(await (await fetch("/ingest/testdata/" + name)).arrayBuffer());
    const result = JSON.stringify(await check(await createIngest(), decoders, read)); console.log("done", result); globalThis.webkit?.messageHandlers.done.postMessage(result);</script>`;
  const server = createServer(async (request, response) => {
    const type = request.url === "/" ? "text/html" : { mjs: "text/javascript", wasm: "application/wasm" }[request.url.split(".").pop()] ?? "application/octet-stream";
    try {
      const body = request.url === "/" ? page : await readFile(new URL(`.${request.url}`, ROOT));
      response.writeHead(200, { "content-type": type }).end(body);
    } catch {
      response.writeHead(404).end();
    }
  });
  await new Promise((ready) => server.listen(0, "127.0.0.1", ready));
  try {
    return report(JSON.parse(await open(`http://127.0.0.1:${server.address().port}/`)));
  } finally {
    server.close();
  }
}

async function inChrome(url) {
  const { chrome } = await import(new URL("bench/delivery/chrome.mjs", ROOT));
  let browser;
  try {
    return await new Promise(async (done, failed) => {
      setTimeout(() => failed(new Error("not finished after a minute")), 60000).unref();
      browser = await chrome({ said: (what, result) => (what === "done" ? done(result) : console.log(what, result)), failed: (e) => failed(new Error(e)) });
      await browser.open(url);
    });
  } finally {
    await browser?.close();
  }
}

const inSafari = async (url) => (await promisify(execFile)("swift", [new URL("scripts/webkit.swift", ROOT).pathname, url], { maxBuffer: 1e7 })).stdout;

const [what = "native"] = args, native = what !== "wasm";
if (what === "damage") console.log(await damage(args[1] !== "wasm", Number(args[2] ?? 20), Number(args[3] ?? 1)));
else if (what === "chrome") console.log(`${await inBrowser(inChrome)} in Chrome`);
else if (what === "safari") console.log(`${await inBrowser(inSafari)} in Safari's engine`);
else console.log([await files(native), await hands(native), await codecs(native)].join(", "));
