#!/bin/sh
# Builds corpus/heldout: encodes generated images with OpenJPH and keeps every code block.
cd "$(dirname "$0")/.."
A=.tools/ojph-dump-src/b/src/apps; D=build/heldout; mkdir -p $D/img $D/dec corpus/heldout
.tools/py/bin/python -I scripts/heldout.py $D/img | while read -r n opts; do
  $A/ojph_compress/ojph_compress -i $(ls $D/img/$n.p?m) -o $D/$n.j2c $opts >$D/$n.log 2>&1 || { echo "encode failed: $n"; tail -2 $D/$n.log; continue; }
  sh scripts/dump-one.sh $A/ojph_expand/ojph_expand $D/$n.j2c corpus/heldout $D/dec
done
