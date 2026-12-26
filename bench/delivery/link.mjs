// A simulated link for the browser tests: an HTTP/2 server behind a given round trip and bandwidth, all in one process, so that no buffer of the
// system sits in between. All connections share the link. Each starts with a window of ten packets, which grows with what was acknowledged, as in TCP.
// No packets are lost. The machine must keep up: a link of 100 Mbit/s only gave about 50 on an M2.
//   node bench/delivery/link.mjs     compares the link with what its two numbers promise
import { readFileSync } from "node:fs";
import http2 from "node:http2";
import net from "node:net";
import { join } from "node:path";
import { Duplex } from "node:stream";
import { fileURLToPath } from "node:url";
import { WORK } from "./common.mjs";

const now = () => performance.now();

/** Round trip in ms, and bandwidth. While `on` is false, everything passes at once. `bytes` counts what the server sent, `rate` is in bytes per ms. */
export class Link { constructor(rtt, mbps) { Object.assign(this, { rtt, rate: (mbps * 1e6) / 8000, on: false, free: 0, bytes: 0 }); } }

/** Calls `f` with things in the order they came, each when it is due. */
export class Fifo {
  constructor(f) { this.queue = []; this.f = f; this.timer = null; }
  add(x, due) { this.queue.push([x, due]); this.arm(); }
  arm() {
    if (this.timer || !this.queue.length) return;
    this.timer = setTimeout(() => {
      this.timer = null; const n = now() + 0.3;
      while (this.queue.length && this.queue[0][1] <= n) this.f(this.queue.shift()[0]);
      this.arm();
    }, Math.max(0, this.queue[0][1] - now()));
  }
}

// The server's end of one connection.
class End extends Duplex {
  constructor(socket, link) {
    super({ highWaterMark: 16384 });
    Object.assign(this, { socket, link, allowed: 14600, flying: 0, waiting: [], busy: false }); socket.setNoDelay(true);
    this.up = new Fifo((d) => this.push(d));
    this.down = new Fifo((d) => { if (!socket.destroyed) socket.write(d); });
    this.acknowledged = new Fifo((n) => { this.flying -= n; this.grow(n); this.send(); });
    this.sent = new Fifo((head) => { this.busy = false; if (head.at >= head.chunk.length) { this.waiting.shift(); head.done(); } this.send(); });
    socket.on("data", (d) => this.up.add(d, now() + (link.on ? link.rtt / 2 : 0))); socket.on("end", () => this.push(null));
    socket.on("error", () => this.destroy()); socket.on("close", () => this.destroy());
  }
  _read() {}
  grow(n) { const { rtt, rate } = this.link; this.allowed = Math.min(this.allowed + n, 4 * rtt * rate + 65536); }
  _write(chunk, _, done) {
    const { link, socket } = this;
    if (link.on || this.waiting.length || this.down.queue.length) { this.waiting.push({ chunk, at: 0, done }); this.send(); return; }
    link.bytes += chunk.length; this.grow(chunk.length); if (socket.destroyed) done(); else socket.write(chunk, () => done());
  }
  _final(done) { this.socket.end(); done(); }
  send() {
    const head = this.waiting[0], { link } = this; if (this.busy || !head) return;
    const part = head.chunk.subarray(head.at, head.at + 4380); if (link.on && this.flying && this.flying + part.length > this.allowed) return;
    this.busy = true; this.flying += part.length; link.bytes += part.length; head.at += part.length;
    link.free = Math.max(link.free, now()) + (link.on ? part.length / link.rate : 0);
    const half = link.on ? link.rtt / 2 : 0;
    // The next part may queue 12 ms early. Timers fire late, and the link would stand idle for that long.
    this.sent.add(head, link.on ? link.free - 12 : 0); this.down.add(part, link.free + half); this.acknowledged.add(part.length, link.free + 2 * half);
  }
}

/** Starts the server. `upgrade` gets the requests for a WebSocket. */
export async function serve(link, handler, { streams = 1000, upgrade } = {}) {
  const [key, cert] = ["key.pem", "cert.pem"].map((f) => readFileSync(join(WORK, f)));
  const server = http2.createSecureServer({ key, cert, allowHTTP1: true, maxSessionMemory: 1000, settings: { maxConcurrentStreams: streams } }, handler);
  for (const e of ["sessionError", "tlsClientError"]) server.on(e, (x) => process.env.DEBUG && console.log(`${e}: ${x.message}`));
  if (upgrade) server.on("upgrade", upgrade);
  const front = net.createServer((s) => server.emit("connection", new End(s, link))); await new Promise((ok) => front.listen(0, "127.0.0.1", ok));
  return { port: front.address().port, close: () => front.close() };
}

// Node would hand over whole answers at once. Here those of one connection leave in pieces of 8 KB, the most urgent answer first, by the priority that
// the browser asks for (RFC 9218), as Cloudflare does it. FAIR=1 ignores the priorities: then all answers take turns.
const sessions = new WeakMap();
export function answer(request, response, bytes) {
  const { stream } = response, urgency = process.env.FAIR ? 3 : +(request.headers.priority?.match(/u=(\d)/)?.[1] ?? 3);
  if (!stream) return void response.end(bytes);
  if (!stream.session || stream.destroyed) return;
  let s = sessions.get(stream.session); if (!s) sessions.set(stream.session, (s = { jobs: [], busy: false }));
  s.jobs.push({ stream, response, bytes, at: 0, urgency });
  if (!s.busy) work(s);
}
async function work(s) {
  s.busy = true;
  for (;;) {
    s.jobs = s.jobs.filter((j) => !j.stream.destroyed && !j.stream.closed); if (!s.jobs.length) break;
    const first = Math.min(...s.jobs.map((j) => j.urgency)), [job] = s.jobs.splice(s.jobs.findIndex((j) => j.urgency === first), 1);
    const part = job.bytes.subarray(job.at, job.at + 8192); job.at += part.length;
    await new Promise((ok) => {
      const over = () => { clearTimeout(timer); job.stream.off("close", over); ok(); }, timer = setTimeout(over, 4000);
      job.stream.once("close", over); job.response.write(part, over);
    });
    if (job.at >= job.bytes.length) job.response.end(); else s.jobs.push(job);
  }
  s.busy = false;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const [rtt, mbps, bytes] of [[50, 10, 1e6], [150, 1.6, 2e5]]) {
    const link = new Link(rtt, mbps), server = await serve(link, (q, r) => r.end(Buffer.alloc(+q.url.slice(1), 1)));
    const client = http2.connect(`https://127.0.0.1:${server.port}`, { rejectUnauthorized: false, settings: { initialWindowSize: 1 << 24 } });
    await new Promise((ok) => client.on("connect", ok)); client.setLocalWindowSize(1 << 24);
    const get = (n) => new Promise((ok, no) => { const t = now(), q = client.request({ ":path": `/${n}` }); let sum = 0; q.on("data", (d) => (sum += d.length)); q.on("end", () => (sum === n ? ok(now() - t) : no(new Error(`${sum} of ${n} bytes`)))); q.end(); });
    await get(100); link.on = true;
    console.log(`${rtt} ms, ${mbps} Mbit/s: 100 bytes take ${(await get(100)).toFixed(0)} ms, ${bytes / 1000} KB ${(await get(bytes)).toFixed(0)} ms; at best ${rtt} and ${(rtt + bytes / link.rate).toFixed(0)}`);
    client.close(); server.close();
  }
  process.exit(0);
}
