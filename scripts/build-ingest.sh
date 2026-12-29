#!/bin/sh
# Builds build/dist/ingest/, the folder that an application needs: JavaScript, the codecs, the two decoders, licences.
#   build-ingest.sh [web|native|js]    default all. web needs Emscripten in .tools/emsdk; native needs CMake, Ninja, a C++ compiler and Node, on Linux too
# The libraries are fetched at the commits below, once. The modules of the two decoders come from scripts/build.sh.
set -e
cd "$(dirname "$0")/.."
ROOT="$PWD"; R="$ROOT/.tools/refs"; C=ingest/codecs; OUT=build/dist/ingest; WHAT="${1:-all}"
[ ! -x .tools/py/bin/cmake ] || PATH="$ROOT/.tools/py/bin:$PATH"

commit() { # directory, repository, commit
  [ -d "$R/$1" ] || { mkdir -p "$R"; git init -q "$R/$1" && git -C "$R/$1" fetch -q --depth 1 "https://github.com/$2" "$3" && git -C "$R/$1" -c advice.detachedHead=false checkout -q FETCH_HEAD; }
  case "$(git -C "$R/$1" rev-parse HEAD)" in "$3") ;; *) echo "$1 is not at $3"; exit 1;; esac
}
library() { # name, targets, options: builds what has a CMake project
  D="$ROOT/build/ingest/$KIND/$1"; S="$R/$1"; T="$2"; shift 2; mkdir -p "$D"
  { $CONFIGURE cmake -S "$S" -B "$D" -G Ninja -DCMAKE_BUILD_TYPE=Release -DBUILD_SHARED_LIBS=OFF -DCMAKE_POSITION_INDEPENDENT_CODE=ON -DCMAKE_C_FLAGS="$LF" -DCMAKE_CXX_FLAGS="$LF" "$@" &&
    cmake --build "$D" --target $T; } >"$D.log" 2>&1 || { tail -20 "$D.log"; echo "$S could not be built: see $D.log"; exit 1; }
}
JXL="-DBUILD_TESTING=OFF -DJPEGXL_ENABLE_SKCMS=ON -DJPEGXL_BUNDLE_LIBPNG=OFF"
for f in TOOLS DOXYGEN MANPAGES BENCHMARK EXAMPLES JNI SJPEG OPENEXR PLUGINS DEVTOOLS VIEWERS; do JXL="$JXL -DJPEGXL_ENABLE_$f=OFF"; done
libraries() {
  library libjxl "jxl jxl_cms" $JXL "$@"
  library libjpeg-turbo jpeg-static -DENABLE_SHARED=OFF -DWITH_SIMD=OFF -DWITH_TURBOJPEG=OFF -DWITH_TOOLS=OFF -DWITH_TESTS=OFF
  library openjpeg openjp2 -DBUILD_CODEC=OFF -DOPJ_USE_THREAD=OFF
}
HTJ2K="$R/OpenHTJ2K/source/core"; JPH="$R/OpenJPH/src/core"
includes() { # directory of the libraries
  echo "-I$JPH/openjph -I$JPH/coding -I$JPH/codestream -I$JPH/transform -I$JPH/others -I$HTJ2K/interface -I$HTJ2K/coding -I$HTJ2K/common -I$HTJ2K/codestream -I$HTJ2K/transform -I$HTJ2K/jph" \
    "-I$R/libjxl/lib/include -I$1/libjxl/lib/include -I$R/libjpeg-turbo/src -I$1/libjpeg-turbo -I$R/charls/include -DCHARLS_STATIC -I$R/openjpeg/src/lib/openjp2 -I$1/openjpeg/src/lib/openjp2 -DOPJ_STATIC"
}
jxl_archives() { ls "$1"/libjxl/lib/libjxl.a "$1"/libjxl/lib/libjxl_cms.a "$1"/libjxl/third_party/highway/libhwy.a "$1"/libjxl/third_party/brotli/libbrotli*.a; }

