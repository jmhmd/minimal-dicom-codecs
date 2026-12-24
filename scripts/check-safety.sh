#!/bin/sh
# Fails if the codec reaches for anything that switches Blood's safety checks off.
cd "$(dirname "$0")/.."
if sed 's,//.*,,' src/*.blood package.blood | grep -nE 'Unsafe|@intrinsic|@extern|@import|\bextern\b|@interior_mut|unchecked|@trusted|Ptr<|RawPtr'; then
  echo "FAILED: unsafe escape hatch in the codec"; exit 1
fi
echo "ok: no unsafe escape hatches in src/"
