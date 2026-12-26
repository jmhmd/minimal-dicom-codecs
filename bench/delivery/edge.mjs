// Do fetch priorities matter on Cloudflare's real edge? Chrome downloads public files of cdnjs.cloudflare.com through a relay on this machine, which
// limits the rate and adds 40 ms. COUNT downloads run in the background. After 2.5 s one more starts, the wanted one, with 118 KB.
//   node bench/delivery/edge.mjs h3|h2 MBPS COUNT BACKGROUND:WANTED...     priorities as for fetch, for example h3 10 40 low:high auto:auto low:low
import { spawn } from "node:child_process";
import dgram from "node:dgram";
import dns from "node:dns/promises";
import { createServer } from "node:http";
import { join } from "node:path";
import { chrome } from "./chrome.mjs";
import { HERE } from "./common.mjs";
import { Fifo } from "./link.mjs";

const [protocol, mbps, count, ...cases] = process.argv.slice(2), HOST = "cdnjs.cloudflare.com", DELAY = 20, ROOM = 96 * 1024;  // a queue of 96 KB, as in a router
if (!["h3", "h2"].includes(protocol) || !cases.length) { console.log("node bench/delivery/edge.mjs h3|h2 MBPS COUNT BACKGROUND:WANTED..."); process.exit(1); }
const { address: ip } = await dns.lookup(HOST, { family: 4 }), rate = (+mbps * 1e6) / 8000, now = () => performance.now(), wait = (ms) => new Promise((ok) => setTimeout(ok, ms));

// Passes packets of HTTP/3 on, and drops those that find the queue full. For HTTP/2, which is TCP, see tcprelay.py.
async function relay() {
  let free = 0; const front = dgram.createSocket("udp4"), clients = new Map();
  front.on("message", (packet, { port }) => {
    let up = clients.get(port);
    if (!up) {
      const back = dgram.createSocket("udp4"), down = new Fifo((x) => front.send(x, port, "127.0.0.1")); clients.set(port, (up = new Fifo((x) => back.send(x, 443, ip)))); up.back = back;
      back.on("error", () => {}); back.on("message", (x) => { if (Math.max(0, free - now()) * rate > ROOM) return; free = Math.max(free, now()) + x.length / rate; down.add(x, free + DELAY); });
    }
    up.add(packet, now() + DELAY);
  });
  await new Promise((ok) => front.bind(0, "127.0.0.1", ok));
  return { port: front.address().port, close() { front.close(); for (const { back } of clients.values()) back.close(); } };
}
async function relayTCP() {
  const it = spawn("python3", ["-I", join(HERE, "tcprelay.py"), ip, mbps], { stdio: ["ignore", "pipe", "inherit"] }), stop = () => it.kill(); process.on("exit", stop);
  return { port: +(await new Promise((ok) => it.stdout.once("data", (d) => ok(String(d))))), close: stop };
}

// This runs in the page.
async function measure(lib, count, background, wanted) {
  const now = () => performance.now(), stop = new AbortController(), files = []; let begun = 0, done = 0, refused = 0;
  for (const name of ["three.js", "three.min.js"]) for (let v = 127; v > 60; v--) files.push(`r${v}/${name}`);
  await fetch(`${lib}r60/three.min.js`, { method: "HEAD" }); const t = now(); await fetch(`${lib}r60/three.min.js`, { method: "HEAD" }); const rtt = now() - t;
  for (const f of files.slice(0, count)) fetch(lib + f, { priority: background, signal: stop.signal }).then(async (r) => { if (!r.ok) { refused++; return; } begun++; await r.arrayBuffer(); done++; }).catch(() => {});
  await new Promise((ok) => setTimeout(ok, 2500)); const before = `${begun} of ${count} in the background had begun and ${done} were complete${refused ? `, ${refused} refused` : ""}`;
  const url = `${lib}r128/three.min.js`, start = now(), r = await fetch(url, { priority: wanted }), first = now() - start; await r.arrayBuffer(); const all = now() - start; stop.abort();
  const { nextHopProtocol, encodedBodySize } = performance.getEntriesByName(url)[0];
  return `${nextHopProtocol}: first byte after ${first.toFixed(0)} ms, all ${(encodedBodySize / 1024).toFixed(0)} KB after ${all.toFixed(0)} ms; ${before}; round trip ${rtt.toFixed(0)} ms`;
}

const blank = createServer((_, r) => r.writeHead(200, { "content-type": "text/html" }).end("<!doctype html><title>t</title>")); await new Promise((ok) => blank.listen(0, "127.0.0.1", ok));
for (const name of cases) {
  const [background, wanted] = name.split(":"), via = await (protocol === "h2" ? relayTCP() : relay());
  const page = await chrome({
    args: [...(protocol === "h2" ? ["--disable-quic"] : ["--enable-quic", `--origin-to-force-quic-on=${HOST}:443`]), "--disable-features=LocalNetworkAccessChecks", `--host-resolver-rules=MAP ${HOST}:443 127.0.0.1:${via.port}`],
    seen: (m) => { if (m.method === "Network.loadingFailed" && !m.params.canceled && m.params.errorText !== "net::ERR_ABORTED") console.log("failed:", m.params.errorText); },
  });
  await page.call("Network.enable"); await page.open(`http://127.0.0.1:${blank.address().port}/`); await wait(500);
  const call = `(${measure})(${JSON.stringify(`https://${HOST}/ajax/libs/three.js/`)}, ${+count}, ${JSON.stringify(background)}, ${JSON.stringify(wanted)})`;
  const r = await Promise.race([page.call("Runtime.evaluate", { expression: call, awaitPromise: true, returnByValue: true }), wait(14000)]);
  console.log(`background ${background}, wanted ${wanted}, ${mbps} Mbit/s, ${r ? (r.exceptionDetails?.exception?.description ?? r.result?.value) : "no answer in 14 s"}`);
  await page.close(); via.close();
}
process.exit(0);
