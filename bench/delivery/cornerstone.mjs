// Cornerstone3D as it comes, with a DICOMweb series: the chest CT, 239 slices, 47 MB lossless. In Chrome.
//   node bench/delivery/cornerstone.mjs loaders
//       time per slice from the response to an image that can be drawn, with no link in between: Cornerstone's loader against this decoder in workers
//   node bench/delivery/cornerstone.mjs open RTT MBPS [LIMIT]
//       opens the series at #120 with Cornerstone's loader and prefetcher, and jumps to #40 after 3 s, over a simulated link. LIMIT is how many
//       downloads may run at once; Cornerstone's own limit is 200. STREAMING=1 switches its `streaming` option on.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { chrome } from "./chrome.mjs";
import { DECODER, HERE, WORK, pad, series } from "./common.mjs";
import { Link, answer, serve } from "./link.mjs";

const [mode, rtt = 0, mbps = 1000, limit = ""] = process.argv.slice(2);
if (mode !== "loaders" && !(mode === "open" && process.argv.length > 4)) { console.log("node bench/delivery/cornerstone.mjs loaders | open RTT MBPS [LIMIT]"); process.exit(1); }
const NPM = join(WORK, "npm/node_modules"), { build } = createRequire(join(NPM, "/"))("esbuild"), stubs = join(HERE, "cornerstone-stubs.js");
const bundle = async (entry) => Buffer.from((await build({ entryPoints: [entry], bundle: true, write: false, format: "esm", target: "es2022", logLevel: "error", nodePaths: [NPM], external: ["fs", "path"], alias: { events: stubs, url: stubs } })).outputFiles[0].contents);
const [page, own, theirs] = await Promise.all([join(HERE, "cornerstone-page.js"), join(HERE, "cornerstone-worker.js"), join(NPM, "@cornerstonejs/dicom-image-loader/dist/esm/decodeImageFrameWorker.js")].map(bundle));

const js = "text/javascript", wasm = "application/wasm", dicom = JSON.parse(readFileSync(join(WORK, "frames/ct1mm.dicom.json"))), metadata = gzipSync(JSON.stringify(dicom), { level: 6 });
const files = {
  "/": [Buffer.from("<!doctype html><meta charset=utf8><title>t</title><style>body{margin:0;background:#000}#v{width:768px;height:768px}</style><div id=v></div><script type=module src=/page.js></script>"), "text/html"],
  "/page.js": [page, js], "/worker.js": [own, js], "/decodeImageFrameWorker.js": [theirs, js], "/htj2k.wasm": [readFileSync(DECODER.wasm), wasm], "/wasm/openjphjs.wasm": [readFileSync(join(NPM, "@cornerstonejs/codec-openjph/dist/openjphjs.wasm")), wasm],
  "/one-slice": [Buffer.from(JSON.stringify([dicom[5]])), "application/dicom+json"], "/dicomweb/metadata": [metadata, "application/dicom+json", { "content-encoding": "gzip" }],
};
const EDGE = "frame", SYNTAX = "1.2.840.10008.1.2.4.202", slices = Array.from({ length: series("ct1mm").n }, (_, i) => readFileSync(join(WORK, `coded/lossless/${pad(i)}.j2c`)));
const parts = slices.map((b) => Buffer.concat([Buffer.from(`--${EDGE}\r\nContent-Type: application/octet-stream; transfer-syntax=${SYNTAX}\r\n\r\n`), b, Buffer.from(`\r\n--${EDGE}--\r\n`)]));
const link = new Link(+rtt, +mbps), server = await serve(link, (q, r) => {
  for (const x of [q, r]) x.on("error", () => {});
  const path = q.url.split("?")[0], frame = path.match(/^\/dicomweb\/instances\/(\d+)\/frames\/1$/), plain = path.match(/^\/plain\/(\d+)$/);
  const [bytes, type, more] = files[path] ?? (frame ? [parts[frame[1]], `multipart/related; type="application/octet-stream"; transfer-syntax=${SYNTAX}; boundary=${EDGE}`] : plain ? [slices[plain[1]], "application/octet-stream"] : []);
  if (!bytes) return void r.writeHead(404).end();
  r.writeHead(200, { "content-type": type, "content-length": bytes.length, "cache-control": "no-store", ...more }); answer(q, r, bytes);
});

let done; const finished = new Promise((ok) => (done = ok));
const it = await chrome({ args: ["--ignore-certificate-errors"], size: "800,820", failed: (text) => done(`failed: ${text}`),
  said(what, text) { if (what === "ready") link.on = mode === "open"; else if (what === "result") done(text); else if (process.env.DEBUG) console.log(what, text ?? ""); } });
setTimeout(() => done("no answer in time"), 55000).unref();
await it.open(`https://127.0.0.1:${server.port}/?${new URLSearchParams({ mode, limit, streaming: process.env.STREAMING ?? "" })}`);
console.log(mode === "open" ? `${mbps} Mbit/s, ${rtt} ms, ${limit || 200} downloads at once: ${await finished}` : await finished);
await it.close(); process.exit(0);
