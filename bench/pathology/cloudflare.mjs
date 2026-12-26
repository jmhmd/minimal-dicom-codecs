// Packing JPEG tiles and converting JPEG 2000 ones in workerd, the runtime of Cloudflare's Workers: tiles that jpeg.py and convert.py have saved.
import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { fileURLToPath } from "node:url";

const WORK = fileURLToPath(new URL("../../build/pathology", import.meta.url)), NPM = "npm/node_modules", LIBJXL = `${NPM}/@cornerstonejs/codec-libjxl/dist/jpegxlwasm_`, wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
const modules = { "worker.js": "../../bench/pathology/cloudflare-worker.js", "convert.mjs": "openhtj2k/convert.mjs", "convert.wasm": "openhtj2k/convert.wasm" };
for (const part of ["encode", "decode"]) for (const end of ["js", "wasm"]) modules[`${part}.${end}`] = `${LIBJXL}${part}.${end}`;
for (const file of ["jpeg.workerd.mjs", "jpeg.precompiled.mjs", "wasm-modules.mjs", "unified.wasm", "general.wasm", "jpeg.wasm", "kernels.wasm"]) modules[`jpegxl/${file}`] = `${NPM}/jpegxl/dist/${file}`;

const port = await new Promise((ok) => { const s = createServer().listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => ok(port)); }); });
writeFileSync(`${WORK}/cloudflare.capnp`, `using Workerd = import "/workerd/workerd.capnp";
const config :Workerd.Config = (
  services = [(name = "main", worker = .test), (name = "files", disk = (path = "${WORK}"))],
  sockets = [(name = "http", address = "127.0.0.1:${port}", http = (), service = "main")]
);
const test :Workerd.Worker = (
  modules = [${Object.entries(modules).map(([name, file]) => `(name = "${name}", ${name.endsWith("wasm") ? "wasm" : "esModule"} = embed "${file}")`).join(", ")}],
  bindings = [(name = "FILES", service = "files")],
  compatibilityDate = "2026-12-01"
);
`);
const workerd = spawn(`${WORK}/${NPM}/@cloudflare/workerd-${process.platform}-${process.arch === "x64" ? 64 : process.arch}/bin/workerd`, ["serve", `${WORK}/cloudflare.capnp`], { stdio: ["ignore", "inherit", "inherit"] });
process.on("exit", () => workerd.kill()); workerd.on("exit", () => process.exit(1));
let answer; while (!answer) try { answer = await fetch(`http://127.0.0.1:${port}/`); } catch { await wait(50); }
const said = await answer.text(); console.log(said); process.exit(answer.ok && !/[1-9]\d* WRONG/.test(said) ? 0 : 1);
