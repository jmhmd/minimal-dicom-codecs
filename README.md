# Medical image decoders in Blood

Two small, fast decoders for browsers and native programs, written in [Blood](https://github.com/anomalyco/blood) without unsafe code: baseline WebAssembly
SIMD, one thread, no imports. Both give a smaller picture from just the beginning of a file. The files for them come from [`ingest()`](ingest/README.md), which
converts DICOM images with the usual encoders and checks every result.

| | [HTJ2K](htj2k/README.md) | [JPEG XL](jxl/README.md) |
|---|---|---|
| For | images without loss: radiology, fluorescence, slides that came as JPEG 2000; lossy ones too | JPEG files, packed without loss: ultrasound, most slides |
| Reads | up to 4 components and 16 bits, or grey and 32 bits without loss | JPEG XL files made from JPEG files, and no others |
| Smaller sizes | as many as the file has | 1:2, 1:4, 1:8 |
| Module and host, with gzip | 30 KB | 37 KB |
| In WebAssembly | 3.6 to 4.5 times as fast as OpenJPH without loss, 2.6 to 3.1 times with | 2.3 to 2.8 times as fast as libjxl |
| Benchmarks | [htj2k/BENCHMARKS.md](htj2k/BENCHMARKS.md) | [jxl/BENCHMARKS.md](jxl/BENCHMARKS.md) |

**Why two:** for files of the same size JPEG XL takes up to 1.5 times as long to decode as HTJ2K, and 2 to 13 times if only a picture of 1:2, 1:4 or 1:8 is
wanted. Images without loss would take much longer. But it packs JPEG files 8 to 28% smaller without changing them, while HTJ2K without loss would make them
3 to 5 times as large.
[More on that](jxl/README.md#one-format-or-two).

**Which for what:** [FORMATS.md](FORMATS.md) lists what each DICOM image format becomes, and what stays as it came.

**Demo** of the HTJ2K decoder: [jmhmd.github.io/htj2k-blood](https://jmhmd.github.io/htj2k-blood/). **Summary** of the JPEG XL decoder next to others:
[jmhmd.github.io/htj2k-blood/jxl](https://jmhmd.github.io/htj2k-blood/jxl/). Both come from `docs/`.

## What is where

- `htj2k/`, `jxl/`: a Blood package each, with its README, benchmarks, tests and test data. They share no code.
- `web/`: the JavaScript host of each, `htj2k.mjs` and `jxl.mjs`. An application needs one of these, its module from `build/dist/`, and the `NOTICE` of
  its package.
- `ingest/`: from DICOM images to files for the decoders, in browsers and with Node. JavaScript, and a thin layer over the encoders in C++.
- `scripts/`: builds and checks. `scripts/build.sh` and `scripts/test.sh` do both decoders, or one with `htj2k` or `jxl` behind them. What they need first is
  under "Running it" in each README: [HTJ2K](htj2k/README.md#running-it), [JPEG XL](jxl/README.md#running-it). `scripts/build-ingest.sh` builds `ingest/`, and
  `scripts/test.sh ingest` checks it.
- `bench/`: comparisons with other decoders. Those for JPEG XL are in `bench/jxl/`.
- `docs/`: the two pages.

## Research notes

- [DELIVERY-RESEARCH.md](DELIVERY-RESEARCH.md): how to show stacks of 1,000 HTJ2K images faster, with [prototypes](bench/delivery/README.md).
- [PATHOLOGY-RESEARCH.md](PATHOLOGY-RESEARCH.md): which formats suit an archive of pathology slides, with [tests](bench/pathology/README.md).
