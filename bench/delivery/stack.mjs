// A reader's session on a stack of 1,000 CT slices, in Chrome, over a simulated link, with the slices loaded in one of several ways.
//   node bench/delivery/stack.mjs RTT MBPS WAY...     for example 50 10 stream overview-one
// The ways run side by side, each in a Chrome of its own behind a link of its own. More than three at a time get in each other's way.
//
// Session 1 (stack-overview.js): opens #600, drags to #900 from second 1 to 3, jumps to #150 at 3.7 s, ends at 5.9 s. Priorities are in use everywhere.
//   whole               the wanted slice in one request, shown when it is complete
//   ranges              the wanted slice as a range up to quarter size, then the rest
//   stream              the wanted slice in one request, shown at every size that is complete
//   overview-starts     `stream`, and a file with the quarter-size starts of all lossless slices
//   overview-one        `stream`, and a file with quarter-size lossy slices
//   overview-eight      `stream`, and a file with the same, 8 neighbours coded together
//   overview-requests   `overview-one`, with a request for each slice instead of one file
// Session 2 (stack-strategies.js): opens #600, jumps to #150 at 2 s, drags to #450 from second 4 to 6, jumps to #900 at 9 s, ends at 12 s.
//   all-in-order        every slice at once
//   all-nearest         the same, the nearest first
//   pool-6, pool-32     so many slices at a time, the nearest first
//   pool-6-high         pool-6, but the wanted slice at once and at high priority
//   budget              the wanted slice first, then the nearest, just as much as keeps the link busy
//   scheduler           `budget`, with small versions (9 KB) of the wanted slice and of the stack before the lossless slices
//   scheduler-ws        the same over a WebSocket
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { chrome } from "./chrome.mjs";
import { DECODER, HERE, WORK, pad } from "./common.mjs";
import { Link, answer, serve } from "./link.mjs";

const SESSIONS = { overview: ["whole", "ranges", "stream", "overview-starts", "overview-one", "overview-eight", "overview-requests"], strategies: ["all-in-order", "all-nearest", "pool-6", "pool-32", "pool-6-high", "budget", "scheduler", "scheduler-ws"] };
const [rtt, mbps, ...ways] = process.argv.slice(2), session = (way) => Object.keys(SESSIONS).find((s) => SESSIONS[s].includes(way));
if (!ways.length || !ways.every(session)) { console.log(`node bench/delivery/stack.mjs RTT MBPS WAY...\nways: ${Object.values(SESSIONS).flat().join(", ")}`); process.exit(1); }

// The chest CT back and forth, so that neighbours in the stack are neighbours in the patient.
const N = 1000, CT = 239, GROUPS = 29, turn = (i, n) => { const k = i % (2 * n); return k < n ? k : 2 * n - 1 - k; };
const read = (kind) => { const all = Array.from({ length: CT }, (_, i) => readFileSync(join(WORK, `coded/${kind}/${pad(i)}.j2c`))); return (i) => all[turn(i, CT)]; };
const file = JSON.parse(readFileSync(join(WORK, "coded/overview.json"))), bytes = (l) => l.map((x) => Buffer.from(x, "base64")), one = bytes(file.one.body), eight = bytes(file.eight.body);
const slices = { lossless: read("lossless"), small: read("small"), one: (i) => one[turn(i, CT)] };
// Overview files start with every 32nd slice or group, and fill the gaps later.
const cover = (n) => { const order = new Set(); for (let step = 32; step; step >>= 1) for (let i = 0; i < n; i += step) order.add(i); return [...order]; };
const units = {
  starts: cover(N).map((i) => [i, slices.lossless(i).subarray(0, file.starts[turn(i, CT)][0])]), one: cover(N).map((i) => [i, slices.one(i)]),
  eight: cover(N / 8).flatMap((g) => [0, 1, 2, 3, 4, 5, 6, 7].map((k) => [8 * g + k, eight[8 * turn(g, GROUPS) + k]])),
};
const overviews = Object.fromEntries(Object.entries(units).map(([k, l]) => [k, Buffer.concat(l.map(([, b]) => b))])), all = Array.from({ length: N }, (_, i) => i);
// What a page must know before: the sizes of all files, where quarter and half size end, and what an overview file holds in which order.
const about = {
  size: { lossless: all.map((i) => slices.lossless(i).length), small: all.map((i) => slices.small(i).length) }, ends: all.map((i) => file.starts[turn(i, CT)]),
  overview: Object.fromEntries(Object.entries(units).map(([k, l]) => [k, { head: file[k].head ?? "", units: l.map(([i, b]) => [i, b.length]) }])),
};

