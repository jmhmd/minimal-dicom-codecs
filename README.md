# minimal-dicom-codecs

An experimental, opinionated pipeline for compressing DICOM images, with a focus on simplicity and speed. It uses only two modern codecs, HTJ2K and JPEG XL,
and plain deflate for segmentations and floating-point maps. Because all other images are in one of these two formats, the decoders support only the features
they need and can be heavily optimized for speed and size. They are written in [Blood](https://github.com/anomalyco/blood), a new language chosen as an experiment
for its type and memory safety, its focus on performance and its ease of use by coding agents.

HTJ2K is preferred for lossless compression because it decodes fast and needs only part of a file for a subresolution. Lossy JPEG images, such as most digital
pathology slides and some color ultrasound, are the exception. As HTJ2K they would either go through a second round of loss or, to keep every pixel, become
several times as large. JPEG XL repacks them into smaller files without further loss, and adds progressive decoding. The tradeoff is slower decoding than HTJ2K.

Pages: [summary](https://jmhmd.github.io/minimal-dicom-codecs/), [HTJ2K decoder with a demo](https://jmhmd.github.io/minimal-dicom-codecs/htj2k/), [JPEG XL decoder](https://jmhmd.github.io/minimal-dicom-codecs/jxl/).

## Goals

1. Decoders that are small, fast and need little memory in WebAssembly, on one thread. They also run as native code, for example on a server, but the
   browser has priority.
2. Lower-resolution images (subresolutions) from the first part of a file, without storing previews.
3. Conversion without added loss, and a check of every image.
4. The same fixed encoder settings for every file, also for those that arrive in HTJ2K or JPEG XL, so that all of them suit the decoders.
5. Standard files that other software can read.
6. Decoders without unsafe code.

Not goals: reading all of either standard, writing encoders, video, a viewer or an image server.

## Limits

- The decoders read only a part of each standard: [HTJ2K](htj2k/README.md#what-it-accepts), [JPEG XL](jxl/README.md#what-it-accepts).
- Speed and memory were measured on one computer, an Apple M2, and on no phone.
- Tested with public images. Not validated for clinical use.
- Not every file gets smaller: JPEG 2000 and lossless JPEG-LS grow by 2 to 13%. [In return they gain](FORMATS.md#what-jpeg-2000-and-jpeg-ls-files-gain):
  - Faster decoding: 6 to 12 times as fast as JPEG-LS, 18 to 37 times as fast as lossless JPEG 2000, and 4 to 9 times as fast as lossy JPEG 2000 at 10:1.
  - Progressive loading: the first 6 to 11% of a lossless file give a subresolution of a quarter of the width and height. JPEG-LS cannot do that, and
    JPEG 2000 only with some decoders.

## Parts

- [`ingest()`](ingest/README.md) converts DICOM images, in browsers and with Node. It is JavaScript around existing encoders such as OpenJPH and libjxl. It
  compares each result with the original, and returns the frames with their new header or a complete DICOM file.
- [HTJ2K decoder](htj2k/README.md) for images that do not arrive as 8-bit JPEG.
- [JPEG XL decoder](jxl/README.md) for JPEG files that were packed as JPEG XL. It reads no other JPEG XL files.
- Research notes on [loading stacks of 1,000 images](DELIVERY-RESEARCH.md), with [prototypes](bench/delivery/README.md), and on [formats for pathology
  slides](PATHOLOGY-RESEARCH.md), with [tests](bench/pathology/README.md).

Both decoders run as WebAssembly or native code.

## What each image becomes

| Arrives as | Stored as | What is kept |
|---|---|---|
| CT, MR, X-ray and most other images, uncompressed, in an older format or in lossless JPEG XL | HTJ2K | the pixels; those of lossy JPEG 2000 to within 1, from rounding |
| JPEG files with 8 bits, such as ultrasound and most pathology slides | JPEG XL | the JPEG file, byte for byte |
| HTJ2K, and JPEG XL made from JPEG files | the same format, coded again with the settings used here | the pixels, or the JPEG file |
| Segmentations (DICOM SEG) and floating-point maps | deflate, which browsers can read without a decoder | every pixel |
| Video, damaged files and a few rare kinds | not converted | the original |

[FORMATS.md](FORMATS.md) has the whole list, with the reasons.

## Findings so far

| In WebAssembly | HTJ2K decoder | JPEG XL decoder |
|---|---|---|
| Download, with brotli | 27 KB; nd-image-codecs: 34 KB, OpenJPH: 41 KB | 31 KB; libjxl: 241 KB |
| Time to decode | OpenJPH takes 4.1 times as long without loss, 2.8 times with loss | libjxl takes 2.4 to 2.8 times as long |
| Next fastest decoder | j2k takes 2.4 times as long without loss, OpenHTJ2K 1.8 times with loss | Chrome's own takes 1.3 to 2.6 times as long up to 640 × 480. At 2268 × 1512 it is faster, apparently with several threads |
| Memory, with the file and the image | 41 MB for a mammogram; OpenJPH: 68 MB | 2.2 MB for a tile of 512 × 512; libjxl: 4.7 MB |
| Of that in WebAssembly | 1.1 MB; OpenJPH: 28 MB | 1.4 MB; libjxl: 3.9 MB |
| All numbers | [htj2k/BENCHMARKS.md](htj2k/BENCHMARKS.md) | [jxl/BENCHMARKS.md](jxl/BENCHMARKS.md) |

For OpenJPH and libjxl each number is the best of several builds. The times are for one of many decodes in a row, as when a stack loads. The first decode after
opening a page takes longer, because the browser has not optimized the code yet: 3 to 10 ms for a CT image that later takes 0.40 ms, and 6 to 15 ms for a tissue
tile that later takes 1.9 ms.

Both decoders on the same tissue tiles of 512 × 512, averages of 12, which arrived as JPEG files of 86 KB:

| Time to decode | File | Full resolution | 1:2 | 1:4 | 1:8 |
|---|--:|--:|--:|--:|--:|
| JPEG XL, keeps the JPEG file | 73 KB | 1.9 ms | 1.4 ms | 0.83 ms | 0.27 ms |
| HTJ2K, lossless, keeps the pixels | 447 KB | 1.1 ms | 0.30 ms | 0.09 ms | 0.03 ms |
| HTJ2K, lossy, loses quality a second time | 73 KB | 1.5 ms | 0.51 ms | 0.13 ms | 0.04 ms |

In five sets of color images from JPEG files, lossless HTJ2K decodes 1.1 to 1.9 times as fast as JPEG XL at full resolution, and 2 to 11 times as fast for
subresolutions.

- Memory: with every decoder the file and the image are in JavaScript, 40 MB for this mammogram. Most decoders hold both in WebAssembly memory as well. The
  HTJ2K decoder does not, because it takes in the file and hands out the image in pieces. That saves 26 to 120 MB here, but only 0.5 to 1.7 MB for a CT image.
  An app that uses the image directly in WebAssembly memory needs one copy less with the others.
- One format is not enough. JPEG XL makes JPEG files 8 to 28% smaller, while HTJ2K without loss would make them 3 to 5 times as large. Decoding takes 1.2 to
  1.4 times as long as Chrome needs for the JPEG file. [More on that](jxl/README.md#one-format-or-two).
- The speed comes from the design, not from the language: a C++ copy of the first block decoder was 3 to 6% faster than the one in Blood.
- Of 251 random files from the public Imaging Data Commons, 245 could be converted, to 41% of their size. The other 6 have no image.
- Segmentations are smaller with deflate than as HTJ2K, which takes 1.8 to 3.5 times the bytes. 29 uncompressed ones shrank by 96%. In return they have no
  subresolutions, and those that arrive as JPEG-LS can grow by up to 8%. [More on that](FORMATS.md#deflate).

## What is where

- `htj2k/`, `jxl/`: a Blood package each, with its README, benchmarks, tests and test data. They share no code.
- `web/`: the JavaScript host of each, `htj2k.mjs` and `jxl.mjs`. An application needs one of these, its module from `build/dist/`, and the `NOTICE` of
  its package.
- `ingest/`: from DICOM images to files for the decoders, in browsers and with Node. JavaScript, and a thin layer over the encoders in C++.
- `scripts/`: builds and checks. `scripts/build.sh` and `scripts/test.sh` do both decoders, or one with `htj2k` or `jxl` behind them. What they need first is
  under "Running it" in each README: [HTJ2K](htj2k/README.md#running-it), [JPEG XL](jxl/README.md#running-it). `scripts/build-ingest.sh` builds `ingest/`, and
  `scripts/test.sh ingest` checks it.
- `bench/`: comparisons with other decoders. Those for JPEG XL are in `bench/jxl/`.
- `docs/`: the pages. `node scripts/build-demo.mjs` brings them up to date after a build or a benchmark.
