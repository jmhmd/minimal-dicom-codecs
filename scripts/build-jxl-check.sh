#!/bin/sh
# Builds what the tests and benchmarks of jxl/ need: the native library with one export more, bench/jxl/raw.blood, and its harness, with libjxl and libjpeg.
#   build-jxl-check.sh [HARNESS]    default check
set -e
cd "$(dirname "$0")/.."
N="${1:-check}"; J=build/jxl; L=$J/libjxl; P=$J/package; mkdir -p $P
rm -rf $P/src; cp -R jxl/src jxl/package.blood $P; cp bench/jxl/raw.blood $P/src; rm -f $P/src/*_tests.blood
(cd $P && blood build jxl --emit staticlib --opt 3 --emit-header ../jxl.h -o ../libjxl_blood.a)
clang++ -O2 -std=c++17 bench/jxl/$N.cpp $J/libjxl_blood.a -I$L/lib/include -I.tools/refs/libjxl/lib/include -I/opt/homebrew/include $L/lib/libjxl.a $L/lib/libjxl_cms.a \
  $L/third_party/highway/libhwy.a $(ls $L/third_party/brotli/libbrotlidec*.a $L/third_party/brotli/libbrotlienc*.a $L/third_party/brotli/libbrotlicommon*.a) /opt/homebrew/lib/libjpeg.a -o $J/$N
