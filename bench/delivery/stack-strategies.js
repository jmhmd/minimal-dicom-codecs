// The page for session 2 of stack.mjs: in which order to download the slices of a stack, and how many at a time.
import { createDecoder } from "/htj2k.mjs";

const way = new URLSearchParams(location.search).get("way"), N = 1000, now = () => performance.now(), sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
const tell = (what, about) => console.log(what, JSON.stringify(about ?? {})), all = Array.from({ length: N }, (_, i) => i);
const decoder = await createDecoder(fetch("/htj2k.wasm")), { size } = await (await fetch("/about")).json();
for (const kind of ["small", "lossless"]) { const b = new Uint8Array(await (await fetch(`/${kind}/0`)).arrayBuffer()); for (let i = 0; i < 10; i++) decoder.decode(b); }  // warm

const pool = { "pool-6": 6, "pool-6-high": 6, "pool-32": 32 }[way], planned = way === "budget" || way.startsWith("scheduler"), small = way.startsWith("scheduler");
// What is there of each slice: 1 the small version, 2 the lossless one. Downloads that run, and what came of those that were cancelled.
const have = new Uint8Array(N), running = new Map(), stopped = new Map(), visits = {}, received = [];
let wanted = 600, speedOfReader = 0, start = 0, visit, rtt = Infinity, nearest = [], pumping = false, lastMove = 0, still;

// Two ways to download. Both hand over bytes as they come, can go on where they stopped, and can be cancelled.
function http(kind, i, from, got, urgent) {
  const stop = new AbortController();
  (async () => {
    const r = await fetch(`/${kind}/${i}`, { signal: stop.signal, priority: urgent ? "high" : "low", headers: from ? { Range: `bytes=${from}-` } : {} }), reader = r.body.getReader();
    for (;;) { const { value, done } = await reader.read(); if (done) return; got(value); }
  })().catch((e) => { if (e.name !== "AbortError") throw e; });
  return () => stop.abort();
}
let ws, last = 0; const listeners = new Map();
function socket(kind, i, from, got, urgent) {
  const id = ++last; listeners.set(id, got); ws.send(JSON.stringify({ get: id, kind, i, from, rank: urgent ? (kind === "small" ? 0 : 1) : 2 }));
  return () => { listeners.delete(id); ws.send(JSON.stringify({ drop: id })); };
}
if (way === "scheduler-ws") {
  ws = new WebSocket(`wss://${location.host}/`); ws.binaryType = "arraybuffer"; ws.onmessage = ({ data }) => listeners.get(new DataView(data).getUint32(0, true))?.(new Uint8Array(data, 4));
  await new Promise((ok) => (ws.onopen = ok));
}

function begin(kind, i, urgent = false) {
  const key = kind + i, old = stopped.get(key), f = { key, kind, i, urgent, size: size[kind][i], got: old?.got ?? 0, chunks: old?.chunks ?? [], at: now(), first: 0 }; stopped.delete(key); running.set(key, f);
  f.stop = (ws ? socket : http)(kind, i, f.got, (b) => {
    if (running.get(key) !== f) return;
    const t = now(), slot = Math.floor(t / 50); if (!f.first) { f.first = t; rtt = Math.min(rtt, t - f.at); }
    f.got += b.length; f.chunks.push(b); received[slot] = (received[slot] ?? 0) + b.length;
    if (f.got >= f.size) { running.delete(key); have[i] |= kind === "lossless" ? 2 : 1; if (i === wanted) show(f); }
    pump();
  }, urgent);
}
function cancel(f) { running.delete(f.key); f.stop(); if (f.got) stopped.set(f.key, f); }
function show(f) {
  const b = new Uint8Array(f.size); let at = 0; for (const c of f.chunks) { b.set(c, at); at += c.length; }
  if (decoder.decode(b).pixels.length !== 512 * 512) throw new Error("bad picture");
  visit.first ??= now() - visit.at; if (f.kind === "lossless") visit.lossless ??= now() - visit.at;
}
// Bytes per millisecond: the best 200 ms of the last three seconds.
function speed() { const k = Math.floor(now() / 50); let best = 0; for (let e = k; e > k - 60; e--) { let s = 0; for (let j = 0; j < 4; j++) s += received[e - j] ?? 0; best = Math.max(best, s / 200); } return best; }

