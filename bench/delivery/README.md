# Delivery tests

The scripts behind [DELIVERY-RESEARCH.md](../../DELIVERY-RESEARCH.md). They measure how fast stacks of HTJ2K images appear in Chrome, and what a small
overview file per stack could hold. They are prototypes for measuring, not code to put into an app.

## Setup, once

```sh
scripts/build-wasm.sh
bench/delivery/setup.sh
```

This needs Chrome, Node, Python 3, OpenSSL, and what the [main README](../../htj2k/README.md#running-it) says about `.tools`: OpenJPH's encoder and the test
images. It fetches 230 MB of public images, and packages at fixed versions, and checks that the images are the ones of the research. Everything goes into
`build/delivery` (390 MB), which git ignores and which you can delete at any time.

The tests use this repo's decoder as it is now: `web/htj2k.mjs` and `build/dist/htj2k.wasm`.

## Which command repeats what

| In the research | Command |
|---|---|
| Overview file: opening, dragging, jumping | `node bench/delivery/stack.mjs 50 10 stream overview-one overview-eight`<br>`node bench/delivery/stack.mjs 50 10 overview-starts overview-requests` |
| Overview file: size against error | `node bench/delivery/contents.mjs` |
| Overview file and large images: look | `node bench/delivery/pictures.mjs`, then see `build/delivery/pictures` |
| One slice: streaming or byte ranges | `node bench/delivery/stack.mjs 50 10 ranges stream` |
| Size of each resolution, and when all offsets are known | `node bench/delivery/offsets.mjs` |
| Cornerstone's defaults, and 4 downloads at once | `node bench/delivery/cornerstone.mjs open 50 10`<br>`node bench/delivery/cornerstone.mjs open 50 10 4` |
| Time from response to drawable image | `node bench/delivery/cornerstone.mjs loaders` |
| Load orders, and WebSocket against HTTP | `node bench/delivery/stack.mjs 50 10 pool-6 pool-6-high scheduler`<br>`node bench/delivery/stack.mjs 50 10 scheduler scheduler-ws` |
| Full-size lossy slices: error in HU | `node bench/delivery/hounsfield.mjs` |
| Priorities on Cloudflare's real edge | `node bench/delivery/edge.mjs h3 10 40 low:high auto:auto low:low`, and the same with `h2` |

- **Links:** `50 10` means a round trip of 50 ms and 10 Mbit/s. Slow 4G is `150 1.6`. The fast link is `20 100`; run one way at a time there.
- **Results** move by a few ms from run to run, and by more when the machine is busy. A dash means that the reader moved on before the picture came.
- **Network:** after the setup only `edge.mjs` uses the internet. It downloads public files from cdnjs.cloudflare.com.
- **All ways and options** are listed at the top of each script.

## Not here

- The search for the three public series, the GPU measurements, and the test of video previews, which are ruled out.
