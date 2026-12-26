#!/bin/sh
# Prepares the delivery tests, once: public images, npm packages at fixed versions, a certificate for the test server, and the coded files.
# All of it goes into build/delivery, which can be deleted afterwards. Needs OpenJPH's encoder in .tools, and scripts/build-wasm.sh first.
set -e
cd "$(dirname "$0")/../.."
D=bench/delivery; W=build/delivery
for f in build/dist/htj2k.wasm .tools/ojph-dump-src/b/src/apps/ojph_compress/ojph_compress; do [ -e "$f" ] || { echo "$f is missing"; exit 1; }; done
mkdir -p $W/npm $W/frames
images() { # pydicom needs nothing else for uncompressed images
  [ -x $W/py/bin/pip ] || python3 -m venv $W/py
  $W/py/bin/pip install -q --disable-pip-version-check pydicom==3.0.2 && $W/py/bin/python -I $D/images.py $W/frames
}
packages() { cp $D/package.json $D/package-lock.json $W/npm/ && npm ci --prefix $W/npm --ignore-scripts --no-audit --no-fund --loglevel=error; }
images & I=$!
packages & P=$!
[ -e $W/cert.pem ] || openssl req -x509 -newkey rsa:2048 -nodes -days 3650 -subj /CN=localhost -addext "subjectAltName=DNS:localhost,IP:127.0.0.1" \
  -keyout $W/key.pem -out $W/cert.pem 2>/dev/null
wait $I; wait $P
node $D/encode.mjs
du -sh $W
