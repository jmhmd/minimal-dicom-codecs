#!/bin/sh
# Every check. Run scripts/build.sh first.
#   test.sh [htj2k|jxl|ingest]    in about 90, 65 and 45 seconds, default one after the other. The last one needs scripts/build-ingest.sh
# For both:
#   safety     nothing in a decoder switches Blood's checks off
#   check      types
#   proofs     no bounds checks are left in the innermost loops
# htj2k:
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
# jxl:
#   tests      Blood's own tests, with arithmetic overflow trapped too, in three parts
#   seeds      the same on more random damage, half the time on such that no run before had
#   mutants    planted bugs, each of which the tests must notice
#   corpus     over a thousand transcoded JPEG files with the native library, against libjpeg, libjxl and an exact version, and in WebAssembly against that
#   safari     the same in Safari's engine
#   host       web/jxl.mjs, the part that applications call
#   damage     damaged files in WebAssembly, each followed by the same file without damage; the second half never seen before
#   starts     damage to what the 1:8 image needs, on more files, never seen before
#   random     pictures and settings that no run before had, with the native library
# ingest:
#   native     every test file and what else can be handed over, and codecs that go wrong on purpose, with the native codecs
#   wasm       the same in WebAssembly
#   chrome, safari    the test files in Chrome, and in Safari's engine on macOS
#   damage     damaged files, never seen before, with the native codecs
#   damage-wasm       the same in WebAssembly
cd "$(dirname "$0")/.."
if [ -z "$1" ]; then
  bad=0
  for part in htj2k jxl $([ ! -e build/dist/ingest/index.mjs ] || echo ingest); do scripts/test.sh $part || bad=1; done
  exit $bad
fi
D=$(mktemp -d); N=$(($(date +%s) % 1000000000))
job() { n=$1; from=$(date +%s); shift; ("$@") >"$D/$n" 2>&1 && : >"$D/$n.ok"; echo "$from $(date +%s)" >"$D/$n.time"; }
# Test runs in one project wait for each other, so each gets a copy.
tests() { P=$(mktemp -d "$D/project.XXXXXX"); cp -R htj2k/src htj2k/testdata htj2k/package.blood "$P"; cd "$P"; blood test "$@"; }
# The decoder's state is larger than the usual stack, on which the tests have it.
jxl_tests() { P=$(mktemp -d "$D/project.XXXXXX"); cp -R jxl/src jxl/testdata jxl/package.blood "$P"; cd "$P"; ulimit -s 65520; blood test "$@"; }
check() { cd "$1" && blood check; }
corpus() { scripts/verify-jxl.sh && node scripts/check-jxl.mjs same; }
safari() { /System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc -m bench/jxl/safari.mjs -- check; }
random() { build/pathology/py/bin/python -I bench/jxl/make-corpus.py random "$1" 250 "$D/pictures" && scripts/verify-jxl.sh "$D/pictures"; }
native_wavelet() { node bench/wasm.mjs wavelet check && ./build/native wavelet check; }
# Side by side, but one job at a time in each lane, so that the computer stays usable. TIMES=1 shows when each one ran.
if [ "$1" = jxl ]; then
  all="safety check proofs tests tests-damaged tests-cut seeds more-seeds mutants corpus safari host damage more-damage starts random"
  job tests jxl_tests -k "small pictures" &
  job tests-damaged jxl_tests -k "damaged" &
  job tests-cut jxl_tests -k "beginning" &
  { job safety scripts/check-safety.sh; job check check jxl; job proofs scripts/check-proofs.sh jxl; job seeds jxl_tests --release --seeds 100:1000; job more-seeds jxl_tests --release --seeds $N:1000; } &
  { THREADS=3 job corpus corpus; job safari safari; job host node scripts/check-jxl.mjs; THREADS=3 job random random $N; job damage node scripts/check-jxl.mjs damage 3000 1; job more-damage node scripts/check-jxl.mjs damage 3000 $N; job starts node scripts/check-jxl.mjs starts 200000 $N; } &
  THREADS=2 job mutants python3 -I scripts/mutants.py "$D" jxl &
elif [ "$1" = ingest ]; then
  all="native wasm chrome safari damage damage-wasm"; ingest() { node scripts/check-ingest.mjs "$@"; }
  { job native ingest native; job wasm ingest wasm; job chrome ingest chrome; job safari ingest safari; } &
  job damage ingest damage native 40 $N &
  job damage-wasm ingest damage wasm 40 $((N + 1)) &
else
  all="safety check proofs tests tests-whole tests-damaged seeds more-seeds mutants more-mutants native wasm wavelet frames safari native-frames suites host fuzz more-fuzz"
  THREADS=4 job mutants python3 -I scripts/mutants.py "$D" 3 0 1 &
  { job safety scripts/check-safety.sh; job check check htj2k; job proofs scripts/check-proofs.sh htj2k; job tests tests --skip-tag whole --skip-tag damaged; job tests-damaged tests --tag damaged; } &
  { job tests-whole tests --tag whole; THREADS=3 job more-mutants python3 -I scripts/mutants.py "$D" 3 2; } &
  { job seeds tests --release --seeds 100:250; job fuzz node scripts/fuzz-frames.mjs 1000 1; } &
  { job more-seeds tests --release --seeds $N:250; job more-fuzz node scripts/fuzz-frames.mjs 1000 $N; } &
  { job native scripts/verify.sh native; job wasm scripts/verify.sh wasm; job wavelet native_wavelet; job frames scripts/verify-frames.sh; job safari scripts/verify-frames.sh safari; job native-frames scripts/verify-frames.sh native; job suites node scripts/conformance.mjs; job host node scripts/check-host.mjs; } &
fi
wait
fail=0; [ -z "$TIMES" ] || for f in "$D"/*.time; do echo "$(cat $f) $(basename $f .time)"; done | sort -n | awk '!t { t = $1 } { printf "%3d - %3d s  %s\n", $1 - t, $2 - t, $3 }'
for n in $all; do
  if [ -e "$D/$n.ok" ]; then echo "ok    $n: $(tail -1 "$D/$n" | cut -c1-200)"; else fail=1; echo "FAIL  $n"; tail -15 "$D/$n"; fi
done
[ $fail = 0 ] || echo "The new random input started at seed $N."
rm -r "$D"; exit $fail
