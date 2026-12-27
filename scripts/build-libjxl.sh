#!/bin/sh
# Fetches and builds libjxl at a fixed version, once: the reference for jxl/, and its command line tools for the corpus.
set -e
cd "$(dirname "$0")/.."
R=.tools/refs/libjxl; T="$PWD/.tools/py/bin"
if [ ! -d $R ]; then
  git init -q $R
  git -C $R fetch -q --depth 1 https://github.com/libjxl/libjxl 191cf7e134add38459a460624ddb5fe7a16a176c
  git -C $R -c advice.detachedHead=false checkout -q FETCH_HEAD
  git -C $R submodule update -q --init --depth 1 third_party/brotli third_party/highway third_party/skcms
fi
OFF=; for f in DOXYGEN MANPAGES BENCHMARK EXAMPLES JNI SJPEG OPENEXR PLUGINS DEVTOOLS VIEWERS; do OFF="$OFF -DJPEGXL_ENABLE_$f=OFF"; done
mkdir -p build/jxl
"$T/cmake" -S $R -B build/jxl/libjxl -G Ninja -DCMAKE_MAKE_PROGRAM="$T/ninja" -DCMAKE_BUILD_TYPE=Release -DBUILD_SHARED_LIBS=OFF -DBUILD_TESTING=OFF \
  -DJPEGXL_ENABLE_TOOLS=ON -DJPEGXL_ENABLE_SKCMS=ON -DJPEGXL_BUNDLE_LIBPNG=OFF $OFF >build/jxl/libjxl.log 2>&1
"$T/cmake" --build build/jxl/libjxl >>build/jxl/libjxl.log 2>&1
