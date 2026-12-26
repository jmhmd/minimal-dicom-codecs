// The page for session 1 of stack.mjs: how the wanted slice is asked for, and what an overview file of the whole stack adds.
import { createDecoder } from "/htj2k.mjs";

const way = new URLSearchParams(location.search).get("way"), N = 1000, now = () => performance.now(), sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
const tell = (what, about) => console.log(what, JSON.stringify(about ?? {}));
const kind = { "overview-starts": "starts", "overview-one": "one", "overview-eight": "eight", "overview-requests": "one" }[way];
const decoder = await createDecoder(fetch("/htj2k.wasm")), about = await (await fetch("/about")).json(), { head, units } = about.overview[kind] ?? { head: "" }, header = Uint8Array.from(atob(head), (c) => c.charCodeAt(0));
// As in an application that has been open for a while: the connection is there, and the engine has optimised the decoder.
const warm = new Uint8Array(await (await fetch("/lossless/0")).arrayBuffer()); for (let i = 0; i < 10; i++) for (const reduce of [0, 1, 2]) decoder.decode(warm, { reduce });

// Which slices are there, lossless or as a preview. `parts` keeps the bytes of lossless slices, to go on where a download stopped. `coded` holds what
// came with the overview; for 8 slices together that is the planes of their group.
const lossless = new Uint8Array(N), preview = new Uint8Array(N), parts = new Map(), running = new Map(), coded = new Array(N), groups = new Map(), visits = {};
let wanted = 600, start = 0, visit = {}, nearest = [], ready = !kind;

function join(chunks) { const all = new Uint8Array(chunks.reduce((a, c) => a + c.length, 0)); let at = 0; for (const c of chunks) { all.set(c, at); at += c.length; } return all; }
async function read(url, options, got) { const reader = (await fetch(url, options)).body.getReader(); for (;;) { const { value, done } = await reader.read(); if (done) return; got(value); } }

// Loads a lossless slice. While it is the wanted one, it is shown at every size that is complete.
async function load(i, urgent) {
  const stop = new AbortController(), me = { urgent, stop }, chunks = parts.get(i) ?? [], [quarter, half] = about.ends[i], size = about.size.lossless[i];
  let n = chunks.reduce((a, c) => a + c.length, 0); parts.set(i, chunks); running.set(i, me);
  const got = (c) => {
    chunks.push(c); n += c.length; if (i !== wanted || way === "whole") return;
    if (n >= quarter && visit.first === undefined) { decoder.decode(join(chunks), { reduce: 2 }); visit.first = now() - visit.at; }
    if (n >= half && n < size && visit.half === undefined) { decoder.decode(join(chunks), { reduce: 1 }); visit.half = now() - visit.at; }
  };
  const from = (a, b = "") => ({ signal: stop.signal, priority: urgent ? "high" : "low", headers: a || b ? { Range: `bytes=${a}-${b}` } : {} });
  try {
    if (urgent && way === "ranges" && n < quarter) { await read(`/lossless/${i}`, from(n, quarter - 1), got); preview[i] = 1; }
    await read(`/lossless/${i}`, from(n), got); if (n !== size) throw new Error(`slice ${i}: ${n} of ${size} bytes`);
    lossless[i] = 1; if (i === wanted) { decoder.decode(join(chunks)); visit.first ??= now() - visit.at; visit.lossless ??= now() - visit.at; }
  } catch (e) { if (e.name !== "AbortError") throw e; } finally { if (running.get(i) === me) running.delete(i); prefetch(); }
}
// In the background: six lossless slices at a time, the nearest first, as soon as the overview is complete.
function prefetch() { if (start && ready) while (running.size < 6) { const i = nearest.find((i) => !lossless[i] && !running.has(i)); if (i === undefined) return; load(i, false); } }

