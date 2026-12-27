#!/bin/sh
# Fails if a decoder reaches for anything that switches Blood's safety checks off.
cd "$(dirname "$0")/.."
found=$(for f in htj2k/src/*.blood jxl/src/*.blood htj2k/package.blood jxl/package.blood; do
  sed 's,//.*,,' "$f" | grep -nE 'Unsafe|@intrinsic|@extern|@import|\bextern\b|@interior_mut|unchecked|@trusted|Ptr<|RawPtr' | sed "s,^,$f:,"
done)
if [ -n "$found" ]; then echo "$found"; echo "FAILED: unsafe escape hatch in a decoder"; exit 1; fi
echo "ok: no unsafe escape hatches in htj2k/src/ and jxl/src/"
