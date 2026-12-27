#!/bin/sh
# Compares the native JPEG XL decoder with other software on all pictures of a folder, see bench/jxl/check.cpp, on several cores. Leaves hashes of the pixels
# in the folder, for `check-jxl.mjs same`.
#   verify-jxl.sh [DIR]    default build/jxl/corpus, which bench/jxl/make-corpus.py makes
cd "$(dirname "$0")/.."
D="${1:-build/jxl/corpus}"
ls "$D" | sed -n 's,\.jpg$,,p' | HASHES=1 xargs -P "${THREADS:-6}" -n 12 build/jxl/check "$D" | awk -v hashes="$D/hashes.txt" '
  BEGIN { printf "" > hashes }
  /^hash / { print > hashes; good++; next }
  / files, .* failed, / { files += $1; failed += $3; refused += $5; next }
  /: at most / { if ($4 + 0 > most[$1]) most[$1] = $4 + 0; next }
  { print }
  END {
    if (!files || failed || good + refused != files) { print "FAILED: " files + 0 " files, " failed + 0 " wrong, " refused + 0 " refused, " good + 0 " decoded"; exit 1 }
    printf "ok: %d files; %d more refused as they should be; most off before rounding:", good, refused
    for (k in most) printf " %s %s", k, most[k]
    print ""
  }'
