# Pathology tests

The scripts behind [PATHOLOGY-RESEARCH.md](../../PATHOLOGY-RESEARCH.md). They measure on public slides which format suits an archive of digital pathology,
and how fast Chrome shows it. They are prototypes for measuring, not code to put into an app.

## Setup, once

```sh
scripts/build-wasm.sh
scripts/build-refs.sh      # OpenHTJ2K, and with the next one its WebAssembly build
scripts/build-rivals.sh
bench/pathology/setup.sh
```

This needs Chrome, Node, Python 3, a C++ compiler, OpenSSL, `jpegtran` from libjpeg-turbo, and OpenJPH's encoder in `.tools`, as the
[main README](../../htj2k/README.md#running-it) says. It fetches packages at fixed versions, builds Google's jpegli and OpenHTJ2K's converter, and fetches the index
of the NCI Imaging Data Commons. Everything goes into `build/pathology` (about 1.3 GB after all tests), which git ignores and which you can delete at any
time. Only the certificate of the test server is in `build/delivery`.

The tests use this repo's decoder as it is now: `web/htj2k.mjs` and `build/dist/htj2k.wasm`.

## Which command repeats what

Run the Python scripts first: they save the tiles that the browser tests need. Run one command at a time, because they use three processes or measure time.

| In the research | Command, with `build/pathology/py/bin/python` |
|---|---|
| What is inside a slide, sizes of colour profiles | `bench/pathology/survey.py` |
| JPEG slides: size, packing without loss | `bench/pathology/jpeg.py` |
| JPEG 2000 slides: size of copies | `bench/pathology/jpeg2000.py` |
| JPEG 2000 slides turned into HTJ2K without loss: same pixels, size, and the way back | `bench/pathology/convert.py` |
| Fluorescence: size | `bench/pathology/fluorescence.py` |
| Images without loss: size | `bench/pathology/lossless.py`, after the one above |
| Uncompressed tissue at the same visible quality, settings for jpegli, corrected brightness against the scan | `bench/pathology/quality.py` |
| Sizes of zoom levels, and of the smaller sizes inside a tile | `bench/pathology/pyramid.py` |
| Joined tiles, and what added zoom levels cost | `bench/pathology/regions.py` |
| Whole files taken apart and built again | `bench/pathology/archive.py` |

| In the research | Command |
|---|---|
| Decoding times | `node bench/pathology/decode.mjs` |
| Which decoders show converted JPEG 2000 slides in the right colours | `node bench/pathology/converted.mjs` |
| Packages that decode JPEG XL, and how many bits Chrome's own decoder hands out | `node bench/pathology/packages.mjs` |
| Packing and converting in Cloudflare's runtime | `node bench/pathology/cloudflare.mjs` |
| Time until the screen is full | `node bench/pathology/view.mjs`<br>`node bench/pathology/view.mjs 50 10`<br>`node bench/pathology/view.mjs 20 50` |
| Brightness of older Aperio slides | `node bench/pathology/shown.mjs` |
| Colour profiles in the viewer and as a table on the GPU | `node bench/pathology/colour.mjs` |
| This decoder against OpenJPH | `node bench/pathology/check.mjs` |

- **Links:** `50 10` means a round trip of 50 ms and 10 Mbit/s, simulated as in the [delivery tests](../delivery/README.md).
- **Slides are chosen at random but always the same ones.** The Python scripts read only the parts they need from the public buckets of the Imaging Data Commons.
- **Times** move by up to 4% from run to run, and by more when the machine is busy.

## Not here

- The brightness of smaller levels, jpegli's `--fixed_code`, the download sizes of the packages, and the search for uncompressed scans without a trace of an
  earlier JPEG. These were checked once.
- Slides or tiles. Many may be passed on, but each collection has its own licence.
