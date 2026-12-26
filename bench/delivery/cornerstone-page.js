// The page of cornerstone.mjs: a stack viewport, set up as an application would.
import * as cs from "@cornerstonejs/core";
import loader from "@cornerstonejs/dicom-image-loader";
import * as tools from "@cornerstonejs/tools";

const q = Object.fromEntries(new URLSearchParams(location.search)), sleep = (ms) => new Promise((ok) => setTimeout(ok, ms)), element = document.getElementById("v");
const { metaDataManager } = loader.wadors, { Events, ImageQualityStatus: { FULL_RESOLUTION: FULL }, ViewportType } = cs.Enums, frame = (i) => `/dicomweb/instances/${i}/frames/1`;
await cs.init(); loader.init({ wasmBasePath: "/wasm/" }); await tools.init();
const engine = new cs.RenderingEngine("engine"); engine.enableElement({ viewportId: "v", type: ViewportType.STACK, element }); const viewport = engine.getViewport("v");
// Hands the metadata of slices to Cornerstone, and gives the ids of their images.
const register = (list, id = (i) => `wadors:${location.origin}${frame(i)}`) => list.map((m, i) => { metaDataManager.add(id(i), m); return id(i); });

// An application has been open for a while when a series is opened: code, workers and decoder are there, and a picture has been drawn.
{
  const [m] = await (await fetch("/one-slice")).json(), ids = register(Array(13).fill(m), (i) => `wadors:${location.origin}${frame(i + 20)}?warm`);
  await viewport.setStack(ids.slice(0, 1), 0); viewport.render(); await Promise.all(ids.slice(1).map((id) => cs.imageLoader.loadImage(id))); await sleep(300);
}
console.log("ready"); await sleep(300);
console.log("result", await (q.mode === "open" ? open(120, 40) : loaders(4)));

async function open(first, far) {
  const seen = {}, start = performance.now(), at = () => performance.now() - start; let wanted = first;
  element.addEventListener(Events.IMAGE_RENDERED, () => {
    const image = viewport.csImage; if (!image || viewport.getCurrentImageIdIndex() !== wanted || image.imageId !== viewport.getCurrentImageId()) return;
    const s = (seen[wanted] ??= {}); s.first ??= at(); if ((image.imageQualityStatus ?? FULL) === FULL) s.lossless ??= at();
  });
  if (q.limit) for (const type of ["interaction", "thumbnail", "prefetch"]) for (const pool of [cs.imageRetrievalPoolManager, cs.imageLoadPoolManager]) pool.setMaxSimultaneousRequests(type, +q.limit);
  if (q.streaming) cs.utilities.imageRetrieveMetadataProvider.add("stack", { stages: cs.ProgressiveRetrieveImages.singleRetrieveStages.stages, retrieveOptions: { single: { streaming: true } } });
  const ids = register(await (await fetch("/dicomweb/metadata", { headers: { Accept: "application/dicom+json" } })).json());
  await viewport.setStack(ids, first); tools.utilities.stackContextPrefetch.enable(element);
  await sleep(3000 - at()); wanted = far; const jump = at(); viewport.setImageIdIndex(far).catch(() => {});
  while (at() < 48000 && !seen[far]?.lossless) await sleep(20);
  const s = (t) => (t === undefined ? "–" : (t / 1000).toFixed(2)), { first: a, lossless: b } = seen[first] ?? {}, { first: c, lossless: d } = seen[far] ?? {};
  return `first slice shown after ${s(a)} s, lossless ${s(b)} s; the one jumped to ${s(c - jump)} s, lossless ${s(d - jump)} s`;
}

