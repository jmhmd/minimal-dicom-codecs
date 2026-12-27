#!/bin/sh
# Fails if Blood can no longer prove that every memory access in the decoder's innermost loops stays in bounds. It would check each
# of them while they run instead, which is just as safe, but slower. src/wavelet.blood says what a proof takes.
cd "$(dirname "$0")/.."
blood profile htj2k --prove | awk -v names="quad_code u_code pair read_full read_lanes read_four predict_row magsgn_narrow_loop magsgn_wide_loop zero_row squeeze unstuff_forward unstuff_backward mel_one line53 columns53 bottom53 fetch97 line97 line97_low lifts97 sweeps97 zeroes peak_of grey16 grey32 rgb16 rgb32 grow strip mesh8 mesh16" '
  BEGIN { n = split(names, a); for (i in a) kernel["htj2k." a[i]] = 1 }
  /^def / { f = $2; seen[f] = 1 }
  # The one slice that this kernel makes is behind its loop.
  f == "htj2k.unstuff_backward" && !/\[LOOP\]/ { next }
  /CHECKED/ && f in kernel { print f, $0; bad = 1 }
  END {
    for (f in kernel) if (!(f in seen)) { print f, "is not in the report"; bad = 1 }
    if (bad) { print "FAILED: checks are back in the innermost loops"; exit 1 }
    print "ok: no bounds checks in the loops of", n, "kernels"
  }'
