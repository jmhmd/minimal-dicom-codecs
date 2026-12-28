import { createDecoder, FrameError } from "./htj2k.mjs";

const $ = (id) => document.getElementById(id);

const fmtBytes = (n) => {
  if (n === undefined || n === null) return "-";
  if (n >= 1048576) return `${(n / 1048576).toFixed(2)} MB`;
  if (n >= 1024) return `${(n / 1024).toFixed(n >= 102400 ? 0 : 1)} KB`;
  return `${n} B`;
};
const fmtKB = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.round(n / 1000)} KB`);
const fmtMs = (v) => (v === undefined ? "-" : v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v.toFixed(2));
const fmtLiveMs = (v) => (v < 0.05 ? "<0.1 ms" : `${v.toFixed(2)} ms`);
const fmtMB = (b) => (b === undefined ? "-" : (b / 1048576).toFixed(1));
const geomMean = (arr) => (arr.length ? Math.exp(arr.reduce((s, v) => s + Math.log(v), 0) / arr.length) : undefined);

// Extract raw HTJ2K codestream from .j2c/.j2k/.jhc, .jph/.jp2 boxes, or single-frame encapsulated .dcm
function extractCodestream(raw) {
  if (raw.length >= 4 && raw[0] === 0xff && raw[1] === 0x4f && raw[2] === 0xff && raw[3] === 0x51) {
    return { bytes: raw, container: "Raw codestream" };
  }
  const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  if (raw.length > 132 && raw[128] === 0x44 && raw[129] === 0x49 && raw[130] === 0x43 && raw[131] === 0x4d) {
    let pix = -1;
    for (let i = raw.length - 8; i >= 132; i--) {
      if (raw[i] === 0xe0 && raw[i + 1] === 0x7f && raw[i + 2] === 0x10 && raw[i + 3] === 0x00) { pix = i; break; }
    }
    if (pix >= 0) {
      let item = -1;
      for (let i = pix + 4; i + 8 <= raw.length; i++) {
        if (raw[i] === 0xfe && raw[i + 1] === 0xff && raw[i + 2] === 0x00 && raw[i + 3] === 0xe0) { item = i; break; }
      }
      if (item >= 0) {
        const parts = [];
        let p = item;
        while (p + 8 <= raw.length && dv.getUint32(p, true) === 0xe000fffe) {
          const len = dv.getUint32(p + 4, true);
          if (p + 8 + len > raw.length) break;
          parts.push(raw.subarray(p + 8, p + 8 + len));
          p += 8 + len;
        }
        const frags = parts.slice(1);
        if (frags.length > 0) {
          const merged = new Uint8Array(frags.reduce((s, f) => s + f.length, 0));
          let off = 0;
          for (const f of frags) { merged.set(f, off); off += f.length; }
          if (merged.length >= 4 && merged[0] === 0xff && merged[1] === 0x4f) {
            return { bytes: merged, container: "DICOM" };
          }
        }
      }
    }
  }
  for (let p = 0; p + 8 <= raw.length;) {
    let n = dv.getUint32(p, false);
    let head = 8;
    if (n === 1) {
      if (p + 16 > raw.length) break;
      n = Number(dv.getBigUint64(p + 8, false));
      head = 16;
    } else if (n === 0) {
      n = raw.length - p;
    }
    if (n < head || p + n > raw.length) break;
    if (raw[p + 4] === 0x6a && raw[p + 5] === 0x70 && raw[p + 6] === 0x32 && raw[p + 7] === 0x63) {
      return { bytes: raw.subarray(p + head, p + n), container: "JPH / JP2" };
    }
    p += n;
  }
  for (let i = 0; i + 4 <= raw.length; i++) {
    if (raw[i] === 0xff && raw[i + 1] === 0x4f && raw[i + 2] === 0xff && raw[i + 3] === 0x51) {
      return { bytes: raw.subarray(i), container: "Embedded" };
    }
  }
  return { bytes: raw, container: "Raw" };
}

function analyzeGrayscale(pixels) {
  let min = Infinity, max = -Infinity;
  const len = pixels.length;
  for (let i = 0; i < len; i++) {
    const v = pixels[i];
    if (v < min) min = v;
    if (v > max) max = v;
  }
  let minCount = 0;
  for (let i = 0; i < len; i++) if (pixels[i] === min) minCount++;
  const skipMin = minCount > len * 0.08 && minCount < len * 0.95;

  let loVal = Infinity, activeCount = 0;
  if (skipMin) {
    for (let i = 0; i < len; i++) {
      const v = pixels[i];
      if (v > min) { if (v < loVal) loVal = v; activeCount++; }
    }
  } else {
    loVal = min;
    activeCount = len;
  }

  const span = Math.max(1, max - loVal);
  const bins = new Uint32Array(1024);
  const scale = 1023 / span;
  for (let i = 0; i < len; i++) {
    const v = pixels[i];
    if (skipMin && v === min) continue;
    bins[((v - loVal) * scale) | 0]++;
  }
  const loTarget = Math.floor(activeCount * 0.01);
  const hiTarget = Math.floor(activeCount * 0.99);
  let acc = 0, pLo = loVal, pHi = max, gotLo = false;
  for (let b = 0; b < 1024; b++) {
    acc += bins[b];
    if (!gotLo && acc >= loTarget) { pLo = loVal + (b / 1023) * span; gotLo = true; }
    if (acc >= hiTarget) { pHi = loVal + (b / 1023) * span; break; }
  }
  if (pHi <= pLo) { pLo = loVal; pHi = max; }
  return { min, max, autoWindow: Math.max(1, Math.round(pHi - pLo)), autoLevel: Math.round((pHi + pLo) / 2) };
}

function renderPixelsToCanvas(canvas, frame, wl) {
  const { width, height, components, bits, pixels } = frame;
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  const img = ctx.createImageData(width, height);
  const dst = img.data;
  const count = width * height;

  if (components === 1) {
    const low = wl.level - wl.window / 2;
    const invW = 255 / Math.max(1, wl.window);
    const invert = wl.invert;
    for (let i = 0, o = 0; i < count; i++, o += 4) {
      let v = (pixels[i] - low) * invW;
      if (v < 0) v = 0;
      else if (v > 255) v = 255;
      const g = invert ? 255 - (v | 0) : (v | 0);
      dst[o] = g; dst[o + 1] = g; dst[o + 2] = g; dst[o + 3] = 255;
    }
  } else if (components === 2) {
    const shift = Math.max(0, bits - 8);
    for (let i = 0, s = 0, o = 0; i < count; i++, s += 2, o += 4) {
      const g = (pixels[s] >> shift) & 255;
      dst[o] = g; dst[o + 1] = g; dst[o + 2] = g;
      dst[o + 3] = (pixels[s + 1] >> shift) & 255;
    }
  } else if (components === 3) {
    if (bits <= 8) {
      for (let i = 0, s = 0, o = 0; i < count; i++, s += 3, o += 4) {
        dst[o] = pixels[s]; dst[o + 1] = pixels[s + 1]; dst[o + 2] = pixels[s + 2]; dst[o + 3] = 255;
      }
    } else {
      const scale = 255 / ((1 << bits) - 1);
      for (let i = 0, s = 0, o = 0; i < count; i++, s += 3, o += 4) {
        dst[o] = Math.min(255, Math.max(0, Math.round(pixels[s] * scale)));
        dst[o + 1] = Math.min(255, Math.max(0, Math.round(pixels[s + 1] * scale)));
        dst[o + 2] = Math.min(255, Math.max(0, Math.round(pixels[s + 2] * scale)));
        dst[o + 3] = 255;
      }
    }
  } else {
    const scale = bits <= 8 ? 1 : 255 / ((1 << bits) - 1);
    for (let i = 0, s = 0, o = 0; i < count; i++, s += 4, o += 4) {
      dst[o] = Math.min(255, Math.max(0, Math.round(pixels[s] * scale)));
      dst[o + 1] = Math.min(255, Math.max(0, Math.round(pixels[s + 1] * scale)));
      dst[o + 2] = Math.min(255, Math.max(0, Math.round(pixels[s + 2] * scale)));
      dst[o + 3] = Math.min(255, Math.max(0, Math.round(pixels[s + 3] * scale)));
    }
  }
  ctx.putImageData(img, 0, 0);
}

const state = {
  decoder: null,
  samples: [],
  fileName: "",
  bytes: null,
  fullInfo: null,
  levels: [],
  activeReduce: 0,
  fitMode: true,
  wl: { min: 0, max: 255, autoWindow: 255, autoLevel: 128, window: 255, level: 128, invert: false },
  thumbCanvases: new Map(),
  progressiveTimer: null,
};

function showError(msg) {
  const el = $("error-banner");
  el.hidden = !msg;
  el.textContent = msg || "";
}

// Subsampled colour is always YCbCr.
const decodeAt = (bytes, reduce, { subsampled } = state.fullInfo) => state.decoder.decode(bytes, { reduce, rgb: subsampled });

function stopProgressive() {
  if (state.progressiveTimer) {
    clearTimeout(state.progressiveTimer);
    state.progressiveTimer = null;
  }
  $("prog-wrap").hidden = true;
  $("btn-progressive").textContent = "Play progressive";
}

function syncStageCursor() {
  const isGray = !!(state.fullInfo && state.fullInfo.components === 1);
  const stage = $("canvas-stage");
  stage.classList.toggle("wl-draggable", isGray);
  stage.classList.toggle("pan-draggable", !isGray && !state.fitMode);
}

function syncWLControls() {
  const isGray = !!(state.fullInfo && state.fullInfo.components === 1);
  $("wl-bar").classList.toggle("disabled", !isGray);
  $("btn-wl-auto").disabled = !isGray;
  $("btn-wl-full").disabled = !isGray;
  $("btn-invert").disabled = !isGray;
  $("btn-invert").classList.toggle("active", state.wl.invert);
  syncStageCursor();

  if (!isGray) {
    $("wl-window-val").textContent = "RGB";
    $("wl-level-val").textContent = "RGB";
    return;
  }
  const span = Math.max(1, state.wl.max - state.wl.min);
  const wSlider = $("wl-window");
  const lSlider = $("wl-level");
  wSlider.min = "1";
  wSlider.max = String(Math.max(255, Math.ceil(span * 1.25)));
  wSlider.value = String(Math.round(state.wl.window));
  lSlider.min = String(Math.floor(state.wl.min));
  lSlider.max = String(Math.ceil(state.wl.max));
  lSlider.value = String(Math.round(state.wl.level));
  $("wl-window-val").textContent = String(Math.round(state.wl.window));
  $("wl-level-val").textContent = String(Math.round(state.wl.level));
}

function rerenderAllCanvases() {
  const lvl = state.levels.find((l) => l.reduce === state.activeReduce);
  if (lvl) {
    renderPixelsToCanvas($("main-canvas"), lvl.frame, state.wl);
    $("main-canvas").classList.toggle("fit", state.fitMode);
    $("main-canvas").classList.toggle("pixelated", lvl.width <= 128);
  }
  for (const item of state.levels) {
    const c = state.thumbCanvases.get(item.reduce);
    if (c) renderPixelsToCanvas(c, item.frame, state.wl);
  }
}

function selectResolution(reduce, { freshDecode = true } = {}) {
  const item = state.levels.find((l) => l.reduce === reduce);
  if (!item) return;
  state.activeReduce = reduce;

  let ms = item.decodeMs;
  if (freshDecode && state.decoder && state.bytes) {
    const slice = state.bytes.subarray(0, item.prefixBytes);
    const t0 = performance.now();
    item.frame = decodeAt(slice, reduce);
    ms = performance.now() - t0;
    item.decodeMs = ms;
  }

  const label = reduce === 0 ? "Full" : `1/${1 << reduce}`;
  $("hud-name").textContent = state.fileName;
  $("hud-res").textContent = `${label} ${item.width}x${item.height}`;
  $("hud-prefix").textContent = `${fmtBytes(item.prefixBytes)} (${item.pct.toFixed(item.pct < 10 ? 1 : 0)}%)`;
  $("hud-time").textContent = fmtLiveMs(ms);

  renderPixelsToCanvas($("main-canvas"), item.frame, state.wl);
  $("main-canvas").classList.toggle("fit", state.fitMode);
  $("main-canvas").classList.toggle("pixelated", item.width <= 128);

  for (const row of $("res-ladder").querySelectorAll(".res-row")) {
    const r = Number(row.dataset.reduce);
    row.classList.toggle("active", r === reduce);
    if (r === reduce) row.querySelector(".res-time").textContent = fmtLiveMs(ms);
  }
  for (const card of $("subres-strip").querySelectorAll(".thumb-card")) {
    const r = Number(card.dataset.reduce);
    card.classList.toggle("active", r === reduce);
    if (r === reduce) card.querySelector(".thumb-ms").textContent = fmtLiveMs(ms);
  }
  $("live-bench-box").hidden = true;
}

function loadCodestream(rawBytes, fileName) {
  stopProgressive();
  showError(null);
  $("live-bench-box").hidden = true;

  const { bytes, container } = extractCodestream(rawBytes), levels = [];
  let fullInfo;
  try {
    fullInfo = state.decoder.info(bytes);
    const bp = state.decoder.breakpoints(bytes);
    for (let r = 0; r <= fullInfo.levels; r++) {
      const prefixBytes = bp[r] && bp[r] <= bytes.length ? bp[r] : bytes.length;
      const prefix = bytes.subarray(0, prefixBytes);
      const t0 = performance.now();
      let frame;
      try {
        frame = decodeAt(prefix, r, fullInfo);
      } catch {
        const t1 = performance.now();
        frame = decodeAt(bytes, r, fullInfo);
        levels.push({ reduce: r, width: frame.width, height: frame.height, prefixBytes: bytes.length, pct: 100, decodeMs: performance.now() - t1, frame });
        continue;
      }
      levels.push({ reduce: r, width: frame.width, height: frame.height, prefixBytes, pct: (100 * prefixBytes) / bytes.length, decodeMs: performance.now() - t0, frame });
    }
  } catch (e) {
    if (e instanceof FrameError) {
      const extra = e.reason === "unsupported"
        ? " Accepts HTJ2K with one tile and one layer, up to 16 bits, or lossless grayscale up to 32 bits if the values are not too large."
        : "";
      showError(`Cannot decode "${fileName}": ${e.reason}.${extra}`);
    } else {
      showError(`Failed to read "${fileName}": ${e.message}`);
    }
    return;
  }

  state.fileName = fileName;
  state.bytes = bytes;
  state.fullInfo = fullInfo;
  state.levels = levels;

  if (fullInfo.components === 1) {
    const stats = analyzeGrayscale(levels[0].frame.pixels);
    state.wl = { ...stats, window: stats.autoWindow, level: stats.autoLevel, invert: false };
  } else {
    state.wl = { min: 0, max: 255, autoWindow: 255, autoLevel: 128, window: 255, level: 128, invert: false };
  }
  syncWLControls();

  const ladder = $("res-ladder");
  ladder.innerHTML = "";
  for (const item of levels) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "res-row";
    btn.dataset.reduce = String(item.reduce);
    const label = item.reduce === 0 ? "Full" : `1/${1 << item.reduce}`;
    btn.innerHTML = `
      <div class="res-top">
        <span class="res-title">${label}</span>
        <span class="res-dims">${item.width}x${item.height}</span>
        <span class="res-time">${fmtLiveMs(item.decodeMs)}</span>
      </div>
      <div class="res-bar-row">
        <div class="res-bar-track"><div class="res-bar-fill" style="width:${Math.max(2, item.pct).toFixed(1)}%"></div></div>
        <span class="res-bytes">${fmtBytes(item.prefixBytes)} (${item.pct.toFixed(item.pct < 10 ? 1 : 0)}%)</span>
      </div>
    `;
    btn.addEventListener("click", () => { stopProgressive(); selectResolution(item.reduce, { freshDecode: true }); });
    ladder.appendChild(btn);
  }

  const strip = $("subres-strip");
  strip.innerHTML = "";
  state.thumbCanvases.clear();
  for (const item of [...levels].reverse()) {
    const card = document.createElement("button");
    card.type = "button";
    card.className = `thumb-card${item.width > 128 ? " smooth" : ""}`;
    card.dataset.reduce = String(item.reduce);
    const wrap = document.createElement("div");
    wrap.className = "thumb-canvas-wrap";
    const c = document.createElement("canvas");
    renderPixelsToCanvas(c, item.frame, state.wl);
    state.thumbCanvases.set(item.reduce, c);
    wrap.appendChild(c);

    const lvlName = item.reduce === 0 ? "Full" : `1/${1 << item.reduce}`;
    const meta = document.createElement("div");
    meta.innerHTML = `
      <div class="thumb-row"><span class="thumb-level">${lvlName}</span><span class="thumb-dims">${item.width}x${item.height}</span></div>
      <div class="thumb-row"><span class="thumb-bytes">${fmtBytes(item.prefixBytes)} (${item.pct.toFixed(item.pct < 10 ? 1 : 0)}%)</span><span class="thumb-ms">${fmtLiveMs(item.decodeMs)}</span></div>
    `;
    card.appendChild(wrap);
    card.appendChild(meta);
    card.addEventListener("click", () => { stopProgressive(); selectResolution(item.reduce, { freshDecode: true }); });
    strip.appendChild(card);
  }
  const smallest = levels[levels.length - 1];
  $("strip-summary").textContent = `${levels.length} levels, smallest from ${fmtBytes(smallest.prefixBytes)} (${smallest.pct.toFixed(1)}%)`;

  const rawBytesCount = fullInfo.width * fullInfo.height * fullInfo.components * (fullInfo.bits > 16 ? 4 : fullInfo.bits > 8 ? 2 : 1);
  const ratio = rawBytesCount / bytes.length;
  const bpp = (bytes.length * 8) / (fullInfo.width * fullInfo.height * fullInfo.components);
  const metaRows = [
    ["Size", `${fullInfo.width} x ${fullInfo.height}`],
    ["Samples", `${fullInfo.bits}-bit ${fullInfo.signed ? "signed" : "unsigned"}, ${fullInfo.components} ch${fullInfo.subsampled ? ", subsampled" : ""}`],
    ["Coded", `${fmtBytes(bytes.length)} (${bpp.toFixed(2)} b/sample)`],
    ["Ratio", `${ratio.toFixed(1)}x vs ${fmtBytes(rawBytesCount)}`],
    ["Levels", `${fullInfo.levels} (${fullInfo.levels + 1} sizes)`],
    ["Input", container],
  ];
  $("meta-grid").innerHTML = metaRows
    .map(([k, v]) => `<div class="meta-item"><dt>${k}</dt><dd>${v}</dd></div>`)
    .join("");

  selectResolution(0, { freshDecode: false });
}

async function selectSample(sample) {
  for (const btn of $("sample-list").querySelectorAll(".sample-btn")) {
    btn.classList.toggle("active", btn.dataset.id === sample.id);
  }
  try {
    const res = await fetch(sample.file);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    loadCodestream(new Uint8Array(await res.arrayBuffer()), sample.file.split("/").pop());
  } catch (e) {
    showError(`Failed to load ${sample.file}: ${e.message}`);
  }
}

function runProgressiveSimulation() {
  if (!state.levels.length) return;
  if (state.progressiveTimer) { stopProgressive(); return; }
  const steps = [...state.levels].reverse();
  let idx = 0;
  $("prog-wrap").hidden = false;
  $("btn-progressive").textContent = "Stop";

  const advance = () => {
    if (idx >= steps.length) {
      state.progressiveTimer = setTimeout(() => stopProgressive(), 800);
      return;
    }
    const step = steps[idx++];
    const lbl = step.reduce === 0 ? "Full size" : `1/${1 << step.reduce} (${step.width}x${step.height})`;
    $("prog-label").textContent = lbl;
    $("prog-bytes").textContent = `${fmtBytes(step.prefixBytes)} / ${fmtBytes(state.bytes.length)}`;
    $("prog-fill").style.width = `${Math.max(3, step.pct).toFixed(1)}%`;
    selectResolution(step.reduce, { freshDecode: true });
    state.progressiveTimer = setTimeout(advance, idx === steps.length ? 400 : 580);
  };
  advance();
}

function runLiveBenchmark() {
  const item = state.levels.find((l) => l.reduce === state.activeReduce);
  if (!item || !state.decoder) return;
  const box = $("live-bench-box");
  box.hidden = false;
  box.textContent = "Timing 30 runs...";

  requestAnimationFrame(() => {
    setTimeout(() => {
      const slice = state.bytes.subarray(0, item.prefixBytes);
      const reduce = item.reduce;
      for (let i = 0; i < 6; i++) decodeAt(slice, reduce);
      const runs = 30;
      const times = [];
      for (let i = 0; i < runs; i++) {
        const t0 = performance.now();
        decodeAt(slice, reduce);
        times.push(performance.now() - t0);
      }
      times.sort((a, b) => a - b);
      const med = times[Math.floor(runs / 2)];
      const best = times[0];
      const samples = item.width * item.height * state.fullInfo.components;
      const msps = med > 0 ? Math.round(samples / (med * 1000)) : 0;
      const lbl = reduce === 0 ? "Full" : `1/${1 << reduce}`;
      box.innerHTML = `<span class="mono"><strong>${med.toFixed(2)} ms</strong></span> median (${lbl}, best ${best.toFixed(2)} ms${msps ? `, ${msps} Msamples/s` : ""})`;
    }, 20);
  });
}

// Benchmarks
const DECODER_META = {
  blood: { name: "This decoder", short: "This decoder", lang: "Blood", ours: true },
  openjph: { name: "OpenJPH 0.33.0 (SIMD)", short: "OpenJPH", lang: "C++" },
  "openjph-own": { name: "OpenJPH 0.33.0 (repo)", short: "OpenJPH repo", lang: "C++" },
  cornerstone: { name: "OpenJPH (Cornerstone npm)", short: "Cornerstone", lang: "C++" },
  openhtj2k: { name: "OpenHTJ2K", short: "OpenHTJ2K", lang: "C++" },
  primejpeg: { name: "PrimeJPEG 0.1.5 (npm)", short: "PrimeJPEG npm", lang: "Rust" },
  prime: { name: "PrimeJPEG 0.1.5 (decoder)", short: "PrimeJPEG", lang: "Rust" },
  j2k: { name: "j2k 0.15.1", short: "j2k", lang: "Rust" },
  ndic: { name: "nd-image-codecs 0.4.0", short: "nd-image-codecs", lang: "Rust" },
};

let benchData = null;
let activeBenchTab = "wasm";
let activeWasmMetric = "lossless";
let activeNativeMetric = "lossless";
let activeFrameGrid = "wasm-ms";

const computeRatio = (mine, other, ids) => geomMean(ids.filter((i) => mine[i] !== undefined && other[i] !== undefined).map((i) => other[i] / mine[i]));

function renderBars(rows, formatVal) {
  const valid = rows.filter((r) => r.value !== undefined && Number.isFinite(r.value));
  const maxVal = Math.max(...valid.map((r) => r.value));
  const sorted = [...valid].sort((a, b) => a.value - b.value);
  return `
    <div class="bar-chart">
      ${sorted.map((r) => `
        <div class="bar-row${r.ours ? " ours" : ""}">
          <div class="bar-label"><span>${r.label}</span><span class="lang">${r.lang}</span></div>
          <div class="bar-track"><div class="bar-fill" style="width:${Math.max(1.5, (r.value / maxVal) * 100).toFixed(1)}%"></div></div>
          <div class="bar-val">${formatVal(r.value)}</div>
        </div>
      `).join("")}
    </div>
  `;
}

function renderBenchmarks() {
  if (!benchData) return;
  const { date, machine, wasm, native, frames } = benchData;
  $("bench-subtitle").textContent = `Measured ${date} UTC on ${machine}. Single-threaded, lower is better.`;

  const fullIds = frames.map((f) => f.id);
  const lossyIds = fullIds.filter((i) => /lossy/.test(i));
  const losslessIds = fullIds.filter((i) => !lossyIds.includes(i));
  const smallIds = Object.keys(wasm.blood.ms).filter((i) => /\/4$/.test(i));
  const slowIds = Object.keys(wasm.blood.slow);
  const wasmNames = Object.keys(wasm);
  const nativeNames = Object.keys(native);
  const out = $("bench-content");

  if (activeBenchTab === "wasm") {
    const metrics = [
      { id: "lossless", label: "Lossless", fmt: (v) => `${v.toFixed(2)}x`, fn: (n) => computeRatio(wasm.blood.ms, wasm[n].ms, losslessIds) },
      { id: "lossy", label: "Lossy 9/7", fmt: (v) => `${v.toFixed(2)}x`, fn: (n) => computeRatio(wasm.blood.ms, wasm[n].ms, lossyIds) },
      { id: "small", label: "Quarter size", fmt: (v) => `${v.toFixed(2)}x`, fn: (n) => computeRatio(wasm.blood.ms, wasm[n].ms, smallIds) },
      { id: "slow", label: "Slow cores", fmt: (v) => `${v.toFixed(2)}x`, fn: (n) => computeRatio(wasm.blood.slow, wasm[n].slow, slowIds) },
      { id: "memory", label: "Memory", fmt: (v) => `${v.toFixed(2)}x`, fn: (n) => computeRatio(wasm.blood.used, wasm[n].used, fullIds) },
      { id: "size", label: "Download", fmt: (v) => fmtKB(v), fn: (n) => wasm[n].size.brotli },
    ];
    const m = metrics.find((x) => x.id === activeWasmMetric) || metrics[0];
    const pills = metrics.map((x) => `<button type="button" class="metric-btn${x.id === m.id ? " active" : ""}" data-wasm-metric="${x.id}">${x.label}</button>`).join("");
    const bars = renderBars(wasmNames.map((n) => ({ label: DECODER_META[n].name, lang: DECODER_META[n].lang, ours: !!DECODER_META[n].ours, value: m.fn(n) })), m.fmt);

    const table = `
      <div class="table-wrap">
        <table class="data">
          <thead>
            <tr><th class="left">Decoder</th><th class="left">Lang</th><th>Lossless</th><th>Lossy</th><th>Quarter</th><th>Slow cores</th><th>Download</th><th>Memory</th></tr>
          </thead>
          <tbody>
            ${wasmNames.map((n) => {
              const ours = !!DECODER_META[n].ours;
              const ly = computeRatio(wasm.blood.ms, wasm[n].ms, lossyIds);
              return `
                <tr class="${ours ? "ours" : ""}">
                  <td class="left">${DECODER_META[n].name}</td>
                  <td class="left mono">${DECODER_META[n].lang}</td>
                  <td class="num${ours ? " best" : ""}">${computeRatio(wasm.blood.ms, wasm[n].ms, losslessIds).toFixed(2)}x</td>
                  <td class="num${ours ? " best" : ""}">${ly ? `${ly.toFixed(2)}x` : "-"}</td>
                  <td class="num${ours ? " best" : ""}">${computeRatio(wasm.blood.ms, wasm[n].ms, smallIds).toFixed(2)}x</td>
                  <td class="num${ours ? " best" : ""}">${computeRatio(wasm.blood.slow, wasm[n].slow, slowIds).toFixed(2)}x</td>
                  <td class="num${ours ? " best" : ""}">${fmtKB(wasm[n].size.brotli)}</td>
                  <td class="num${ours ? " best" : ""}">${computeRatio(wasm.blood.used, wasm[n].used, fullIds).toFixed(2)}x</td>
                </tr>
              `;
            }).join("")}
          </tbody>
        </table>
      </div>
    `;
    out.innerHTML = `<div class="bench-stack"><div><div class="metric-row">${pills}</div>${bars}</div>${table}</div>`;
    for (const b of out.querySelectorAll("[data-wasm-metric]")) {
      b.addEventListener("click", () => { activeWasmMetric = b.dataset.wasmMetric; renderBenchmarks(); });
    }
  } else if (activeBenchTab === "memory") {
    const mg = renderBars(wasmNames.map((n) => ({ label: DECODER_META[n].short, lang: DECODER_META[n].lang, ours: !!DECODER_META[n].ours, value: wasm[n].used.MG1 / 1048576 })), (v) => `${v.toFixed(1)} MB`);
    const k4 = renderBars(wasmNames.map((n) => ({ label: DECODER_META[n].short, lang: DECODER_META[n].lang, ours: !!DECODER_META[n].ours, value: wasm[n].used["4K"] / 1048576 })), (v) => `${v.toFixed(1)} MB`);
    const table = `
      <div class="table-wrap">
        <table class="data">
          <thead><tr><th class="left">Wasm memory used (MB)</th>${fullIds.map((f) => `<th>${f}</th>`).join("")}</tr></thead>
          <tbody>
            ${wasmNames.map((n) => `
              <tr class="${DECODER_META[n].ours ? "ours" : ""}">
                <td class="left">${DECODER_META[n].short}</td>
                ${fullIds.map((f) => `<td class="num${DECODER_META[n].ours ? " best" : ""}">${fmtMB(wasm[n].used[f])}</td>`).join("")}
              </tr>
            `).join("")}
          </tbody>
        </table>
      </div>
    `;
    out.innerHTML = `
      <div class="bench-stack">
        <div class="two-charts">
          <div><h3>MG1 mammogram (3064x4774, 12.9 MB coded)</h3>${mg}</div>
          <div><h3>4K 12-bit RGB (3840x2160, 20 MB coded)</h3>${k4}</div>
        </div>
        ${table}
      </div>
    `;
  } else if (activeBenchTab === "native") {
    const metrics = [
      { id: "lossless", label: "Lossless", fmt: (v) => `${v.toFixed(2)}x`, fn: (n) => computeRatio(native.blood.ms, native[n].ms, losslessIds) },
      { id: "lossy", label: "Lossy 9/7", fmt: (v) => `${v.toFixed(2)}x`, fn: (n) => computeRatio(native.blood.ms, native[n].ms, lossyIds) },
      { id: "peak", label: "Peak memory", fmt: (v) => `${v.toFixed(2)}x`, fn: (n) => computeRatio(native.blood.peak, native[n].peak, fullIds) },
    ];
    const m = metrics.find((x) => x.id === activeNativeMetric) || metrics[0];
    const pills = metrics.map((x) => `<button type="button" class="metric-btn${x.id === m.id ? " active" : ""}" data-native-metric="${x.id}">${x.label}</button>`).join("");
    const bars = renderBars(nativeNames.map((n) => ({ label: DECODER_META[n].name, lang: DECODER_META[n].lang, ours: !!DECODER_META[n].ours, value: m.fn(n) })), m.fmt);
    const table = `
      <div class="table-wrap">
        <table class="data">
          <thead>
            <tr><th class="left">Decoder</th><th class="left">Lang</th><th>Lossless</th><th>Lossy</th><th>Memory</th><th>CT1 ms</th><th>RG3 ms</th><th>MG1 ms</th><th>4K ms</th><th>4K lossy</th></tr>
          </thead>
          <tbody>
            ${nativeNames.map((n) => {
              const ours = !!DECODER_META[n].ours;
              const ly = computeRatio(native.blood.ms, native[n].ms, lossyIds);
              return `
                <tr class="${ours ? "ours" : ""}">
                  <td class="left">${DECODER_META[n].short}</td>
                  <td class="left mono">${DECODER_META[n].lang}</td>
                  <td class="num${ours ? " best" : ""}">${computeRatio(native.blood.ms, native[n].ms, losslessIds).toFixed(2)}x</td>
                  <td class="num${ours ? " best" : ""}">${ly ? `${ly.toFixed(2)}x` : "-"}</td>
                  <td class="num${ours ? " best" : ""}">${computeRatio(native.blood.peak, native[n].peak, fullIds).toFixed(2)}x</td>
                  <td class="num${ours ? " best" : ""}">${fmtMs(native[n].ms.CT1)}</td>
                  <td class="num${ours ? " best" : ""}">${fmtMs(native[n].ms.RG3)}</td>
                  <td class="num${ours ? " best" : ""}">${fmtMs(native[n].ms.MG1)}</td>
                  <td class="num${ours ? " best" : ""}">${fmtMs(native[n].ms["4K"])}</td>
                  <td class="num${ours ? " best" : ""}">${fmtMs(native[n].ms["4K lossy"])}</td>
                </tr>
              `;
            }).join("")}
          </tbody>
        </table>
      </div>
    `;
    out.innerHTML = `<div class="bench-stack"><div><div class="metric-row">${pills}</div>${bars}</div>${table}</div>`;
    for (const b of out.querySelectorAll("[data-native-metric]")) {
      b.addEventListener("click", () => { activeNativeMetric = b.dataset.nativeMetric; renderBenchmarks(); });
    }
  } else {
    const grids = [
      { id: "wasm-ms", label: "Wasm ms", part: wasm, key: "ms", ids: fullIds, fmt: fmtMs },
      { id: "wasm-small", label: "Wasm /4 ms", part: wasm, key: "ms", ids: smallIds, fmt: fmtMs },
      { id: "wasm-slow", label: "Slow cores ms", part: wasm, key: "slow", ids: slowIds, fmt: fmtMs },
      { id: "wasm-used", label: "Wasm used MB", part: wasm, key: "used", ids: fullIds, fmt: fmtMB },
      { id: "wasm-res", label: "Wasm reserved MB", part: wasm, key: "reserved", ids: fullIds, fmt: fmtMB },
      { id: "native-ms", label: "Native ms", part: native, key: "ms", ids: fullIds, fmt: fmtMs },
      { id: "native-peak", label: "Native peak MB", part: native, key: "peak", ids: fullIds, fmt: fmtMB },
    ];
    const g = grids.find((x) => x.id === activeFrameGrid) || grids[0];
    const pills = grids.map((x) => `<button type="button" class="metric-btn${x.id === g.id ? " active" : ""}" data-grid="${x.id}">${x.label}</button>`).join("");
    const names = Object.keys(g.part).filter((n) => g.ids.some((i) => g.part[n][g.key][i] !== undefined));
    const bestCol = g.ids.map((id) => Math.min(...names.map((n) => g.part[n][g.key][id]).filter((v) => v !== undefined)));
    out.innerHTML = `
      <div class="bench-stack">
        <div>
          <div class="metric-row">${pills}</div>
          <div class="table-wrap">
            <table class="data">
              <thead><tr><th class="left">Decoder</th>${g.ids.map((id) => `<th>${id}</th>`).join("")}</tr></thead>
              <tbody>
                ${names.map((n) => `
                  <tr class="${DECODER_META[n].ours ? "ours" : ""}">
                    <td class="left">${DECODER_META[n].short}</td>
                    ${g.ids.map((id, idx) => {
                      const v = g.part[n][g.key][id];
                      const isBest = v !== undefined && g.fmt(v) === g.fmt(bestCol[idx]);
                      return `<td class="num${isBest ? " best" : ""}">${g.fmt(v)}</td>`;
                    }).join("")}
                  </tr>
                `).join("")}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    `;
    for (const b of out.querySelectorAll("[data-grid]")) {
      b.addEventListener("click", () => { activeFrameGrid = b.dataset.grid; renderBenchmarks(); });
    }
  }
}

function updatePixelReadout(clientX, clientY) {
  const canvas = $("main-canvas");
  const lvl = state.levels.find((l) => l.reduce === state.activeReduce);
  if (!lvl) return;
  const rect = canvas.getBoundingClientRect();
  if (clientX < rect.left || clientX >= rect.right || clientY < rect.top || clientY >= rect.bottom) return;
  const x = Math.min(lvl.width - 1, Math.max(0, Math.floor(((clientX - rect.left) / rect.width) * lvl.width)));
  const y = Math.min(lvl.height - 1, Math.max(0, Math.floor(((clientY - rect.top) / rect.height) * lvl.height)));
  const comps = lvl.frame.components;
  const idx = (y * lvl.width + x) * comps;
  if (comps === 1) $("hud-pixel").textContent = `(${x}, ${y}) = ${lvl.frame.pixels[idx]}`;
  else if (comps === 3) $("hud-pixel").textContent = `(${x}, ${y}) = RGB(${lvl.frame.pixels[idx]}, ${lvl.frame.pixels[idx + 1]}, ${lvl.frame.pixels[idx + 2]})`;
  else $("hud-pixel").textContent = `(${x}, ${y}) = [${Array.from({ length: comps }, (_, c) => lvl.frame.pixels[idx + c]).join(", ")}]`;
}

function setupInteractions() {
  $("btn-fit").addEventListener("click", () => {
    state.fitMode = true;
    $("btn-fit").classList.add("active");
    $("btn-native").classList.remove("active");
    $("main-canvas").classList.add("fit");
    syncStageCursor();
  });
  $("btn-native").addEventListener("click", () => {
    state.fitMode = false;
    $("btn-native").classList.add("active");
    $("btn-fit").classList.remove("active");
    $("main-canvas").classList.remove("fit");
    syncStageCursor();
  });

  // Prevent touch scrolling while scrubbing range sliders on mobile browsers
  for (const slider of [$("wl-window"), $("wl-level")]) {
    slider.addEventListener("touchmove", (e) => { e.stopPropagation(); }, { passive: true });
  }
  $("wl-window").addEventListener("input", (e) => {
    state.wl.window = Number(e.target.value);
    $("wl-window-val").textContent = String(state.wl.window);
    rerenderAllCanvases();
  });
  $("wl-level").addEventListener("input", (e) => {
    state.wl.level = Number(e.target.value);
    $("wl-level-val").textContent = String(state.wl.level);
    rerenderAllCanvases();
  });
  $("btn-wl-auto").addEventListener("click", () => {
    state.wl.window = state.wl.autoWindow;
    state.wl.level = state.wl.autoLevel;
    syncWLControls();
    rerenderAllCanvases();
  });
  $("btn-wl-full").addEventListener("click", () => {
    state.wl.window = Math.max(1, state.wl.max - state.wl.min);
    state.wl.level = Math.round((state.wl.max + state.wl.min) / 2);
    syncWLControls();
    rerenderAllCanvases();
  });
  $("btn-invert").addEventListener("click", () => {
    state.wl.invert = !state.wl.invert;
    syncWLControls();
    rerenderAllCanvases();
  });

  // Touch & pointer handling inside the canvas stage:
  // preventDefault on touchstart/touchmove stops iOS Safari and Android Chrome from scrolling the page.
  const stage = $("canvas-stage");
  const blockTouchScroll = (e) => { e.preventDefault(); };
  stage.addEventListener("touchstart", blockTouchScroll, { passive: false });
  stage.addEventListener("touchmove", blockTouchScroll, { passive: false });

  let drag = null;
  stage.addEventListener("pointerdown", (e) => {
    if (drag !== null) return;
    if (e.pointerType === "touch") e.preventDefault();
    updatePixelReadout(e.clientX, e.clientY);
    const isGray = !!(state.fullInfo && state.fullInfo.components === 1);
    if (isGray) {
      drag = { id: e.pointerId, mode: "wl", x: e.clientX, y: e.clientY, w: state.wl.window, l: state.wl.level };
    } else if (!state.fitMode) {
      drag = { id: e.pointerId, mode: "pan", x: e.clientX, y: e.clientY, sx: stage.scrollLeft, sy: stage.scrollTop };
    } else {
      return;
    }
    try { stage.setPointerCapture(e.pointerId); } catch {}
  });
  stage.addEventListener("pointermove", (e) => {
    if (drag && e.pointerId === drag.id) {
      if (e.pointerType === "touch") e.preventDefault();
      if (drag.mode === "wl") {
        const span = Math.max(100, state.wl.max - state.wl.min);
        const scale = span / 320;
        state.wl.window = Math.max(1, drag.w + (e.clientX - drag.x) * scale);
        state.wl.level = drag.l + (e.clientY - drag.y) * scale;
        syncWLControls();
        rerenderAllCanvases();
      } else if (drag.mode === "pan") {
        stage.scrollLeft = drag.sx - (e.clientX - drag.x);
        stage.scrollTop = drag.sy - (e.clientY - drag.y);
      }
      return;
    }
    updatePixelReadout(e.clientX, e.clientY);
  });
  const endDrag = (e) => {
    if (drag && e.pointerId === drag.id) {
      try { stage.releasePointerCapture(e.pointerId); } catch {}
      drag = null;
    }
  };
  stage.addEventListener("pointerup", endDrag);
  stage.addEventListener("pointercancel", endDrag);

  $("btn-progressive").addEventListener("click", runProgressiveSimulation);
  $("btn-bench").addEventListener("click", runLiveBenchmark);

  const handleFiles = async (files) => {
    const file = files && files[0];
    if (!file) return;
    for (const btn of $("sample-list").querySelectorAll(".sample-btn")) btn.classList.remove("active");
    loadCodestream(new Uint8Array(await file.arrayBuffer()), file.name);
  };
  $("file-input").addEventListener("change", (e) => { handleFiles(e.target.files); e.target.value = ""; });

  const dropZone = $("drop-zone");
  let dragDepth = 0;
  for (const target of [dropZone, document.body]) {
    target.addEventListener("dragover", (e) => { e.preventDefault(); });
  }
  dropZone.addEventListener("dragenter", (e) => { e.preventDefault(); dragDepth++; dropZone.classList.add("drag-over"); });
  dropZone.addEventListener("dragleave", () => { dragDepth = Math.max(0, dragDepth - 1); if (dragDepth === 0) dropZone.classList.remove("drag-over"); });
  dropZone.addEventListener("drop", (e) => {
    e.preventDefault();
    dragDepth = 0;
    dropZone.classList.remove("drag-over");
    handleFiles(e.dataTransfer.files);
  });

  for (const tab of $("bench-tabs").querySelectorAll(".tab")) {
    tab.addEventListener("click", () => {
      activeBenchTab = tab.dataset.tab;
      for (const t of $("bench-tabs").querySelectorAll(".tab")) {
        const active = t === tab;
        t.classList.toggle("active", active);
        t.setAttribute("aria-selected", String(active));
      }
      renderBenchmarks();
    });
  }
}

async function boot() {
  setupInteractions();

  const benchPromise = fetch("benchmarks.json").then((r) => r.json()).then((d) => {
    benchData = d;
    renderBenchmarks();
  }).catch((e) => {
    $("bench-content").innerHTML = `<div class="error-banner">Could not load benchmarks.json: ${e.message}</div>`;
  });

  const t0 = performance.now();
  try {
    state.decoder = await createDecoder(fetch("htj2k.wasm"));
    $("wasm-status").textContent = `wasm ready (${(performance.now() - t0).toFixed(0)} ms)`;
  } catch (e) {
    const el = $("wasm-status");
    el.textContent = "wasm SIMD required";
    el.classList.add("error");
    showError(`Failed to initialize htj2k.wasm (${e.message}). Requires WebAssembly SIMD (Chrome 91+, Firefox 89+, Safari 16.4+).`);
    return;
  }

  try {
    const samples = await fetch("samples/manifest.json").then((r) => r.json());
    state.samples = samples;
    const list = $("sample-list");
    list.innerHTML = "";
    for (const s of samples) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "sample-btn";
      btn.dataset.id = s.id;
      btn.title = s.note;
      btn.innerHTML = `${s.label}<span class="s-size">${fmtBytes(s.bytes)}</span>`;
      btn.addEventListener("click", () => selectSample(s));
      list.appendChild(btn);
    }
    if (samples.length) await selectSample(samples[0]);
  } catch (e) {
    showError(`Could not load sample manifest: ${e.message}`);
  }
  await benchPromise;
}

boot();
