// What the browser tests in this folder share: where files are, and a Chrome that runs one of the pages here.
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chrome } from "../delivery/chrome.mjs";
import { answer, Link, serve } from "../delivery/link.mjs";

const HERE = dirname(fileURLToPath(import.meta.url)), ROOT = join(HERE, "../..");
const WORK = join(ROOT, "build/pathology");
const DECODER = {
  "/htj2k.mjs": join(ROOT, "web/htj2k.mjs"), "/htj2k.wasm": join(ROOT, "build/dist/htj2k.wasm"), "/jxl.mjs": join(ROOT, "web/jxl.mjs"), "/jxl.wasm": join(ROOT, "build/dist/jxl.wasm"),
  "/page.js": join(ROOT, "bench/jxl/page.js"), "/measure.mjs": join(ROOT, "bench/jxl/measure.mjs"),
};
const FOLDERS = { npm: join(WORK, "npm/node_modules"), openhtj2k: join(ROOT, "build/rivals/ohtj2k-web/html"), rivals: join(ROOT, "build/rivals/wasm"), jxl: join(ROOT, "build/jxl") };
const type = (url) => (url === "/" ? "text/html" : /\.m?js$/.test(url) ? "text/javascript" : url.endsWith(".wasm") ? "application/wasm" : "application/octet-stream");

function read(url, page) {
  if (url === "/") return Buffer.from(`<!doctype html><script type=module src=/${page}></script>`);
  if (url.startsWith("/list/")) return Buffer.from(JSON.stringify(readdirSync(join(WORK, url.slice(6))).sort()));
  const [, first, ...rest] = url.split("/");
  return readFileSync(DECODER[url] ?? (FOLDERS[first] ? join(FOLDERS[first], ...rest) : url.endsWith(".js") ? join(HERE, url) : join(WORK, url)));
}

/** Prints what the page writes to its console, until it writes "done". With a link, the page switches it on and off through /link/on and /link/off. */
export async function run(page, query = "", link = new Link(1, 1000), limited = false) {
  const files = new Map(); let over, failed = false; const done = new Promise((ok) => (over = ok));
  const fail = (e) => { console.log("failed:", e); failed = true; over(); };
  const server = await serve(link, (request, response) => {
    const url = request.url.split("?")[0];
    if (url === "/link/on" || url === "/link/off") { response.writeHead(200); response.end(() => (link.on = limited && url === "/link/on")); return; }
    try {
      if (!files.has(url)) files.set(url, read(url, page));
      response.writeHead(200, { "content-type": type(url), "cache-control": "no-store", "content-length": files.get(url).length }); answer(request, response, files.get(url));
    } catch { response.writeHead(404); response.end(); }
  });
  const browser = await chrome({ args: ["--ignore-certificate-errors"], failed: fail, said: (...a) => (a[0] === "done" ? over() : console.log(...a)) });
  await browser.open(`https://127.0.0.1:${server.port}/?${query}`);
  await Promise.race([done, new Promise((ok) => setTimeout(ok, 240000)).then(() => fail("not finished after 4 minutes"))]);
  await browser.close(); process.exit(failed ? 1 : 0);
}
export { Link };
