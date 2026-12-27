#!/bin/sh
# Builds every reference: native objects for this machine, and one small wasm module per decoder.
set -e
cd "$(dirname "$0")/.."
export PATH="/opt/homebrew/opt/rustup/bin:$PATH" EM_CONFIG="$PWD/.tools/emsdk/.emscripten"
E=.tools/emsdk/upstream/emscripten/em++; C="$PWD/.tools/py/bin/cmake"
J=.tools/refs/OpenJPH/src/core; H=.tools/refs/OpenHTJ2K/source/core
mkdir -p build/gen
JOBS=""
bg() { "$@" & JOBS="$JOBS $!"; }
join() { for j in $JOBS; do wait "$j"; done; JOBS=""; }
rust() { (cd bench/ref/rust && RUSTFLAGS="$1" cargo build -q --release --target-dir "../../../build/$2" $3 $4); }
sed -E '/^namespace/d; s/^priv const ([A-Z0-9_]+): \[u32; ([0-9]+)\] = \[/static constexpr unsigned int \1[\2] = {/; s/^\]$/};/' htj2k/src/vlc_rows.blood > build/gen/twin_rows.inc

JI="-I$J/openjph -I$J/coding -I$J/codestream -I$J/transform -I$J/others"
HI="-I$H/coding -I$H/common -I$H/codestream -I$H/transform -I$H/interface"
"$C" -S .tools/refs/OpenJPH -B build/ojph -G Ninja -DCMAKE_MAKE_PROGRAM="$PWD/.tools/py/bin/ninja" -DCMAKE_BUILD_TYPE=Release \
  -DBUILD_SHARED_LIBS=OFF -DOJPH_ENABLE_TIFF_SUPPORT=OFF >build/ojph.log 2>&1 && "$C" --build build/ojph --target openjph >>build/ojph.log 2>&1
"$C" -S .tools/refs/OpenHTJ2K -B build/ohtj2k -G Ninja -DCMAKE_MAKE_PROGRAM="$PWD/.tools/py/bin/ninja" -DCMAKE_BUILD_TYPE=Release \
  -DBUILD_SHARED_LIBS=OFF >build/ohtj2k.log 2>&1 && "$C" --build build/ohtj2k --target open_htj2k >>build/ohtj2k.log 2>&1
cp "$(find build/ojph -name 'libopenjph*.a' | head -1)" build/libopenjph.a
cp "$(find build/ohtj2k -name 'libopenhtj2k.a' | head -1)" build/libopenhtj2k.a
bg clang++ -O3 -std=c++17 -Ibuild/gen -c bench/ref/twin.cpp -o build/twin.o
bg clang++ -O3 -std=c++17 $JI -c bench/ref/dwt_shim.cpp -o build/dwt_shim.o
bg clang++ -O3 -std=c++17 $HI -DOPENHTJ2K_ENABLE_ARM_NEON -c bench/ref/ohtj2k_shim.cpp -o build/ohtj2k_shim.o
bg rust "" rust
join
bg rust "-C target-feature=+simd128" rust-wasm --target wasm32-unknown-unknown

F="-O3 -flto -std=c++17 -mbulk-memory -mnontrapping-fptoint -sSTANDALONE_WASM --no-entry -sALLOW_MEMORY_GROWTH=1 -sINITIAL_MEMORY=33554432 -sSTACK_SIZE=1048576 -sMALLOC=emmalloc"
S="-msimd128 -DOJPH_ENABLE_WASM_SIMD"; N="-fno-exceptions -fno-rtti"
bg $E $F $N $S $JI bench/ref/ojph_kernel.cpp bench/ref/ojph_stubs.cpp $J/coding/ojph_block_decoder_wasm.cpp $J/coding/ojph_block_common.cpp -o build/ojph_simd.wasm
bg $E $F $N -DOJPH_SCALAR $JI bench/ref/ojph_kernel.cpp bench/ref/ojph_stubs.cpp $J/coding/ojph_block_decoder32.cpp $J/coding/ojph_block_common.cpp -o build/ojph_scalar.wasm
bg $E $F $N -msimd128 -Ibuild/gen bench/ref/twin.cpp -o build/twin.wasm
bg $E $F -fexceptions $S $JI bench/ref/dwt_shim.cpp bench/ref/ojph_stubs.cpp $J/codestream/ojph_params.cpp $J/transform/ojph_transform_wasm.cpp \
  $J/transform/ojph_transform.cpp $J/others/ojph_mem.cpp $J/others/ojph_arch.cpp $J/others/ojph_file.cpp -o build/ojph_dwt.wasm
join
$E $F -msimd128 -DOPENHTJ2K_ENABLE_WASM_SIMD $HI bench/ref/ohtj2k_shim.cpp \
  $(ls $H/coding/*.cpp $H/common/*.cpp $H/transform/*.cpp $H/codestream/*.cpp $H/interface/openhtj2k_message.cpp | grep -vE 'avx|neon|sse2') -o build/ohtj2k_simd.wasm
$E $F -fwasm-exceptions $S $JI bench/ref/ojph_frame.cpp $(ls $J/*/*.cpp | grep -vE '_(avx|avx2|avx512|sse|sse2|ssse3|neon|vsx)\.cpp') -o build/ojph_frame.wasm
# The same, starting with 2 MB of memory instead of 32, for bench/memory.mjs.
$E $F -sINITIAL_MEMORY=2097152 -fwasm-exceptions $S $JI bench/ref/ojph_frame.cpp $(ls $J/*/*.cpp | grep -vE '_(avx|avx2|avx512|sse|sse2|ssse3|neon|vsx)\.cpp') -o build/ojph_frame_small.wasm
