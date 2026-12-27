#!/bin/sh
# Gets the public test suites that scripts/conformance.mjs runs, at fixed versions: some 400 MB. They stay out of this repository, because each
# has its own terms. The JPEG committee's files are only free for products that claim or test conformance to the standard.
set -e
cd "$(dirname "$0")/.."
S=${SUITES:-.tools/suites}; mkdir -p "$S"; export GIT_TERMINAL_PROMPT=0
suite() { # directory, repository, commit, what to take from it
  d="$S/$1"; from="https://$2"; at=$3; shift 3
  if [ ! -d "$d" ]; then
    rm -rf "$d.part"; git init -q "$d.part"; git -C "$d.part" remote add origin "$from"; git -C "$d.part" sparse-checkout set --no-cone "$@"
    git -C "$d.part" fetch -q --depth 1 --filter=blob:none origin "$at"; git -C "$d.part" checkout -q FETCH_HEAD; mv "$d.part" "$d"
  else git -C "$d" sparse-checkout set --no-cone "$@"; fi
  [ "$(git -C "$d" rev-parse HEAD)" = "$at" ] || { echo "$d is not at $at"; exit 1; }
}
N=/input/nonregression; I=/packages/dicomImageLoader/testImages; JOBS=""
suite iso gitlab.com/wg1/htj2k-codestreams.git f6b9ede094a0bd6e1e0427e12721e3f3ee1b704b /COPYRIGHT.txt '/htj2k_bsets_profile*' /codestreams_hifi /testfiles_jph '/reference_class*' & JOBS="$JOBS $!"
suite openjph github.com/aous72/jp2k_test_codestreams 1ccd349d12dced98eafabe641e5dac8c42a7c909 /LICENSE /openjph '!*.dpx' '!*.yuv' '!*.raw' '!*.pfm' /openjph/references/foreman_420.yuv & JOBS="$JOBS $!"
suite cornerstone github.com/cornerstonejs/codecs 76f76a8f0664d1d3d3ee255c69a3423703ccc100 /packages/openjphjs/test/corpus.test.js /packages/openjphjs/test/fixtures '!VL*' & JOBS="$JOBS $!"
suite cornerstone3d github.com/cornerstonejs/cornerstone3D 48fccf0f4e9d234bc4791e904634187f6d8795b3 "$I/*HTJ2KLossless*" "$I/CTImage.dcm_LittleEndianExplicit*" $I/ColorImage.dcm & JOBS="$JOBS $!"
suite openjpeg github.com/uclouvain/openjpeg-data 39524bd3a601d90ed8e0177559400d23945f96a9 $N/htj2k "$N/Bretagne[12].ppm" & JOBS="$JOBS $!"
suite grok github.com/GrokImageCompression/grok-test-data 6f26b988b982f3bc5f7a9c49116e73a970bc5e6e "$N/Bretagne2_ht*" "$N/security_ht*" & JOBS="$JOBS $!"
for j in $JOBS; do wait "$j"; done
du -sh "$S"/*