const js = "text/javascript", html = (page) => [Buffer.from(`<!doctype html><meta charset=utf8><title>${page}</title><script type=module src=/${page}.js></script>`), "text/html"];
const files = {
  "/htj2k.mjs": [readFileSync(DECODER.js), js], "/htj2k.wasm": [readFileSync(DECODER.wasm), "application/wasm"], "/about": [Buffer.from(JSON.stringify(about)), "application/json"],
  ...Object.fromEntries(Object.keys(SESSIONS).flatMap((s) => [[`/${s}`, html(s)], [`/${s}.js`, [readFileSync(join(HERE, `stack-${s}.js`)), js]]])),
};
function handle(q, r) {
  for (const x of [q, r]) x.on("error", () => {});
  const path = q.url.split("?")[0], m = path.match(/^\/(lossless|small|one|overview)\/(\w+)$/);
  if (files[path]) return void r.writeHead(200, { "content-type": files[path][1], "content-length": files[path][0].length, "cache-control": "no-store" }).end(files[path][0]);
  if (!m) return void r.writeHead(404).end();
  const whole = m[1] === "overview" ? overviews[m[2]] : slices[m[1]](+m[2]), range = q.headers.range?.match(/bytes=(\d+)-(\d*)/), from = +(range?.[1] ?? 0), part = whole.subarray(from, range?.[2] ? +range[2] + 1 : undefined);
  r.writeHead(range ? 206 : 200, { "content-type": "application/octet-stream", "content-length": part.length, "cache-control": "no-store", ...(range && { "content-range": `bytes ${from}-${from + part.length - 1}/${whole.length}` }) });
  answer(q, r, part);
}

// The same over a WebSocket: pieces of 8 KB, each with the number of its request in front, the lowest rank first. A request can be dropped.
const { WebSocketServer } = createRequire(join(WORK, "npm/"))("ws");
function talk(ws) {
  const queue = []; let busy = false;
  const work = async () => {
    if (busy) return; busy = true;
    while (queue.length) {
      const x = queue[0], part = x.bytes.subarray(x.at, x.at + 8192), id = Buffer.alloc(4); id.writeUInt32LE(x.id); x.at += part.length;
      if (x.at >= x.bytes.length) queue.splice(queue.indexOf(x), 1);
      await new Promise((ok) => ws.send(Buffer.concat([id, part]), ok));
    }
    busy = false;
  };
  ws.on("error", () => {});
  ws.on("message", (data) => {
    const m = JSON.parse(data);
    if (m.get) { let k = queue.length; while (k && queue[k - 1].rank > m.rank) k--; queue.splice(k, 0, { id: m.get, bytes: slices[m.kind](m.i), at: m.from, rank: m.rank }); }
    else { const k = queue.findIndex((x) => x.id === m.drop); if (k >= 0) queue.splice(k, 1); }
    work();
  });
}

async function run(way) {
  const link = new Link(+rtt, +mbps), sockets = new WebSocketServer({ noServer: true, perMessageDeflate: false }); sockets.on("connection", talk);
  const server = await serve(link, handle, { streams: 100, upgrade: (q, s, head) => sockets.handleUpgrade(q, s, head, (ws) => sockets.emit("connection", ws)) });
  let done, on, used; const finished = new Promise((ok) => (done = ok));
  const page = await chrome({
    args: ["--ignore-certificate-errors"], failed: (text) => done(`failed: ${text}`),
    said(what, text) {
      if (what === "ready") { link.on = true; link.bytes = 0; on = performance.now(); }
      else if (what === "end") used = link.bytes / (link.rate * (performance.now() - on));
      else if (what === "result") done([...JSON.parse(text), `link used ${Math.round(100 * used)}%`].join(" | "));
      else console.log(way, what, text ?? "");
    },
  });
  const timer = setTimeout(() => done("no answer in time"), 25000);
  await page.open(`https://127.0.0.1:${server.port}/${session(way)}?way=${way}`);
  console.log(way.padEnd(17), await finished);
  clearTimeout(timer); await page.close(); server.close();
}
console.log(`${mbps} Mbit/s, ${rtt} ms. Times in ms until the first picture / ${ways.some((w) => session(w) === "overview") ? "half size / " : ""}the lossless slice`);
await Promise.all(ways.map(run)); process.exit(0);
