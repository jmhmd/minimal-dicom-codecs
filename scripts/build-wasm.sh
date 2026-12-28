#!/bin/sh
# Builds two wasm modules of a decoder: one with every export, for the tests, and the one to ship, build/dist/NAME.wasm: only the exports that
# the host calls, without Blood's allocator, which it never calls, with plain traps (see plain-traps.py) and constants that load fast (see
# plain-constants.py).
#   build-wasm.sh [htj2k|jxl] [OPT]    Blood's --opt for both, default z, the smallest and nearly the fastest
set -e
cd "$(dirname "$0")/.."
P="${1:-htj2k}"; O="${2:-z}"; T="$PWD/.tools/emsdk/upstream/bin"; W=build/dist/$P.wasm; mkdir -p build/dist
# What only some frames need stays in functions of its own, or the optimiser puts nearly all of the block decoder into one. V8 compiles a function
# when it is first called and optimises it as a whole, so this makes the first frame 5 to 9% faster, and later ones no slower. Keeping apart what
# every frame needs would gain up to 15% on the first, but cost 2% ever after. Not so in jxl: with its loops apart, the first frame takes 6 to 25% less, and
# later ones 1%.
case "$P" in
  htj2k) ALL=build/blood.wasm; EXPORTS="hb_frame hb_window hb_frame_info hb_breakpoints hb_decoder_size"; APART="refine magsgn_wide magsgn_row32 magsgn_deep magsgn_large pack_ step53 step97 step_size";;
  jxl) ALL=build/jxl.wasm; EXPORTS="jb_decoder_size jb_frame_info jb_frame"; APART="run4 run3 run2 run1 small_colours weighted plain gradient any_tree";;
  *) echo "usage: build-wasm.sh [htj2k|jxl] [OPT]"; exit 2;;
esac
(cd "$P" && BLOOD_CC="$T/clang" BLOOD_WASM_LD="$OLDPWD/scripts/wasm-ld.sh" blood build "$P" --symbols --emit cdylib --opt "$O" --target wasm32-unknown-unknown -o "../$ALL")
{ printf '[{"name":"outside","root":true,"reaches":["memory"'; for e in $EXPORTS; do printf ',"%s"' "$e"; done; printf ']}'
  for e in memory $EXPORTS; do printf ',{"name":"%s","export":"%s"}' "$e" "$e"; done; echo ']'; } > build/$P-exports.json
"$T/wasm-metadce" $ALL --all-features -g --graph-file build/$P-exports.json -o $W >/dev/null
"$T/wasm-dis" --all-features $W -o build/$P.wat
python3 -I scripts/plain-traps.py build/$P.wat
"$T/wasm-as" --all-features -g build/$P.wat -o $W
KEEP=; for f in $APART; do KEEP="$KEEP --no-inline=*$f*"; done
"$T/wasm-opt" $W --all-features $KEEP --flatten --rereloop -Oz -Oz --converge --strip-debug --strip-producers --strip-target-features -o $W
"$T/wasm-dis" --all-features $W -o build/$P.wat
python3 -I scripts/plain-constants.py build/$P.wat
"$T/wasm-as" --all-features build/$P.wat -o $W
echo "$W: $(wc -c < $W) bytes, gzip $(gzip -9c $W | wc -c)"
