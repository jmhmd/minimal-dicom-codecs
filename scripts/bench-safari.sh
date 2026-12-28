#!/bin/sh
# Runs a harness in JavaScriptCore, Safari's engine, with the shell that macOS ships.
#   bench-safari.sh wasm|frame verify|bench [-r ROUNDS] FILE...
set -e
cd "$(dirname "$0")/.."
JSC=/System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc; H="$1"; shift
{ cat <<'JS'
const readFileSync = (f) => { const b = readFile(f, "binary"); b.readUInt16BE = (i) => b[i] * 256 + b[i + 1]; return b; };
const existsSync = (f) => { if (f.includes("/img/")) return false; try { readFile(f, "binary"); return true; } catch { return false; } };
const basename = (f) => f.split("/").pop();
// The shell's own quit() ends with 0 whatever it is given.
const process = { argv: ["", "frame.mjs", ...globalThis.arguments], env: {}, exit: (c) => { if (c) throw new Error("failed"); quit(); } };
const performance = { now: () => preciseTime() * 1000 };
const console = { log: (s) => print(s) };
JS
sed 's/^export //' web/htj2k.mjs; grep -v '^import ' "bench/$H.mjs"; } > "build/$H-jsc.mjs"
"$JSC" -m "build/$H-jsc.mjs" -- "$@"
