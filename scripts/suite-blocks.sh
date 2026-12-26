#!/bin/sh
# Writes every HT code block of the JPEG committee's 41 HTJ2K streams to corpus/suites, for scripts/verify.sh. The decoder here refuses most of
# these streams for what is around the blocks, such as several layers. So a patched copy of OpenHTJ2K, which reads all of them, takes them apart.
# Needs scripts/fetch-suites.sh, scripts/build-refs.sh and scripts/build.sh first.
set -e
cd "$(dirname "$0")/.."
T="$PWD/.tools"; S="$T/ohtj2k-dump-src"; D=corpus/suites; O=$(mktemp -d); mkdir -p $D
if [ ! -x "$S/b/bin/open_htj2k_dec" ]; then
  rm -rf "$S"; mkdir "$S"; git -C "$T/refs/OpenHTJ2K" archive HEAD | tar x -C "$S" --exclude conformance_data
  python3 -I bench/ref/dump_hook_ohtj2k.py "$S/source/core/coding/ht_block_decoding.cpp"
  # The hook is in the decoder without vector code.
  { "$T/py/bin/cmake" -S "$S" -B "$S/b" -G Ninja -DCMAKE_MAKE_PROGRAM="$T/py/bin/ninja" -DCMAKE_BUILD_TYPE=Release -DBUILD_SHARED_LIBS=OFF -DENABLE_ARM_NEON=OFF \
    -DENABLE_AVX2=OFF -DOPENHTJ2K_BUILD_TESTS=OFF && "$T/py/bin/cmake" --build "$S/b" --target open_htj2k_dec; } >"$S/b.log" 2>&1 || { tail -20 "$S/b.log"; exit 1; }
fi
for f in $(find .tools/suites/iso/htj2k_bsets_profile[01] .tools/suites/iso/codestreams_hifi \( -name "ds*_h[tm]_*.j2k" -o -name "hifi_ht1_*.j2k" \) | sort); do
  n=$(basename "$f" .j2k); HB_DUMP="$D/$n.cb" "$S/b/bin/open_htj2k_dec" -i "$f" -o "$O/$n.pgx" -num_threads 1 >"$O/log" 2>&1 || { echo "$n: $(tail -1 "$O/log")"; exit 1; }
done
rm -r "$O"; ./build/native fill $D/*.cb 2>&1 | grep -v "ojph warning" || true
ls $D/*.cb | wc -l; du -sh $D
