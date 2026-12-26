#!/bin/sh
# Prepares the slide tests, once: Python and npm packages at fixed versions, the index of the Imaging Data Commons, Google's jpegli encoder, and a
# certificate for the test server. All of it goes into build/pathology, which can be deleted afterwards. The slides themselves are fetched by the tests.
set -e
cd "$(dirname "$0")/../.."
D=bench/pathology; W=build/pathology; JPEGLI=c7d342c25d3587ac0110c915989ad94f414b6c8d
for f in build/dist/htj2k.wasm .tools/ojph-dump-src/b/src/apps/ojph_compress/ojph_compress; do [ -e "$f" ] || { echo "$f is missing"; exit 1; }; done
command -v jpegtran > /dev/null || { echo "jpegtran is missing: it is part of libjpeg-turbo"; exit 1; }
mkdir -p $W/npm $W/index $W/jpegli build/delivery

index() {
  curl -sfL --parallel --remote-name-all --output-dir $W/index \
    "https://github.com/ImagingDataCommons/idc-index-data/releases/download/26.0.0/{idc_index,sm_index,sm_instance_index}.parquet"
  (cd $W/index && shasum -a 256 -c --quiet) <<END
776043abf0734ae9e75f3309a78b37658cded0548a317257c02cc80ebd81bde8  idc_index.parquet
3f40314c01f0810123134fa6d48dece78108caa121e661ef3ac70f90aac9a0df  sm_index.parquet
5b50c27d563a8991363df6e42fb61ac19672b71523e4018a17a1db2b14676f19  sm_instance_index.parquet
END
}
packages() { cp $D/package.json $D/package-lock.json $W/npm/ && npm ci --prefix $W/npm --ignore-scripts --no-audit --no-fund --loglevel=error; }
python() { [ -x $W/py/bin/pip ] || python3 -m venv $W/py; $W/py/bin/pip install -q --disable-pip-version-check -r $D/requirements.txt; }
jpegli() {
  cd $W/jpegli; [ -d src/.git ] || git init -q src
  git -C src fetch -q --depth 1 https://github.com/google/jpegli $JPEGLI && git -C src -c advice.detachedHead=false checkout -q FETCH_HEAD
  git -C src submodule update -q --init --depth 1 --jobs 6 third_party/highway third_party/libjpeg-turbo third_party/skcms third_party/lcms third_party/zlib third_party/libpng
}
index & A=$!; packages & B=$!; python & C=$!; (jpegli) & J=$!
for p in $A $B $C $J; do wait $p; done
[ -e build/delivery/cert.pem ] || openssl req -x509 -newkey rsa:2048 -nodes -days 3650 -subj /CN=localhost -addext "subjectAltName=DNS:localhost,IP:127.0.0.1" \
  -keyout build/delivery/key.pem -out build/delivery/cert.pem 2>/dev/null

PATH="$PWD/$W/py/bin:$PATH"
cmake -S $W/jpegli/src -B $W/jpegli/build -G Ninja -DCMAKE_BUILD_TYPE=Release -DBUILD_TESTING=OFF -DBUILD_SHARED_LIBS=OFF -DJPEGLI_ENABLE_DOXYGEN=OFF \
  -DJPEGLI_ENABLE_MANPAGES=OFF -DJPEGLI_ENABLE_BENCHMARK=OFF -DJPEGLI_ENABLE_OPENEXR=OFF -DJPEGLI_ENABLE_SJPEG=OFF > $W/jpegli/cmake.log 2>&1
ninja -C $W/jpegli/build -j4 cjpegli > $W/jpegli/ninja.log 2>&1 || { tail $W/jpegli/ninja.log; exit 1; }
du -sh $W
