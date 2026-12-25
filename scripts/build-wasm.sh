#!/bin/sh
# Builds two wasm modules: build/blood.wasm has every export, for the tests, and build/dist/htj2k.wasm
# is the one to ship: only the frame decoder's exports, without Blood's allocator, which it never calls,
# with plain traps (see plain-traps.py) and constants that load fast (see plain-constants.py).
#   build-wasm.sh [OPT]    Blood's --opt for both, default z, the smallest and nearly the fastest
set -e
cd "$(dirname "$0")/.."
T="$PWD/.tools/emsdk/upstream/bin"; O="${1:-z}"; mkdir -p build/dist; W=build/dist/htj2k.wasm
BLOOD_CC="$T/clang" BLOOD_WASM_LD="$PWD/scripts/wasm-ld.sh" blood build htj2k --symbols --emit cdylib --opt "$O" --target wasm32-unknown-unknown -o build/blood.wasm
"$T/wasm-metadce" build/blood.wasm --all-features -g --graph-file scripts/dist-exports.json -o $W >/dev/null
"$T/wasm-dis" --all-features $W -o build/dist.wat
python3 -I scripts/plain-traps.py build/dist.wat
"$T/wasm-as" --all-features -g build/dist.wat -o $W
"$T/wasm-opt" $W --all-features -Oz --converge --strip-debug --strip-producers --strip-target-features -o $W
"$T/wasm-dis" --all-features $W -o build/dist.wat
python3 -I scripts/plain-constants.py build/dist.wat
"$T/wasm-as" --all-features build/dist.wat -o $W
echo "dist: $(wc -c < $W) bytes, gzip $(gzip -9c $W | wc -c)"
