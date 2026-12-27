#!/bin/sh
# Builds everything Blood.
#   build.sh [htj2k|jxl]    default both
# htj2k: the two wasm modules, and the native library linked into its harness for blocks. Also what the harness for whole frames, bench/frames.cpp, needs for
#        the tests: this library and OpenJPH, each behind the interface of bench/ref/ojph_frame.cpp.
# jxl:   the two wasm modules, and the native library in its harnesses
set -e
cd "$(dirname "$0")/.."
if [ -z "$1" ]; then scripts/build.sh htj2k; exec scripts/build.sh jxl; fi
if [ "$1" = jxl ]; then scripts/build-wasm.sh jxl; scripts/build-jxl-check.sh; exec scripts/build-jxl-check.sh speed; fi
B=build/rivals; J=.tools/refs/OpenJPH/src/core; mkdir -p $B/native
# One after the other: Blood gives up a build when another starts in the same project.
scripts/build-wasm.sh
(cd htj2k && blood build htj2k --emit staticlib --opt 3 --emit-header ../build/htj2k.h -o ../build/libhtj2k_blood.a)
clang++ -O3 -std=c++17 -DHAVE_OHTJ2K bench/native.cpp build/twin.o build/dwt_shim.o build/ohtj2k_shim.o build/libhtj2k_blood.a build/libopenjph.a \
  build/libopenhtj2k.a build/rust/release/libref_rust.a -o build/native
library() { clang++ -O3 -std=c++17 -shared -Wl,-dead_strip "$@"; }
clang++ -O2 -std=c++17 bench/frames.cpp -o $B/frames & A=$!
library -I$J/openjph -I$J/coding -I$J/codestream -I$J/transform -I$J/others bench/ref/ojph_frame.cpp build/libopenjph.a -o $B/native/openjph.dylib & O=$!
library bench/ref/blood_frame.cpp build/libhtj2k_blood.a -o $B/native/blood.dylib
wait $A; wait $O