// The reader goes to slice i. With a name the reader stays there, and what is shown is timed.
function go(i, name) {
  wanted = i; nearest = Array.from({ length: N }, (_, k) => k).sort((a, b) => Math.abs(a - i) - Math.abs(b - i)); if (!name) return;
  visit = visits[name] = { at: now() }; if (lossless[i]) { visit.first = visit.lossless = 0; return; }
  if (kind && preview[i]) { const t = now(); picture(i); visit.first = now() - t; }
  const slow = running.get(i); if (slow && !slow.urgent) { slow.stop.abort(); running.delete(i); }  // the priority of a running request cannot change
  if (!running.has(i)) load(i, true);
  prefetch();
}

// A slice from the overview. The transform over 8 slices is undone for the whole group, which is kept.
function picture(i) {
  if (kind === "starts") return decoder.decode(coded[i], { reduce: 2 }).pixels;
  if (kind === "one") return decoder.decode(join([header, coded[i]])).pixels;
  const g = i >> 3, plane = (k) => decoder.decode(join([header, coded[8 * g + k]])).pixels;
  if (!groups.has(g)) {
    let slices = [Float32Array.from(plane(0))], next = 1;
    while (slices.length < 8) slices = slices.flatMap((mean) => {
      const difference = plane(next++), a = new Float32Array(mean.length), b = new Float32Array(mean.length);
      for (let k = 0; k < mean.length; k++) { a[k] = (mean[k] + difference[k]) * Math.SQRT1_2; b[k] = (mean[k] - difference[k]) * Math.SQRT1_2; }
      return [a, b];
    });
    groups.set(g, slices.map((s) => Int16Array.from(s)));
  }
  return groups.get(g)[i & 7];
}
async function loadOverview() {
  if (way === "overview-requests") {
    let next = 0; await Promise.all(Array.from({ length: 80 }, async () => { while (next < N) { const [i] = units[next++]; coded[i] = new Uint8Array(await (await fetch(`/one/${i}`, { priority: "low" })).arrayBuffer()); preview[i] = 1; } }));
  } else {
    let chunks = [], n = 0, u = 0;
    await read(`/overview/${kind}`, { priority: "low" }, (c) => {  // each picture can be used as soon as it is there
      chunks.push(c); n += c.length; if (u === units.length || n < units[u][1]) return;
      const all = join(chunks); let at = 0;
      for (; u < units.length && at + units[u][1] <= all.length; u++) {
        const [i, size] = units[u]; coded[i] = all.slice(at, at + size); at += size;
        if (kind !== "eight") preview[i] = 1; else if (i % 8 === 7) preview.fill(1, i - 7, i + 1);
      }
      chunks = [all.slice(at)]; n = all.length - at;
    });
  }
  visits.overview = now() - start; ready = true; prefetch();
}

const until = (ms) => sleep(ms - (now() - start)); tell("ready"); await sleep(300);
start = now(); go(600, "open"); if (kind) loadOverview();
await until(1000); let ticks = 0, right = 0, away = 0; visit = {};
for (const from = now(); now() - from < 2000; await sleep(16)) {
  const i = Math.round(600 + (300 * (now() - from)) / 2000), there = (k) => lossless[k] || preview[k]; if (i !== wanted) go(i);
  let d = 0; while (d < N && !there(wanted - d) && !there(wanted + d)) d++;
  ticks++; away += d; if (!d) right++;
}
go(900, "stop"); await until(3700); go(150, "jump"); await until(5900); tell("end");

const count = (l) => l.reduce((a, b) => a + b, 0), times = (v) => [v.first, v.half, v.lossless].map((x) => (x === undefined ? "–" : Math.round(x))).join(" / ");
const result = [`open ${times(visits.open)}`, `drag: right slice ${Math.round((100 * right) / ticks)}%, nearest ${(away / ticks).toFixed(1)} away`, `end of drag ${times(visits.stop)}`, `jump ${times(visits.jump)}`, `${count(lossless)} lossless slices`];
if (kind) {
  result.push(`${count(preview)} previews`, visits.overview ? `overview complete after ${Math.round(visits.overview)} ms` : "overview not complete");
  const there = Array.from(preview.keys()).filter((i) => preview[i]), t = now(); groups.clear(); for (const i of there) picture(i); result.push(`${((now() - t) / there.length).toFixed(3)} ms to decode a preview`);
}
tell("result", result);