// What to download next, the most useful first.
const missing = (kind, i) => i >= 0 && i < N && !(have[i] & 2) && !(kind === "small" && have[i]) && !running.has(kind + i);
const near = (l, at = wanted) => l.toSorted((a, b) => Math.abs(a - at) - Math.abs(b - at)), covers = [32, 16, 8].map((s) => all.filter((i) => i % s === 0));
const slowFor = (i, rate) => size.lossless[i] / (rate || 100) > 100;  // the lossless slice would take more than 0.1 s
function* order(rate) {
  if (!small) { yield ["lossless", wanted]; for (const i of near(all)) yield ["lossless", i]; return; }
  const v = speedOfReader, moving = Math.abs(v) > 5, ahead = v < 0 ? -1 : 1;
  if (moving) {  // what will be on the screen when it arrives, leaving out what the link cannot bring in time
    const step = Math.max(1, Math.ceil((Math.abs(v) * size.small[wanted] * 1.2) / (rate * 1000 || 1e5))), first = Math.round((wanted + (v * (Math.min(rtt, 500) + 20)) / 1000) / step) * step;
    for (let k = 0; k < 10; k++) yield ["small", first + ahead * k * step];
  } else {
    if (!have[wanted] && slowFor(wanted, rate)) yield ["small", wanted];
    yield ["lossless", wanted]; for (let d = 1; d <= 3; d++) { yield ["small", wanted + d]; yield ["small", wanted - d]; }
  }
  for (const c of covers) for (const i of near(c)) yield ["small", i];
  if (!moving) for (let d = 1; d <= 8; d++) { yield ["lossless", wanted + d * ahead]; yield ["lossless", wanted - d * ahead]; }
  for (const i of near(all)) yield ["small", i];
  if (!moving) for (const i of near(all)) yield ["lossless", i];
}
function pump() {
  if (pumping || !start) return; pumping = true;
  if (pool) while (running.size < pool) { const i = nearest.find((i) => missing("lossless", i)); if (i === undefined) break; begin("lossless", i); }
  if (planned) {  // as much as the link needs to stay busy for one round trip and 50 ms
    const rate = speed(), enough = Math.min(4e6, Math.max(32768, rate * (Math.min(rtt, 500) + 50))); let left = 0; for (const f of running.values()) left += f.size - f.got;
    if (left < enough && running.size < 90) for (const [kind, i] of order(rate)) { if (!missing(kind, i)) continue; begin(kind, i, i === wanted); left += size[kind][i]; if (left >= enough || running.size >= 90) break; }
  }
  pumping = false;
}

// The reader goes to slice i. With a name the reader stays there, and what is shown is timed.
function go(i, name) {
  const t = now(), passed = t - lastMove; speedOfReader = !name && passed < 200 ? 0.7 * speedOfReader + (0.3 * (i - wanted) * 1000) / Math.max(passed, 8) : 0;
  if (name) visit = visits[name] = { at: t };
  lastMove = t; wanted = i; nearest = all.toSorted((a, b) => Math.abs(a - i) - Math.abs(b - i) || b - a);
  if (planned) { for (const f of [...running.values()]) if (f.kind === "lossless" && f.i !== i && f.size - f.got > 8192) cancel(f); clearTimeout(still); still = setTimeout(() => { speedOfReader = 0; pump(); }, 80); }
  if (way === "pool-6-high" && name && !(have[i] & 2)) { const f = running.get("lossless" + i); if (f && !f.urgent) cancel(f); if (!running.has("lossless" + i)) begin("lossless", i, true); }
  if (have[i]) { visit.first ??= 0; if (have[i] & 2) visit.lossless ??= 0; } else if (small && name && slowFor(i, speed()) && missing("small", i)) begin("small", i, true);
  pump();
}

const until = (ms) => sleep(ms - (now() - start)); tell("ready"); await sleep(300);
start = now(); go(600, "open"); if (way.startsWith("all")) for (const i of way === "all-in-order" ? all : nearest) if (!running.has("lossless" + i)) begin("lossless", i);
await until(2000); go(150, "jump"); await until(4000); let ticks = 0, right = 0, away = 0; visit = {};
for (const from = now(); now() - from < 2000; await sleep(16)) {
  const i = Math.round(150 + (300 * (now() - from)) / 2000); if (i !== wanted) go(i);
  let d = 0; while (d < N && !have[wanted - d] && !have[wanted + d]) d++;
  ticks++; away += d; if (!d) right++;
}
go(450, "stop"); await until(9000); go(900, "far"); await until(12000); tell("end");

const count = (bit) => have.reduce((a, x) => a + (x & bit ? 1 : 0), 0), times = (v) => [v.first, v.lossless].map((x) => (x === undefined ? "–" : Math.round(x))).join(" / ");
tell("result", [`open ${times(visits.open)}`, `jump ${times(visits.jump)}`, `drag: right slice ${Math.round((100 * right) / ticks)}%, nearest ${(away / ticks).toFixed(1)} away`, `end of drag ${times(visits.stop)}`, `second jump ${times(visits.far)}`,
  `${count(2)} lossless slices`, ...(small ? [`${count(1)} small ones`] : [])]);
