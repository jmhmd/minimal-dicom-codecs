#!/bin/sh
# Every check, in about 80 seconds. Run scripts/build.sh first.
#   safety     nothing in the codec switches Blood's checks off
#   check      types
#   proofs     no bounds checks are left in the innermost loops
#   tests      Blood's own tests, with arithmetic overflow trapped too, in three parts
#   seeds      those with random input, on more of it, half the time on input that no run before had
#   mutants    planted bugs, each of which the tests must notice, in two parts
#   native     every block of the corpus, natively, against four other decoders
#   wasm       the same in WebAssembly, against five
#   wavelet    the 5/3 wavelet against OpenJPH's
#   frames     whole frames, with the module that ships, against OpenJPH and the originals
#   safari     the same in Safari's engine, on macOS
#   native-frames    the same with the native library, against OpenJPH
#   suites     public test suites of the JPEG committee and of other decoders, each by its own rules, with the module and the native library
#   host       web/htj2k.mjs, the part that applications call
#   fuzz       random images, options and formats, coded by OpenJPH, for the module and the native library; the second half never seen before
cd "$(dirname "$0")/.."
D=$(mktemp -d); N=$(($(date +%s) % 1000000000))
job() { n=$1; from=$(date +%s); shift; ("$@") >"$D/$n" 2>&1 && : >"$D/$n.ok"; echo "$from $(date +%s)" >"$D/$n.time"; }
# Test runs in one project wait for each other, so each gets a copy.
tests() { P=$(mktemp -d "$D/project.XXXXXX"); cp -R src testdata package.blood "$P"; cd "$P"; blood test "$@"; }
native_wavelet() { node bench/wasm.mjs wavelet check && ./build/native wavelet check; }
# Side by side, but one job at a time in each lane, so that the computer stays usable. TIMES=1 shows when each one ran.
THREADS=4 job mutants python3 -I scripts/mutants.py "$D" 3 0 1 &
{ job safety scripts/check-safety.sh; job check blood check; job proofs scripts/check-proofs.sh; job tests tests --skip-tag whole --skip-tag damaged; job tests-damaged tests --tag damaged; } &
{ job tests-whole tests --tag whole; THREADS=3 job more-mutants python3 -I scripts/mutants.py "$D" 3 2; } &
{ job seeds tests --release --seeds 100:250; job fuzz node scripts/fuzz-frames.mjs 1000 1; } &
{ job more-seeds tests --release --seeds $N:250; job more-fuzz node scripts/fuzz-frames.mjs 1000 $N; } &
{ job native scripts/verify.sh native; job wasm scripts/verify.sh wasm; job wavelet native_wavelet; job frames scripts/verify-frames.sh; job safari scripts/verify-frames.sh safari; job native-frames scripts/verify-frames.sh native; job suites node scripts/conformance.mjs; job host node scripts/check-host.mjs; } &
wait
fail=0; [ -z "$TIMES" ] || for f in "$D"/*.time; do echo "$(cat $f) $(basename $f .time)"; done | sort -n | awk '!t { t = $1 } { printf "%3d - %3d s  %s\n", $1 - t, $2 - t, $3 }'
for n in safety check proofs tests tests-whole tests-damaged seeds more-seeds mutants more-mutants native wasm wavelet frames safari native-frames suites host fuzz more-fuzz; do
  if [ -e "$D/$n.ok" ]; then echo "ok    $n: $(tail -1 "$D/$n" | cut -c1-200)"; else fail=1; echo "FAIL  $n"; tail -15 "$D/$n"; fi
done
[ $fail = 0 ] || echo "The new random input started at seed $N."
rm -r "$D"; exit $fail
