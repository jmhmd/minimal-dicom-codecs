import { createDecoder, FrameError } from "./htj2k.mjs";

const $ = (id) => document.getElementById(id);

const fmtBytes = (n) => {
  if (n === undefined || n === null) return "—";
  if (n >= 1048576) return `${(n / 1048576).toFixed(2)} MB`;
  if (n >= 1024) return `${(n / 1024).toFixed(n >= 102400 ? 0 : 1)} KB`;
  return `${n} B`;
};
const fmtKB = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.round(n / 1000)} KB`);
const fmtMs = (v) => (v === undefined ? "–" : v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v.toFixed(2));
const fmtLiveMs = (v) => (v < 0.05 ? "<0.1 ms" : `${v.toFixed(2)} ms`);
const fmtMB = (b) => (b === undefined ? "–" : (b / 1048576).toFixed(1));
const geomMean = (arr) => (arr.length ? Math.exp(arr.reduce((s, v) => s + Math.log(v), 0) / arr.length) : undefined);

// Extract raw HTJ2K codestream from .j2c/.j2k/.jhc, .jph/.jp2 boxes, or basic single-frame encapsulated .dcm
function extractCodestream(raw) {
  if (raw.length >= 4 && raw[0] === 0xff && raw[1] === 0x4f && raw[2] === 0xff && raw[3] === 0x51) {
    return { bytes: raw, container: "Raw codestream" };
  }
  const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  // DICOM Part 10
  if (raw.length > 132 && raw[128] === 0x44 && raw[129] === 0x49 && raw[130] === 0x43 && raw[131] === 0x4d) {
    // Search for Pixel Data tag (7FE0,0010) then encapsulated items (FFFE,E000)
    let pix = -1;
    for (let i = raw.length - 8; i >= 132; i--) {
      if (raw[i] === 0xe0 && raw[i + 1] === 0x7f && raw[i + 2] === 0x10 && raw[i + 3] === 0x00) {
        pix = i;
        break;
      }
    }
    if (pix >= 0) {
      let item = -1;
      for (let i = pix + 4; i + 8 <= raw.length; i++) {
        if (raw[i] === 0xfe && raw[i + 1] === 0xff && raw[i + 2] === 0x00 && raw[i + 3] === 0xe0) {
          item = i;
          break;
        }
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
        const frags = parts.slice(1); // skip Basic Offset Table
        if (frags.length > 0) {
          const total = frags.reduce((s, f) => s + f.length, 0);
          const merged = new Uint8Array(total);
          let off = 0;
          for (const f of frags) { merged.set(f, off); off += f.length; }
          if (merged.length >= 4 && merged[0] === 0xff && merged[1] === 0x4f) {
            return { bytes: merged, container: "DICOM encapsulated" };
          }
        }
      }
    }
  }
  // JP2 / JPH box container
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
      return { bytes: raw.subarray(p + head, p + n), container: "JPH / JP2 box" };
    }
    p += n;
  }
  // Fallback: locate SOC+SIZ marker if embedded
  for (let i = 0; i + 4 <= raw.length; i++) {
    if (raw[i] === 0xff && raw[i + 1] === 0x4f && raw[i + 2] === 0xff && raw[i + 3] === 0x51) {
      return { bytes: raw.subarray(i), container: "Embedded codestream" };
    }
  }
  return { bytes: raw, container: "Raw input" };
}

// Compute robust auto Window/Level and full min/max for grayscale images.
// Ignores large padding spikes at `min` (e.g. circular CT FOV padding at -2000) so anatomy renders with crisp contrast.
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
      if (v > min) {
        if (v < loVal) loVal = v;
        activeCount++;
      }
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
  return {
    min,
    max,
    autoWindow: Math.max(1, Math.round(pHi - pLo)),
    autoLevel: Math.round((pHi + pLo) / 2),
  };
}

// Render decoded HTJ2K pixels to a canvas using current W/L settings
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
      dst[o] = g;
      dst[o + 1] = g;
      dst[o + 2] = g;
      dst[o + 3] = 255;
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
        dst[o] = pixels[s];
        dst[o + 1] = pixels[s + 1];
        dst[o + 2] = pixels[s + 2];
        dst[o + 3] = 255;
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

// App State
const state = {
  decoder: null,
  samples: [],
  activeSampleId: null,
  fileName: "",
  container: "",
  bytes: null,
  fullInfo: null,
  breakpoints: [],
  levels: [], // [{ reduce, width, height, prefixBytes, pct, decodeMs, frame }]
  activeReduce: 0,
  fitMode: true,
  wl: { min: 0, max: 255, autoWindow: 255, autoLevel: 128, window: 255, level: 128, invert: false },
  thumbCanvases: new Map(),
  progressiveTimer: null,
};

function showError(msg) {
  const el = $("error-banner");
  if (!msg) { el.hidden = true; el.textContent = ""; return; }
  el.hidden = false;
  el.textContent = msg;
}

function stopProgressive() {
  if (state.progressiveTimer) {
    clearTimeout(state.progressiveTimer);
    state.progressiveTimer = null;
  }
  $("prog-wrap").hidden = true;
  $("btn-progressive").textContent = "▶ Simulate progressive load";
}

function syncWLControls() {
  const isGray = state.fullInfo && state.fullInfo.components === 1;
  $("wl-bar").classList.toggle("disabled", !isGray);
  $("btn-wl-auto").disabled = !isGray;
  $("btn-wl-full").disabled = !isGray;
  $("btn-invert").disabled = !isGray;
  $("canvas-stage").classList.toggle("wl-draggable", isGray);
  $("btn-invert").classList.toggle("active", state.wl.invert);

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
    item.frame = state.decoder.decode(slice, { reduce });
    ms = performance.now() - t0;
    item.decodeMs = ms;
  }

  const label = reduce === 0 ? "Full" : `1/${1 << reduce}`;
  $("hud-name").textContent = state.fileName;
  $("hud-res").textContent = `${label} · ${item.width}×${item.height}`;
  $("hud-prefix").textContent = `Input: ${fmtBytes(item.prefixBytes)} (${item.pct.toFixed(item.pct < 10 ? 1 : 0)}%)`;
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

  const { bytes, container } = extractCodestream(rawBytes);
  let fullInfo, bp;
  try {
    fullInfo = state.decoder.info(bytes);
    bp = state.decoder.breakpoints(bytes);
  } catch (e) {
    if (e instanceof FrameError) {
      const extra = e.reason === "unsupported"
        ? " This decoder accepts single-tile, 1-layer, unsubsampled HTJ2K codestreams up to 16 bits (no legacy J2K blocks or multi-tile streams)."
        : "";
      showError(`Cannot decode "${fileName}": ${e.reason}.${extra}`);
    } else {
      showError(`Failed to inspect "${fileName}": ${e.message}`);
    }
    return;
  }

  state.fileName = fileName;
  state.container = container;
  state.bytes = bytes;
  state.fullInfo = fullInfo;
  state.breakpoints = bp;

  // Decode all resolution levels (from full down to max levels) using strictly their leading byte prefix!
  const levels = [];
  for (let r = 0; r <= fullInfo.levels; r++) {
    const prefixBytes = bp[r] && bp[r] <= bytes.length ? bp[r] : bytes.length;
    const prefix = bytes.subarray(0, prefixBytes);
    const t0 = performance.now();
    let frame;
    try {
      frame = state.decoder.decode(prefix, { reduce: r });
    } catch (e) {
      // Fallback to full bytes if progression order doesn't allow strict prefix for this level
      const t1 = performance.now();
      frame = state.decoder.decode(bytes, { reduce: r });
      levels.push({
        reduce: r,
        width: frame.width,
        height: frame.height,
        prefixBytes: bytes.length,
        pct: 100,
        decodeMs: performance.now() - t1,
        frame,
      });
      continue;
    }
    levels.push({
      reduce: r,
      width: frame.width,
      height: frame.height,
      prefixBytes,
      pct: (100 * prefixBytes) / bytes.length,
      decodeMs: performance.now() - t0,
      frame,
    });
  }
  state.levels = levels;

  // Compute initial auto Window/Level from the full-resolution decoded frame
  if (fullInfo.components === 1) {
    const stats = analyzeGrayscale(levels[0].frame.pixels);
    state.wl = {
      ...stats,
      window: stats.autoWindow,
      level: stats.autoLevel,
      invert: false,
    };
  } else {
    state.wl = { min: 0, max: 255, autoWindow: 255, autoLevel: 128, window: 255, level: 128, invert: false };
  }
  syncWLControls();

  // Render resolution ladder (Full -> smallest)
  const ladder = $("res-ladder");
  ladder.innerHTML = "";
  for (const item of levels) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "res-row";
    btn.dataset.reduce = String(item.reduce);
    const label = item.reduce === 0 ? "Full (reduce 0)" : `1/${1 << item.reduce} (reduce ${item.reduce})`;
    btn.innerHTML = `
      <div class="res-top">
        <span class="res-title">${label}</span>
        <span class="res-dims">${item.width}×${item.height}</span>
        <span class="res-time">${fmtLiveMs(item.decodeMs)}</span>
      </div>
      <div class="res-bar-row">
        <div class="res-bar-track"><div class="res-bar-fill" style="width:${Math.max(2, item.pct).toFixed(1)}%"></div></div>
        <span class="res-bytes">${fmtBytes(item.prefixBytes)} · ${item.pct.toFixed(item.pct < 10 ? 1 : 0)}%</span>
      </div>
    `;
    btn.addEventListener("click", () => { stopProgressive(); selectResolution(item.reduce, { freshDecode: true }); });
    ladder.appendChild(btn);
  }

  // Render side-by-side thumbnail strip (smallest -> Full to visually show progressive refinement)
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
    meta.className = "thumb-meta";
    meta.innerHTML = `
      <div class="thumb-row">
        <span class="thumb-level">${lvlName}</span>
        <span class="thumb-dims">${item.width}×${item.height}</span>
      </div>
      <div class="thumb-row">
        <span class="thumb-bytes">${fmtBytes(item.prefixBytes)} (${item.pct.toFixed(item.pct < 10 ? 1 : 0)}%)</span>
        <span class="thumb-ms">${fmtLiveMs(item.decodeMs)}</span>
      </div>
    `;
    card.appendChild(wrap);
    card.appendChild(meta);
    card.addEventListener("click", () => { stopProgressive(); selectResolution(item.reduce, { freshDecode: true }); });
    strip.appendChild(card);
  }
  const smallest = levels[levels.length - 1];
  $("strip-summary").textContent = `${levels.length} levels · coarsest preview needs ${fmtBytes(smallest.prefixBytes)} (${smallest.pct.toFixed(1)}%)`;

  // Metadata grid
  const rawBytesCount = fullInfo.width * fullInfo.height * fullInfo.components * (fullInfo.bits > 8 ? 2 : 1);
  const ratio = rawBytesCount / bytes.length;
  const bpp = (bytes.length * 8) / (fullInfo.width * fullInfo.height * fullInfo.components);
  const metaRows = [
    ["Dimensions", `${fullInfo.width} × ${fullInfo.height}`],
    ["Sample format", `${fullInfo.bits}-bit ${fullInfo.signed ? "signed" : "unsigned"} · ${fullInfo.components} ch`],
    ["Coded size", `${fmtBytes(bytes.length)} (${bpp.toFixed(2)} b/sample)`],
    ["Compression", `${ratio.toFixed(1)}× vs ${fmtBytes(rawBytesCount)} raw`],
    ["DWT levels", `${fullInfo.levels} (${fullInfo.levels + 1} resolutions)`],
    ["Container", container],
  ];
  $("meta-grid").innerHTML = metaRows
    .map(([k, v]) => `<div class="meta-item"><dt>${k}</dt><dd>${v}</dd></div>`)
    .join("");

  selectResolution(0, { freshDecode: false });
}

async function selectSample(sample) {
  state.activeSampleId = sample.id;
  for (const btn of $("sample-list").querySelectorAll(".sample-btn")) {
    btn.classList.toggle("active", btn.dataset.id === sample.id);
  }
  try {
    const res = await fetch(sample.file);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const buf = new Uint8Array(await res.arrayBuffer());
    loadCodestream(buf, `${sample.label} (${sample.file.split("/").pop()})`);
  } catch (e) {
    showError(`Failed to load sample ${sample.file}: ${e.message}`);
  }
}

function runProgressiveSimulation() {
  if (!state.levels.length) return;
  if (state.progressiveTimer) {
    stopProgressive();
    return;
  }
  const steps = [...state.levels].reverse();
  let idx = 0;
  $("prog-wrap").hidden = false;
  $("btn-progressive").textContent = "■ Stop simulation";

  const advance = () => {
    if (idx >= steps.length) {
      state.progressiveTimer = setTimeout(() => stopProgressive(), 900);
      return;
    }
    const step = steps[idx++];
    const lbl = step.reduce === 0 ? "Full lossless/final frame" : `Preview 1/${1 << step.reduce} (${step.width}×${step.height})`;
    $("prog-label").textContent = lbl;
    $("prog-bytes").textContent = `${fmtBytes(step.prefixBytes)} / ${fmtBytes(state.bytes.length)} (${step.pct.toFixed(1)}%)`;
    $("prog-fill").style.width = `${Math.max(3, step.pct).toFixed(1)}%`;
    selectResolution(step.reduce, { freshDecode: true });
    state.progressiveTimer = setTimeout(advance, idx === steps.length ? 450 : 620);
  };
  advance();
}

function runLiveBenchmark() {
  const item = state.levels.find((l) => l.reduce === state.activeReduce);
  if (!item || !state.decoder) return;
  const box = $("live-bench-box");
  box.hidden = false;
  box.innerHTML = "Running warmup &amp; 30 iterations…";

  requestAnimationFrame(() => {
    setTimeout(() => {
      const slice = state.bytes.subarray(0, item.prefixBytes);
      const reduce = item.reduce;
      // Warmup V8 / browser JIT
      for (let i = 0; i < 6; i++) state.decoder.decode(slice, { reduce });
      const runs = 30;
      const times = [];
      for (let i = 0; i < runs; i++) {
        const t0 = performance.now();
        state.decoder.decode(slice, { reduce });
        times.push(performance.now() - t0);
      }
      times.sort((a, b) => a - b);
      const med = times[Math.floor(runs / 2)];
      const best = times[0];
      const samples = item.width * item.height * state.fullInfo.components;
      const msps = med > 0 ? (samples / (med * 1000)).toFixed(0) : "∞";
      const lbl = reduce === 0 ? "Full" : `1/${1 << reduce}`;
      box.innerHTML = `
        <strong>Your browser (${lbl} · ${item.width}×${item.height}):</strong>
        median <span class="mono"><strong>${med.toFixed(2)} ms</strong></span>
        (best <span class="mono">${best.toFixed(2)} ms</span> · ~<span class="mono">${msps} Msamples/s</span>, 30 runs)
      `;
    }, 20);
  });
}

// =========================================================================
// Benchmarks section rendering (data-driven from benchmarks.json)
// =========================================================================
const DECODER_META = {
  blood: { name: "htj2k-blood (this)", short: "htj2k-blood", lang: "Blood", ours: true },
  openjph: { name: "OpenJPH 0.33.0 (SIMD)", short: "OpenJPH", lang: "C++" },
  "openjph-own": { name: "OpenJPH 0.33.0 (repo module)", short: "OpenJPH repo", lang: "C++" },
  cornerstone: { name: "OpenJPH (Cornerstone npm)", short: "Cornerstone npm", lang: "C++" },
  openhtj2k: { name: "OpenHTJ2K", short: "OpenHTJ2K", lang: "C++" },
  primejpeg: { name: "PrimeJPEG 0.1.5 (npm)", short: "PrimeJPEG npm", lang: "Rust" },
  prime: { name: "PrimeJPEG 0.1.5 (decoder only)", short: "PrimeJPEG", lang: "Rust" },
  j2k: { name: "j2k 0.15.1", short: "j2k", lang: "Rust" },
  ndic: { name: "nd-image-codecs 0.4.0", short: "nd-image-codecs", lang: "Rust" },
};

let benchData = null;
let activeBenchTab = "wasm-summary";
let activeWasmMetric = "lossless";
let activeNativeMetric = "lossless";
let activeFrameGrid = "wasm-ms";

function computeRatio(mine, other, ids) {
  const vals = ids.filter((i) => mine[i] !== undefined && other[i] !== undefined).map((i) => other[i] / mine[i]);
  return geomMean(vals);
}

function renderBarChart(title, subtitle, rows, formatVal, pillsHtml = "") {
  const valid = rows.filter((r) => r.value !== undefined && Number.isFinite(r.value));
  const maxVal = Math.max(...valid.map((r) => r.value));
  const sorted = [...valid].sort((a, b) => a.value - b.value);

  return `
    <div class="chart-card">
      <div class="chart-head">
        <div>
          <h3>${title}</h3>
          ${subtitle ? `<p class="section-sub">${subtitle}</p>` : ""}
        </div>
        ${pillsHtml ? `<div class="pill-bar">${pillsHtml}</div>` : ""}
      </div>
      <div class="bar-chart">
        ${sorted.map((r) => {
          const pct = Math.max(1.5, (r.value / maxVal) * 100);
          return `
            <div class="bar-row${r.ours ? " ours" : ""}">
              <div class="bar-label">
                <span>${r.label}</span>
                <span class="lang-tag">${r.lang}</span>
              </div>
              <div class="bar-track"><div class="bar-fill" style="width:${pct.toFixed(1)}%"></div></div>
              <div class="bar-val">${formatVal(r.value)}</div>
            </div>
          `;
        }).join("")}
      </div>
    </div>
  `;
}

function renderBenchmarks() {
  if (!benchData) return;
  const { date, machine, wasm, native, frames } = benchData;
  $("bench-subtitle").textContent = `Measured ${date} UTC on ${machine}. Single-threaded everywhere; lower is better.`;

  const fullIds = frames.map((f) => f.id);
  const lossyIds = fullIds.filter((i) => /lossy/.test(i));
  const losslessIds = fullIds.filter((i) => !lossyIds.includes(i));
  const smallIds = Object.keys(wasm.blood.ms).filter((i) => /\/4$/.test(i));
  const slowIds = Object.keys(wasm.blood.slow);
  const wasmNames = Object.keys(wasm);
  const nativeNames = Object.keys(native);

  const container = $("bench-content");

  if (activeBenchTab === "wasm-summary") {
    const metrics = [
      { id: "lossless", label: "Lossless speed", sub: "Geometric mean time multiple vs htj2k-blood (lower is faster)", fmt: (v) => `${v.toFixed(2)}×`, fn: (n) => computeRatio(wasm.blood.ms, wasm[n].ms, losslessIds) },
      { id: "lossy", label: "Lossy 9/7 speed", sub: "Geometric mean time multiple vs htj2k-blood (nd-image-codecs has no 9/7)", fmt: (v) => `${v.toFixed(2)}×`, fn: (n) => computeRatio(wasm.blood.ms, wasm[n].ms, lossyIds) },
      { id: "small", label: "Quarter size (/4)", sub: "1/4 width & height decoded from leading byte prefix", fmt: (v) => `${v.toFixed(2)}×`, fn: (n) => computeRatio(wasm.blood.ms, wasm[n].ms, smallIds) },
      { id: "slow", label: "Efficiency cores", sub: "Low-clock background cores standing in for mobile CPUs", fmt: (v) => `${v.toFixed(2)}×`, fn: (n) => computeRatio(wasm.blood.slow, wasm[n].slow, slowIds) },
      { id: "memory", label: "Wasm memory", sub: "Geometric mean of WebAssembly pages written per frame", fmt: (v) => `${v.toFixed(2)}×`, fn: (n) => computeRatio(wasm.blood.used, wasm[n].used, fullIds) },
      { id: "size", label: "Download (brotli)", sub: "Wasm module + JS host compressed with brotli", fmt: (v) => fmtKB(v), fn: (n) => wasm[n].size.brotli },
    ];
    const m = metrics.find((x) => x.id === activeWasmMetric) || metrics[0];
    const pills = metrics.map((x) => `<button type="button" class="metric-pill${x.id === m.id ? " active" : ""}" data-wasm-metric="${x.id}">${x.label}</button>`).join("");
    const chartRows = wasmNames.map((n) => ({
      label: DECODER_META[n].name,
      lang: DECODER_META[n].lang,
      ours: !!DECODER_META[n].ours,
      value: m.fn(n),
    }));

    // Summary table
    const tableRows = wasmNames.map((n) => ({
      id: n,
      meta: DECODER_META[n],
      lossless: computeRatio(wasm.blood.ms, wasm[n].ms, losslessIds),
      lossy: computeRatio(wasm.blood.ms, wasm[n].ms, lossyIds),
      small: computeRatio(wasm.blood.ms, wasm[n].ms, smallIds),
      slow: computeRatio(wasm.blood.slow, wasm[n].slow, slowIds),
      size: wasm[n].size.brotli,
      mem: computeRatio(wasm.blood.used, wasm[n].used, fullIds),
    }));

    const tableHtml = `
      <div class="table-card">
        <div class="chart-head"><h3>WebAssembly in V8 — Summary Multiples</h3><span class="tiny-note">1.00× = htj2k-blood baseline</span></div>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th class="left">Decoder</th>
                <th class="left">Language</th>
                <th>Lossless</th>
                <th>Lossy</th>
                <th>Quarter (/4)</th>
                <th>Slow cores</th>
                <th>Download</th>
                <th>Memory</th>
              </tr>
            </thead>
            <tbody>
              ${tableRows.map((r) => `
                <tr class="${r.meta.ours ? "ours" : ""}">
                  <td class="left">${r.meta.name}</td>
                  <td class="left"><span class="lang-tag">${r.meta.lang}</span></td>
                  <td class="num${r.meta.ours ? " best" : ""}">${r.lossless.toFixed(2)}×</td>
                  <td class="num${r.meta.ours ? " best" : ""}">${r.lossy ? `${r.lossy.toFixed(2)}×` : "–"}</td>
                  <td class="num${r.meta.ours ? " best" : ""}">${r.small.toFixed(2)}×</td>
                  <td class="num${r.meta.ours ? " best" : ""}">${r.slow.toFixed(2)}×</td>
                  <td class="num${r.meta.ours ? " best" : ""}">${fmtKB(r.size)}</td>
                  <td class="num${r.meta.ours ? " best" : ""}">${r.mem.toFixed(2)}×</td>
                </tr>
              `).join("")}
            </tbody>
          </table>
        </div>
      </div>
    `;
    container.innerHTML = `<div class="bench-panel">${renderBarChart(m.label, m.sub, chartRows, m.fmt, pills)}${tableHtml}</div>`;
    for (const b of container.querySelectorAll("[data-wasm-metric]")) {
      b.addEventListener("click", () => { activeWasmMetric = b.dataset.wasmMetric; renderBenchmarks(); });
    }
  } else if (activeBenchTab === "memory") {
    const mgRows = wasmNames.map((n) => ({
      label: DECODER_META[n].short,
      lang: DECODER_META[n].lang,
      ours: !!DECODER_META[n].ours,
      value: wasm[n].used.MG1 / 1048576,
    }));
    const k4Rows = wasmNames.map((n) => ({
      label: DECODER_META[n].short,
      lang: DECODER_META[n].lang,
      ours: !!DECODER_META[n].ours,
      value: wasm[n].used["4K"] / 1048576,
    }));
    const memTable = `
      <div class="table-card">
        <div class="chart-head"><h3>WebAssembly Memory Used (MB) per Frame</h3><span class="tiny-note">16 KB pages holding data after one decode</span></div>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr><th class="left">Decoder</th>${fullIds.map((f) => `<th>${f}</th>`).join("")}</tr>
            </thead>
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
      </div>
    `;
    container.innerHTML = `
      <div class="bench-panel">
        <div class="mem-highlights">
          ${renderBarChart("MG1 Mammogram (3064×4774, 12.9 MB coded)", "WebAssembly RAM used (MB) — lower is better", mgRows, (v) => `${v.toFixed(1)} MB`)}
          ${renderBarChart("4K RGB 12-bit (3840×2160, 20 MB coded)", "WebAssembly RAM used (MB) — lower is better", k4Rows, (v) => `${v.toFixed(1)} MB`)}
        </div>
        ${memTable}
      </div>
    `;
  } else if (activeBenchTab === "native") {
    const metrics = [
      { id: "lossless", label: "Lossless speed", sub: "Native ARM64 (Apple M2) geometric mean multiple", fmt: (v) => `${v.toFixed(2)}×`, fn: (n) => computeRatio(native.blood.ms, native[n].ms, losslessIds) },
      { id: "lossy", label: "Lossy 9/7 speed", sub: "Native ARM64 (Apple M2) geometric mean multiple", fmt: (v) => `${v.toFixed(2)}×`, fn: (n) => computeRatio(native.blood.ms, native[n].ms, lossyIds) },
      { id: "peak", label: "Peak RSS added", sub: "Memory added by one decode (excluding input & output image)", fmt: (v) => `${v.toFixed(2)}×`, fn: (n) => computeRatio(native.blood.peak, native[n].peak, fullIds) },
    ];
    const m = metrics.find((x) => x.id === activeNativeMetric) || metrics[0];
    const pills = metrics.map((x) => `<button type="button" class="metric-pill${x.id === m.id ? " active" : ""}" data-native-metric="${x.id}">${x.label}</button>`).join("");
    const chartRows = nativeNames.map((n) => ({
      label: DECODER_META[n].name,
      lang: DECODER_META[n].lang,
      ours: !!DECODER_META[n].ours,
      value: m.fn(n),
    }));
    const natTable = `
      <div class="table-card">
        <div class="chart-head"><h3>Native ARM64 (Apple M2) — Summary &amp; Frame Times (ms)</h3><span class="tiny-note">Same Blood source as Wasm</span></div>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th class="left">Decoder</th>
                <th class="left">Lang</th>
                <th>Lossless ×</th>
                <th>Lossy ×</th>
                <th>Peak RAM ×</th>
                <th>CT1</th>
                <th>RG3</th>
                <th>MG1</th>
                <th>4K</th>
                <th>RG3 lossy</th>
                <th>4K lossy</th>
              </tr>
            </thead>
            <tbody>
              ${nativeNames.map((n) => {
                const ll = computeRatio(native.blood.ms, native[n].ms, losslessIds);
                const ly = computeRatio(native.blood.ms, native[n].ms, lossyIds);
                const pk = computeRatio(native.blood.peak, native[n].peak, fullIds);
                const ours = !!DECODER_META[n].ours;
                return `
                  <tr class="${ours ? "ours" : ""}">
                    <td class="left">${DECODER_META[n].short}</td>
                    <td class="left"><span class="lang-tag">${DECODER_META[n].lang}</span></td>
                    <td class="num${ours ? " best" : ""}">${ll.toFixed(2)}×</td>
                    <td class="num${ours ? " best" : ""}">${ly ? `${ly.toFixed(2)}×` : "–"}</td>
                    <td class="num${ours ? " best" : ""}">${pk.toFixed(2)}×</td>
                    <td class="num${ours ? " best" : ""}">${fmtMs(native[n].ms.CT1)}</td>
                    <td class="num${ours ? " best" : ""}">${fmtMs(native[n].ms.RG3)}</td>
                    <td class="num${ours ? " best" : ""}">${fmtMs(native[n].ms.MG1)}</td>
                    <td class="num${ours ? " best" : ""}">${fmtMs(native[n].ms["4K"])}</td>
                    <td class="num${ours ? " best" : ""}">${fmtMs(native[n].ms["RG3 lossy"])}</td>
                    <td class="num${ours ? " best" : ""}">${fmtMs(native[n].ms["4K lossy"])}</td>
                  </tr>
                `;
              }).join("")}
            </tbody>
          </table>
        </div>
      </div>
    `;
    container.innerHTML = `<div class="bench-panel">${renderBarChart(m.label, m.sub, chartRows, m.fmt, pills)}${natTable}</div>`;
    for (const b of container.querySelectorAll("[data-native-metric]")) {
      b.addEventListener("click", () => { activeNativeMetric = b.dataset.nativeMetric; renderBenchmarks(); });
    }
  } else {
    const grids = [
      { id: "wasm-ms", label: "Wasm (ms)", part: wasm, key: "ms", ids: fullIds, fmt: fmtMs },
      { id: "wasm-small", label: "Wasm /4 (ms)", part: wasm, key: "ms", ids: smallIds, fmt: fmtMs },
      { id: "wasm-slow", label: "Slow cores (ms)", part: wasm, key: "slow", ids: slowIds, fmt: fmtMs },
      { id: "wasm-used", label: "Wasm used (MB)", part: wasm, key: "used", ids: fullIds, fmt: fmtMB },
      { id: "wasm-res", label: "Wasm reserved (MB)", part: wasm, key: "reserved", ids: fullIds, fmt: fmtMB },
      { id: "native-ms", label: "Native (ms)", part: native, key: "ms", ids: fullIds, fmt: fmtMs },
      { id: "native-peak", label: "Native peak (MB)", part: native, key: "peak", ids: fullIds, fmt: fmtMB },
    ];
    const g = grids.find((x) => x.id === activeFrameGrid) || grids[0];
    const pills = grids.map((x) => `<button type="button" class="metric-pill${x.id === g.id ? " active" : ""}" data-grid="${x.id}">${x.label}</button>`).join("");
    const names = Object.keys(g.part).filter((n) => g.ids.some((i) => g.part[n][g.key][i] !== undefined));
    const bestPerCol = g.ids.map((id) => Math.min(...names.map((n) => g.part[n][g.key][id]).filter((v) => v !== undefined)));

    container.innerHTML = `
      <div class="bench-panel">
        <div class="table-card">
          <div class="chart-head">
            <h3>Per-Frame Breakdown — ${g.label}</h3>
            <div class="pill-bar">${pills}</div>
          </div>
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr><th class="left">Decoder</th>${g.ids.map((id) => `<th>${id}</th>`).join("")}</tr>
              </thead>
              <tbody>
                ${names.map((n) => `
                  <tr class="${DECODER_META[n].ours ? "ours" : ""}">
                    <td class="left">${DECODER_META[n].short}</td>
                    ${g.ids.map((id, idx) => {
                      const v = g.part[n][g.key][id];
                      const isBest = v !== undefined && g.fmt(v) === g.fmt(bestPerCol[idx]);
                      return `<td class="num${isBest ? " best" : ""}">${g.fmt(v)}</td>`;
                    }).join("")}
                  </tr>
                `).join("")}
              </tbody>
            </table>
          </div>
        </div>
        <div class="table-card">
          <div class="chart-head"><h3>Benchmark Frame Specifications</h3></div>
          <div class="table-wrap">
            <table class="data-table">
              <thead><tr><th class="left">Frame</th><th class="left">Dimensions</th><th class="left">Format</th><th>Coded size</th><th>Bits / sample</th></tr></thead>
              <tbody>
                ${frames.map((f) => `
                  <tr>
                    <td class="left"><strong>${f.id}</strong></td>
                    <td class="left mono">${f.size}</td>
                    <td class="left">${f.format}</td>
                    <td class="num">${f.codedMB.toFixed(2)} MB</td>
                    <td class="num">${f.bpp.toFixed(2)}</td>
                  </tr>
                `).join("")}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    `;
    for (const b of container.querySelectorAll("[data-grid]")) {
      b.addEventListener("click", () => { activeFrameGrid = b.dataset.grid; renderBenchmarks(); });
    }
  }
}

// =========================================================================
// Wire up UI interactions & boot
// =========================================================================
function setupInteractions() {
  // Fit vs 1:1
  $("btn-fit").addEventListener("click", () => {
    state.fitMode = true;
    $("btn-fit").classList.add("active");
    $("btn-native").classList.remove("active");
    $("main-canvas").classList.add("fit");
  });
  $("btn-native").addEventListener("click", () => {
    state.fitMode = false;
    $("btn-native").classList.add("active");
    $("btn-fit").classList.remove("active");
    $("main-canvas").classList.remove("fit");
  });

  // Window / Level controls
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

  // Canvas drag for interactive Window / Level (horizontal = window, vertical = level)
  let dragging = null;
  const stage = $("canvas-stage");
  stage.addEventListener("pointerdown", (e) => {
    if (!state.fullInfo || state.fullInfo.components !== 1) return;
    dragging = { x: e.clientX, y: e.clientY, w: state.wl.window, l: state.wl.level };
    stage.setPointerCapture(e.pointerId);
  });
  stage.addEventListener("pointermove", (e) => {
    if (dragging) {
      const span = Math.max(100, state.wl.max - state.wl.min);
      const scale = span / 320;
      state.wl.window = Math.max(1, dragging.w + (e.clientX - dragging.x) * scale);
      state.wl.level = dragging.l + (e.clientY - dragging.y) * scale;
      syncWLControls();
      rerenderAllCanvases();
      return;
    }
    // Pixel hover readout
    const canvas = $("main-canvas");
    const lvl = state.levels.find((l) => l.reduce === state.activeReduce);
    if (!lvl) return;
    const rect = canvas.getBoundingClientRect();
    if (e.clientX < rect.left || e.clientX >= rect.right || e.clientY < rect.top || e.clientY >= rect.bottom) return;
    const x = Math.min(lvl.width - 1, Math.max(0, Math.floor(((e.clientX - rect.left) / rect.width) * lvl.width)));
    const y = Math.min(lvl.height - 1, Math.max(0, Math.floor(((e.clientY - rect.top) / rect.height) * lvl.height)));
    const comps = lvl.frame.components;
    const idx = (y * lvl.width + x) * comps;
    if (comps === 1) {
      $("hud-pixel").textContent = `(${x}, ${y})  sample = ${lvl.frame.pixels[idx]}`;
    } else if (comps === 3) {
      $("hud-pixel").textContent = `(${x}, ${y})  RGB(${lvl.frame.pixels[idx]}, ${lvl.frame.pixels[idx + 1]}, ${lvl.frame.pixels[idx + 2]})`;
    } else {
      const vals = Array.from({ length: comps }, (_, c) => lvl.frame.pixels[idx + c]).join(", ");
      $("hud-pixel").textContent = `(${x}, ${y})  [${vals}]`;
    }
  });
  const endDrag = () => { dragging = null; };
  stage.addEventListener("pointerup", endDrag);
  stage.addEventListener("pointercancel", endDrag);

  // Actions
  $("btn-progressive").addEventListener("click", runProgressiveSimulation);
  $("btn-bench").addEventListener("click", runLiveBenchmark);

  // File picker & drag-and-drop
  const handleFiles = async (files) => {
    const file = files && files[0];
    if (!file) return;
    state.activeSampleId = null;
    for (const btn of $("sample-list").querySelectorAll(".sample-btn")) btn.classList.remove("active");
    const buf = new Uint8Array(await file.arrayBuffer());
    loadCodestream(buf, file.name);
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

  // Benchmark tabs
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

  // Load benchmarks in parallel with Wasm + sample manifest
  const benchPromise = fetch("benchmarks.json").then((r) => r.json()).then((d) => {
    benchData = d;
    renderBenchmarks();
  }).catch((e) => {
    $("bench-content").innerHTML = `<div class="error-banner">Could not load benchmarks.json: ${e.message}</div>`;
  });

  const t0 = performance.now();
  try {
    state.decoder = await createDecoder(fetch("htj2k.wasm"));
    const loadMs = (performance.now() - t0).toFixed(1);
    const pill = $("wasm-status");
    pill.textContent = `Wasm SIMD ready · loaded in ${loadMs} ms`;
    pill.classList.add("ready");
  } catch (e) {
    const pill = $("wasm-status");
    pill.textContent = "WebAssembly SIMD required";
    pill.classList.add("error");
    showError(`Failed to initialize htj2k.wasm (${e.message}). Requires a browser with WebAssembly SIMD (Chrome 91+, Firefox 89+, Safari 16.4+).`);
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
      btn.innerHTML = `<span>${s.label}</span><span class="s-size">${fmtBytes(s.bytes)}</span>`;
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
