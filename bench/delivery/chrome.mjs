// Opens a page in a Chrome of its own, without a window, and hands over what the page writes to its console.
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const CHROME = process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const running = new Map(), wait = (ms) => new Promise((ok) => setTimeout(ok, ms)), tidy = (dir) => rmSync(dir, { recursive: true, force: true, maxRetries: 8, retryDelay: 100 });
// Nothing stays behind, however this ends.
process.on("exit", () => { for (const [it, profile] of running) { it.kill("SIGKILL"); try { tidy(profile); } catch {} } });
for (const s of ["SIGINT", "SIGTERM"]) process.on(s, () => process.exit(1));

/** `said` gets the arguments of every console call, `failed` the text of an error that the page did not catch, `seen` every other event. */
export async function chrome({ said = () => {}, failed = console.log, seen = () => {}, size = "400,300", args = [] } = {}) {
  const profile = mkdtempSync(join(tmpdir(), "delivery-chrome-")), file = join(profile, "DevToolsActivePort");
  const it = spawn(CHROME, ["--headless=new", `--user-data-dir=${profile}`, "--remote-debugging-port=0", "--no-first-run", "--no-default-browser-check", "--disable-background-networking",
    "--disable-sync", "--disable-component-update", `--window-size=${size}`, ...args, "about:blank"], { stdio: "ignore" });
  running.set(it, profile); const gone = new Promise((ok) => it.once("exit", ok));
  while (!existsSync(file) || !readFileSync(file, "utf8").includes("\n")) await wait(50);
  const pages = await (await fetch(`http://127.0.0.1:${readFileSync(file, "utf8").split("\n")[0]}/json`)).json();
  const ws = new WebSocket(pages.find((p) => p.type === "page").webSocketDebuggerUrl), calls = new Map(); let id = 0;
  await new Promise((ok) => (ws.onopen = ok));
  ws.onmessage = ({ data }) => {
    const m = JSON.parse(data);
    if (m.id) { calls.get(m.id)?.(m.result ?? m); calls.delete(m.id); }
    else if (m.method === "Runtime.consoleAPICalled") said(...m.params.args.map((a) => a.value));
    else if (m.method === "Runtime.exceptionThrown") failed((m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text).slice(0, 400));
    else seen(m);
  };
  const call = (method, params = {}) => new Promise((ok) => { calls.set(++id, ok); ws.send(JSON.stringify({ id, method, params })); });
  await call("Runtime.enable"); await call("Page.enable");
  return {
    call, open: (url) => call("Page.navigate", { url }),
    async close() { ws.close(); it.kill(); await Promise.race([gone, wait(3000)]); it.kill("SIGKILL"); await wait(300); running.delete(it); tidy(profile); },
  };
}
