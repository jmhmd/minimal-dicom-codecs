#!/bin/sh
# Checks every block of the corpus with every decoder, in four processes at once: those of medical and other images, the held-out ones, and those
# of the JPEG committee's streams if scripts/suite-blocks.sh has written them.
#   verify.sh wasm|native
cd "$(dirname "$0")/.."
case "$1" in wasm) RUN="node bench/wasm.mjs";; native) RUN=./build/native;; *) echo "usage: verify.sh wasm|native"; exit 2;; esac
D=$(mktemp -d "${TMPDIR:-/tmp}/htj2k-verify.XXXXXX"); pids=""; n=0; bad=0
# Largest files first, dealt out in turn, so that the parts take about as long as each other.
for part in 0 1 2 3; do
  $RUN verify $(ls -S corpus/*/*.cb | awk -v p=$part 'NR % 4 == p') > "$D/$part" 2>&1 &
  pids="$pids $!"
done
for p in $pids; do wait "$p" || bad=1; done
grep -hv "^ojph warning" "$D"/[0-3]; exit $bad
