#!/bin/sh
# Fails if Blood can no longer prove that every memory access in the decoder's innermost loops stays in bounds. It would check each
# of them while they run instead, which is just as safe, but slower. src/wavelet.blood says what a proof takes.
cd "$(dirname "$0")/.."
blood profile htj2k --prove | awk -v names="quad_code pair read_rows read_four predict_row line53 columns53 bottom53 fetch97 line97 lifts97 sweeps97 peak_of grey16 grey32 mesh8 mesh16" '
  BEGIN { n = split(names, a); for (i in a) kernel["htj2k." a[i]] = 1 }
  /^def / { f = $2; seen[f] = 1 }
  /CHECKED/ && f in kernel { print f, $0; bad = 1 }
  END {
    for (f in kernel) if (!(f in seen)) { print f, "is not in the report"; bad = 1 }
    if (bad) { print "FAILED: checks are back in the innermost loops"; exit 1 }
    print "ok: no bounds checks in the loops of", n, "kernels"
  }'
