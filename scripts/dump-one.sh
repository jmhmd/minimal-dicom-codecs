#!/bin/sh
# dump-one.sh EXPAND INPUT OUTDIR IMGDIR: decode one codestream with the patched OpenJPH and keep its blocks.
b=$(basename "$2"); b=${b%.*}
for ext in ppm pgm yuv; do
  if HB_DUMP="$3/$b.cb" "$1" -i "$2" -o "$4/$b.$ext" >"$4/$b.log" 2>&1; then
    echo "$b $ext $(wc -c < "$3/$b.cb")"; exit 0
  fi
done
echo "SKIP $b: $(head -c 160 "$4/$b.log" | tr '\n' ' ')"
