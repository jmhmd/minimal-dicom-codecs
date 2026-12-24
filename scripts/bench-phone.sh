#!/bin/sh
# Puts the whole-frame benchmark into one web page and serves it, so that a phone in the same network can run it.
#   bench-phone.sh [FILE...]    PORT=8017 by default; PORT=0 only writes build/phone/index.html
set -e
cd "$(dirname "$0")/.."
M=.tools/refs/openjphjs/test/fixtures/j2c; [ $# -gt 0 ] || set -- $M/CT1.j2c $M/MR1.j2c $M/US1.j2c $M/RG3.j2c build/lossy/US1_lossy.j2c build/lossy/RG3_lossy.j2c
mkdir -p build/phone
{ cat <<'HTML'
<!DOCTYPE html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>HTJ2K decoder benchmark</title>
<style>
  body { font: 16px/1.5 system-ui, sans-serif; margin: 1.5rem; color-scheme: light dark; }
  pre { font: 11px/1.6 ui-monospace, Menlo, monospace; overflow-x: auto; }
</style>
<h1>HTJ2K decoder benchmark</h1>
<p>Milliseconds per frame, this decoder against OpenJPH. Keep the page in front and the screen on until it says that it is done.</p>
<pre id="out"></pre>
<p id="state">Running&hellip;</p>
<script id="code" type="text/plain">
const readFileSync = (f) => { const b = Uint8Array.from(atob(FILES[f]), (c) => c.charCodeAt(0)); b.readUInt16BE = (i) => b[i] * 256 + b[i + 1]; return b; };
const existsSync = () => false, basename = (f) => f.split("/").pop();
const console = { log: (line) => postMessage({ line }) };
HTML
  printf 'const FILES = {'; for f in build/dist/htj2k.wasm build/ojph_frame.wasm "$@"; do printf '"%s":"' "$f"; base64 < "$f" | tr -d '\n'; printf '",\n'; done; echo '};'
  # Browsers round their clocks to as much as a millisecond, so measure for longer than elsewhere.
  printf 'const process = { argv: ["", "frame.mjs", "bench", "-r", "7"'; printf ', "%s"' "$@"; echo '], env: { BYTES: 1e7 }, exit: (code) => postMessage({ code }) };'
  sed 's/^export //' web/htj2k.mjs; grep -v '^import ' bench/frame.mjs
  cat <<'HTML'
</script>
<script>
  const out = document.getElementById("out"), state = document.getElementById("state");
  out.textContent = `${navigator.userAgent}\n\n`;
  const worker = new Worker(URL.createObjectURL(new Blob([document.getElementById("code").textContent], { type: "text/javascript" })), { type: "module" });
  worker.onmessage = ({ data }) => { if ("line" in data) out.textContent += `${data.line}\n`; else { state.textContent = data.code ? "Failed." : "Done."; worker.terminate(); } };
  worker.onerror = (e) => { state.textContent = `Failed: ${e.message}`; };
</script>
HTML
} > build/phone/index.html
echo "build/phone/index.html: $(wc -c < build/phone/index.html) bytes"
PORT=${PORT:-8017}; [ "$PORT" != 0 ] || exit 0
echo "Open http://$(ipconfig getifaddr en0 2>/dev/null || ipconfig getifaddr en1 2>/dev/null || hostname):$PORT/ on the phone. Ctrl-C ends this."
exec python3 -m http.server "$PORT" --directory build/phone