// Both loaders get the same responses from memory, first one after another, then with as many slices under way as keep the workers busy.
async function loaders(workers) {
  const list = await (await fetch("/dicomweb/metadata")).json(), n = list.length, all = Array.from({ length: n }, (_, i) => i), real = window.fetch, stored = new Map();
  await Promise.all(all.flatMap((i) => [frame(i), `/plain/${i}`]).map(async (u) => { const r = await real(u); stored.set(u, [r.headers.get("content-type"), await r.arrayBuffer()]); }));
  // Cornerstone's loader asks with XMLHttpRequest, this decoder's with fetch. Both get a copy of the stored response, without any network.
  const answer = (u) => { const [type, bytes] = stored.get(new URL(u, location.href).pathname); return [type, bytes.slice(0)]; };
  window.fetch = async (u) => { const [type, bytes] = answer(u); return new Response(bytes, { headers: { "content-type": type } }); };
  window.XMLHttpRequest = class {
    open(_, url) { this.url = url; }
    setRequestHeader() {}
    getResponseHeader(name) { return name.toLowerCase() === "content-type" ? this.type : null; }
    send() { queueMicrotask(() => { [this.type, this.response] = answer(this.url); this.status = 200; this.readyState = 4; this.onreadystatechange?.({}); this.onloadend?.({}); }); }
  };
  const ids = register(list), pool = Array.from({ length: workers }, () => new Worker("/worker.js", { type: "module" })), waiting = new Map(), sample = { theirs: [], own: [] }; let last = 0;
  for (const w of pool) w.onmessage = ({ data }) => { waiting.get(data.id)(data); waiting.delete(data.id); };
  const theirs = async (i) => { sample.theirs[i] = (await cs.imageLoader.loadImage(ids[i])).getPixelData()[131328]; };
  const own = async (i) => {
    const bytes = new Uint8Array(await (await fetch(`/plain/${i}`)).arrayBuffer()), id = ++last;
    const m = await new Promise((ok) => { waiting.set(id, ok); pool[id % workers].postMessage({ id, bytes, add: -1024 }, [bytes.buffer]); }); sample.own[i] = image(ids[i], m).getPixelData()[131328];
  };
  const time = async (lanes, load) => { let next = 0; const t = performance.now(); await Promise.all(Array.from({ length: lanes }, async () => { while (next < n) await load(next++); })); return (performance.now() - t) / n; };
  await time(4, theirs); await time(4, own); const best = {};
  for (let round = 0; round < 3; round++) for (const lanes of [1, 2 * workers]) for (const [name, load] of [["Cornerstone's loader", theirs], ["this decoder", own]]) { const t = await time(lanes, load); (best[lanes] ??= {})[name] = Math.min(best[lanes][name] ?? Infinity, t); }
  if (!all.every((i) => sample.own[i] === sample.theirs[i])) throw new Error("the two loaders give different pixels");
  return Object.entries(best).map(([lanes, t]) => `${lanes} at a time: ${Object.entries(t).map(([name, ms]) => `${name} ${ms.toFixed(2)} ms`).join(", ")}`).join("; ") + ` per slice, ${workers} workers`;
}
// An image as Cornerstone wants it, from HU values.
function image(imageId, { pixels, low, high }) {
  const { rows, columns, rowPixelSpacing, columnPixelSpacing } = cs.metaData.get("imagePlaneModule", imageId), voi = cs.metaData.get("voiLutModule", imageId);
  const voxelManager = cs.utilities.VoxelManager.createImageVoxelManager({ scalarData: pixels, width: columns, height: rows, numberOfComponents: 1 });
  return {
    imageId, rows, columns, height: rows, width: columns, rowPixelSpacing, columnPixelSpacing, voxelManager, getPixelData: () => pixels, dataType: "Int16Array", sizeInBytes: pixels.byteLength, color: false, rgba: false, numberOfComponents: 1,
    slope: 1, intercept: 0, invert: false, windowCenter: voi.windowCenter[0], windowWidth: voi.windowWidth[0], voiLUTFunction: "LINEAR", minPixelValue: low, maxPixelValue: high, imageQualityStatus: FULL,
    preScale: { enabled: true, scaled: true, scalingParameters: { rescaleSlope: 1, rescaleIntercept: -1024, modality: "CT" } }, imageFrame: { photometricInterpretation: "MONOCHROME2", rows, columns, samplesPerPixel: 1, pixelRepresentation: 1, bitsAllocated: 16, bitsStored: 16 },
  };
}
