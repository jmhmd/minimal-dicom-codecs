#!/bin/sh
# Fails if Blood can no longer prove that every memory access in the decoders' innermost loops stays in bounds. It would check each of them while they run
# instead, which is just as safe, but slower. htj2k/src/wavelet.blood says what a proof takes.
#   check-proofs.sh [htj2k|jxl]    default both
cd "$(dirname "$0")/.."
proofs() {
  (cd $1 && blood profile $1 --prove) | awk -v package=$1 -v names="$2" '
    BEGIN { n = split(names, a); for (i in a) kernel[package "." a[i]] = 1 }
    /^def / { f = $2; seen[f] = 1 }
    # The one slice that this kernel makes is behind its loop.
    f == "htj2k.unstuff_backward" && !/\[LOOP\]/ { next }
    /CHECKED/ && f in kernel { print f, $0; bad = 1 }
    END {
      for (f in kernel) if (!(f in seen)) { print f, "is not in the report"; bad = 1 }
      if (bad) { print "FAILED: checks are back in the innermost loops of " package; exit 1 }
      print "ok: no bounds checks in the loops of", n, "kernels of " package
    }'
}
HTJ2K="quad_code u_code pair read_full read_lanes read_four predict_row magsgn_narrow_loop magsgn_wide_loop zero_row squeeze unstuff_forward unstuff_backward mel_one line53 columns53 bottom53 fetch97 line97 line97_low lifts97 sweeps97 zeroes peak_of grey16 grey32 rgb16 rgb32 grow strip mesh8 mesh16"
JXL="run4 run3 run2 run run_any symbol apply open go_on expect pair_of put_any any_number token widened attend quick plain gradient weighted guess keep off_at trust idct8 pass8 pass8_half pass4 take take_first take_cover transposed shuffle block4 small_colours row_of grey_blocks colour_row grey_row fill_task"
[ "$1" = jxl ] || proofs htj2k "$HTJ2K" || exit 1
[ "$1" = htj2k ] || proofs jxl "$JXL"