web() {
  EMS="$ROOT/.tools/emsdk/upstream/emscripten"; export EM_CONFIG="$ROOT/.tools/emsdk/.emscripten"
  KIND=web; CONFIGURE="$EMS/emcmake"; LF="-msimd128 -mbulk-memory -mnontrapping-fptoint"; L="$ROOT/build/ingest/web"
  libraries -DJPEGXL_ENABLE_WASM_THREADS=OFF
  F="-O3 -std=c++17 $LF -fwasm-exceptions -flto -Wno-nontrivial-memcall $(includes "$L")"
  module() { # name, codecs, sources and archives
    N="$1"; X="$2"; shift 2
    "$EMS/em++" $F "-DCODECS=$X" $C/wasm.cpp "$C/$N.cpp" "$@" -o $OUT/$N.wasm -sSTANDALONE_WASM --no-entry -sFILESYSTEM=0 -sALLOW_MEMORY_GROWTH -sMAXIMUM_MEMORY=4GB -sSTACK_SIZE=1MB
  }
  "$EMS/emcc" -O3 $LF -flto $(includes "$L") -c "$JPH/others/ojph_mem_c.c" -o "$L/ojph_mem_c.o"
  JOBS=""; bg() { "$@" & JOBS="$JOBS $!"; }
  bg module openjph "CODEC(htj2k_from_pixels)" -msse4.1 -DOJPH_ENABLE_WASM_SIMD "$L/ojph_mem_c.o" $(ls "$JPH"/*/*.cpp | grep -vE '_(avx|avx2|avx512|sse|sse2|ssse3|neon|vsx)\.cpp')
  bg module openhtj2k "CODEC(htj2k_from_j2k)" -DOPENHTJ2K_ENABLE_WASM_SIMD -DOHTJ2K_STATIC $(ls "$HTJ2K"/coding/*.cpp "$HTJ2K"/common/*.cpp "$HTJ2K"/transform/*.cpp "$HTJ2K"/codestream/*.cpp "$HTJ2K"/interface/*.cpp "$HTJ2K"/jph/*.cpp | grep -vE 'avx|neon|sse2')
  bg module charls "CODEC(pixels_from_jpegls)" "$R"/charls/src/*.cpp
  for j in $JOBS; do wait "$j"; done
  module openjpeg "CODEC(pixels_from_j2k)" "$(find "$L/openjpeg" -name libopenjp2.a)"
  module libjpeg "CODEC(pixels_from_jpeg)" "$L/libjpeg-turbo/libjpeg.a"
  module libjxl "CODEC(jxl_from_jpeg) CODEC(jpeg_from_jxl) CODEC(pixels_from_jxl)" $(jxl_archives "$L")
}

native() {
  KIND=native; CONFIGURE=; LF="-fvisibility=hidden"; L="$ROOT/build/ingest/native"; export MACOSX_DEPLOYMENT_TARGET=13.0
  libraries
  library OpenJPH openjph -DOJPH_ENABLE_TIFF_SUPPORT=OFF -DOJPH_BUILD_EXECUTABLES=OFF
  library OpenHTJ2K open_htj2k -DOPENHTJ2K_TARGET_CPU=generic -DCMAKE_DISABLE_FIND_PACKAGE_TIFF=ON
  library charls charls -DCHARLS_BUILD_TESTS=OFF -DCHARLS_BUILD_FUZZ_TEST=OFF -DCHARLS_BUILD_SAMPLES=OFF
  NODE_INCLUDE="${NODE_INCLUDE:-$(node -p 'require("path").resolve(require("fs").realpathSync(process.execPath), "../../include/node")')}"
  # Node brings its own copies of some of these libraries, so nothing but the entry point may be visible.
  case "$(uname -s)" in
    Darwin) LINK="-bundle -undefined dynamic_lookup -Wl,-dead_strip -Wl,-exported_symbol,_napi_register_module_v1";;
    *) LINK="-shared -static-libstdc++ -static-libgcc -Wl,--gc-sections -Wl,--exclude-libs,ALL -Wl,-Bsymbolic -pthread";;
  esac
  mkdir -p $OUT/native
  "${CXX:-c++}" -O3 -std=c++17 -fPIC -fvisibility=hidden -DOHTJ2K_STATIC $(includes "$L") -I"$NODE_INCLUDE" $C/node.cpp $(ls $C/*.cpp | grep -vE '/(node|wasm)\.cpp') \
    "$(find "$L/OpenJPH" -name 'libopenjph*.a' | head -1)" "$(find "$L/OpenHTJ2K" -name 'libopenhtj2k.a')" "$(find "$L/charls" -name 'libcharls*.a')" "$(find "$L/openjpeg" -name libopenjp2.a)" \
    "$L/libjpeg-turbo/libjpeg.a" $(jxl_archives "$L" | tr '\n' ' ') $(jxl_archives "$L" | grep -E 'common|hwy' | tr '\n' ' ') $LINK -o "$OUT/native/$(node -p 'process.platform + "-" + process.arch').node"
}

js() {
  cp ingest/src/* web/htj2k.mjs web/jxl.mjs build/dist/htj2k.wasm build/dist/jxl.wasm $OUT/
  J="$R/libjxl/third_party"; E=.tools/emsdk/upstream/emscripten
  for f in htj2k/NOTICE jxl/NOTICE "$R/OpenJPH/LICENSE" "$R/OpenHTJ2K/LICENSE" "$R/libjxl/LICENSE" "$R/libjxl/PATENTS" "$J/highway/LICENSE-BSD3" "$J/brotli/LICENSE" "$J/skcms/LICENSE" \
    "$R/libjpeg-turbo/LICENSE.md" "$R/libjpeg-turbo/README.ijg" "$R/charls/LICENSE.md" "$R/openjpeg/LICENSE" $E/LICENSE $E/system/lib/libc/musl/COPYRIGHT $E/system/lib/libcxx/LICENSE.TXT; do
    [ ! -e "$f" ] || { echo "======== ${f#*.tools/refs/}"; echo; cat "$f"; echo; }
  done > $OUT/LICENSES.txt
}

commit OpenJPH aous72/OpenJPH 27f647d8ef494a95cfa03669a7ef93821f59112d
commit OpenHTJ2K osamu620/OpenHTJ2K 7a370ab8a8a439fe8f2807780527e70c96710643
commit libjxl libjxl/libjxl 191cf7e134add38459a460624ddb5fe7a16a176c
commit libjpeg-turbo libjpeg-turbo/libjpeg-turbo 1c00544ba99ec151c3f4aa3c93c099f9079950cc
commit charls team-charls/charls 7c72893868eb1b87ccf92b5f390972365c958bd5
commit openjpeg uclouvain/openjpeg 6c4a29b00211eb0430fa0e5e890f1ce5c80f409f
[ -e "$R/libjxl/third_party/brotli/LICENSE" ] || git -C "$R/libjxl" submodule update -q --init --depth 1 third_party/brotli third_party/highway third_party/skcms
mkdir -p $OUT build/ingest
case "$WHAT" in
  all) web; native; js;;
  web|native|js) $WHAT;;
  *) echo "usage: build-ingest.sh [web|native|js]"; exit 2;;
esac
ls -l $OUT $OUT/native 2>/dev/null | awk 'NF > 5 { print $5, $9 }'
