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
# What only some frames need stays in functions of its own, or the optimiser puts nearly all of the block decoder into one. V8 compiles a function
# when it is first called and optimises it as a whole, so this makes the first frame 5 to 9% faster, and later ones no slower. Keeping apart what
# every frame needs would gain up to 15% on the first, but cost 2% ever after.
KEEP=; for f in refine magsgn_wide magsgn_row32 pack_ step53 step97 step_size; do KEEP="$KEEP --no-inline=*$f*"; done
"$T/wasm-opt" $W --all-features $KEEP --flatten --rereloop -Oz -Oz --converge --strip-debug --strip-producers --strip-target-features -o $W
"$T/wasm-dis" --all-features $W -o build/dist.wat
python3 -I scripts/plain-constants.py build/dist.wat
"$T/wasm-as" --all-features build/dist.wat -o $W
echo "dist: $(wc -c < $W) bytes, gzip $(gzip -9c $W | wc -c)"
