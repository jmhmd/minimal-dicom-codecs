#!/bin/sh
# Builds everything Blood: the two wasm modules, and the native library linked into its harness.
set -e
cd "$(dirname "$0")/.."
# One after the other: Blood gives up a build when another starts in the same project.
scripts/build-wasm.sh
blood build htj2k --emit staticlib --opt 3 --emit-header build/htj2k.h -o build/libhtj2k_blood.a
clang++ -O3 -std=c++17 -DHAVE_OHTJ2K bench/native.cpp build/twin.o build/dwt_shim.o build/ohtj2k_shim.o build/libhtj2k_blood.a build/libopenjph.a \
  build/libopenhtj2k.a build/rust/release/libref_rust.a -o build/native
