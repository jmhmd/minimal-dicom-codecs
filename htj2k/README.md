# HTJ2K decoder

An HTJ2K (ITU-T T.814) frame decoder in [Blood](https://github.com/anomalyco/blood), tuned for browsers and small devices: baseline
WebAssembly SIMD, one thread, no imports, no unsafe code. It takes a codestream, lossless (5/3) or lossy (9/7), and hands out packed
pixels a few rows at a time, at full size or with width and height halved a number of times. For such a subresolution the beginning
of a frame is enough. There is no encoder.

Commands and paths such as `scripts/` and `bench/` start from the root of the repository, one folder up. `src/`, `testdata/` and `NOTICE` are here.

**Interactive demo:** [`docs/htj2k/`](../docs/htj2k/index.html) (served via GitHub Pages at [jmhmd.github.io/minimal-dicom-codecs/htj2k](https://jmhmd.github.io/minimal-dicom-codecs/htj2k/), or locally with `python3 -m http.server --directory docs`). Rebuild its static assets after a new build or benchmark run with `node scripts/build-demo.mjs`.

## Result

[BENCHMARKS.md](BENCHMARKS.md) compares this decoder with OpenJPH, OpenHTJ2K, PrimeJPEG, j2k and nd-image-codecs: speed and memory, in WebAssembly and
natively, with a line for every run. One command measures it all again.

- In WebAssembly this one is the fastest and takes the least memory on every frame there. The next best needs 2.4 times as long for lossless frames
  (j2k, compiled here because it has no such build; 1.6 times on the mammogram) and 1.8 times for lossy ones (OpenHTJ2K).
- Natively, on the M2, the same holds: j2k needs 1.6 times as long for lossless frames and OpenHTJ2K 1.4 times for lossy ones. The smallest lead on
  any frame is 1.25, over OpenHTJ2K for a large lossy one in colour.

The rest of this section is about OpenJPH, on more frames and in more engines.

Measured 25 December 2026 on an Apple M2 (node 26.8.2, macOS 27.2) with other programs running. Both decoders are WebAssembly. OpenJPH
is its SIMD build, compiled here from `27f647d8`. No phone was measured: see [On a phone](#on-a-phone).

### Memory

MB for one frame (`bench/memory.mjs`). An application holds the coded frame and the image in JavaScript, whatever the decoder. OpenJPH needs the frame in
WebAssembly memory as well, and leaves the whole image there, as its usual wrappers do. This one gets by with 256 KB of the frame at a time and a 64 KB
stripe of the image. *WebAssembly* counts the 16 KB pages that hold data after a decode, *in all* adds the frame and the image.

| | size | coded | image | WebAssembly: this | OpenJPH | in all: this | OpenJPH | ratio |
|---|---|--:|--:|--:|--:|--:|--:|--:|
| CT1 | 512x512 | 0.2 | 0.5 | 0.6 | 1.6 | 1.3 | 2.3 | 0.57 |
| MR1 | 512x512 | 0.2 | 0.5 | 0.6 | 1.7 | 1.4 | 2.5 | 0.56 |
| NM1 | 256x1024 | 0.1 | 0.5 | 0.3 | 1.2 | 0.9 | 1.8 | 0.50 |
| XA1 | 1024x1024 | 0.4 | 2.0 | 0.9 | 4.0 | 3.3 | 6.4 | 0.52 |
| RG3 | 1760x1760 | 0.8 | 5.9 | 1.1 | 9.3 | 7.9 | 16.0 | 0.49 |
| MG1 | 3064x4774 | 12.3 | 27.9 | 1.1 | 54.9 | 41.2 | 95.1 | 0.43 |
| US1 | 640x480 RGB | 0.2 | 0.9 | 0.8 | 3.2 | 1.9 | 4.2 | 0.45 |
| VL1 | 756x486 RGB | 0.3 | 1.1 | 1.2 | 3.9 | 2.6 | 5.2 | 0.50 |
| MR2, lossy | 1024x1024 | 0.1 | 2.0 | 0.6 | 3.3 | 2.7 | 5.4 | 0.50 |
| RG3, lossy | 1760x1760 | 0.04 | 5.9 | 0.9 | 7.6 | 6.9 | 13.5 | 0.51 |
| XA1, lossy | 1024x1024 | 0.03 | 2.0 | 0.7 | 3.2 | 2.7 | 5.2 | 0.52 |
| US1, lossy | 640x480 RGB | 0.2 | 0.9 | 0.9 | 3.3 | 1.9 | 4.4 | 0.43 |
| VL1, lossy | 756x486 RGB | 0.2 | 1.1 | 1.1 | 3.9 | 2.4 | 5.1 | 0.47 |

- **What it is good for:** large frames, and several workers, since WebAssembly memory never shrinks. For a CT image the difference is about 1 MB.
- **Other ways to use a decoder:** an application that draws the image straight from WebAssembly memory needs no copy of it in JavaScript with OpenJPH. With
  `decodeRows` the image does not have to be whole anywhere with this decoder. The module in OpenJPH's own repository hands out single rows, too: see
  BENCHMARKS.md.
- **What grows:** the WebAssembly memory grows with the width of a frame, hardly with its height, and beyond 256 KB not with its coded size.
- **Cross-check:** decoding MG1 raised the peak size of the process by 42 MB with this decoder and by 96 with OpenJPH, and with the others also by what
  BENCHMARKS.md says in all, give or take 3 MB. Only Cornerstone's package took 29 MB more. What the engine needs to optimise the module is not in these numbers.

### Speed

Milliseconds per frame, medians, with the pixels copied out to a JavaScript array.

| | V8: this | OpenJPH | ratio | Safari's engine: this | OpenJPH | ratio | V8, efficiency cores: this | OpenJPH | ratio |
|---|--:|--:|--:|--:|--:|--:|--:|--:|--:|
| CT1 | 0.40 | 1.62 | 4.0x | 0.44 | 1.72 | 3.9x | 3.1 | 10.2 | 3.3x |
| MR1 | 0.42 | 1.75 | 4.1x | 0.43 | 1.75 | 4.1x | 3.3 | 11.0 | 3.3x |
| NM1 | 0.42 | 1.51 | 3.6x | 0.42 | 1.51 | 3.6x | 3.1 | 9.7 | 3.2x |
| XA1 | 1.40 | 5.95 | 4.3x | 1.42 | 6.05 | 4.3x | 10.7 | 39.8 | 3.7x |
| RG3 | 3.17 | 13.57 | 4.3x | 3.24 | 13.88 | 4.3x | 23.9 | 91.9 | 3.8x |
| MG1 | 21.2 | 93.7 | 4.4x | 21.5 | 96.2 | 4.5x |  |  |  |
| US1 | 0.84 | 3.04 | 3.6x | 0.83 | 3.01 | 3.6x | 6.2 | 19.7 | 3.2x |
| VL1 | 1.21 | 4.58 | 3.8x | 1.22 | 4.51 | 3.7x | 9.2 | 29.4 | 3.2x |
| MR2, lossy | 1.97 | 5.41 | 2.8x | 1.90 | 5.46 | 2.9x | 14.8 | 35.2 | 2.4x |
| RG3, lossy | 2.81 | 7.90 | 2.8x | 2.77 | 8.37 | 3.0x | 23.3 | 55.6 | 2.4x |
| XA1, lossy | 1.29 | 3.34 | 2.6x | 1.27 | 3.46 | 2.7x | 11.0 | 21.2 | 1.9x |
| US1, lossy | 1.22 | 3.73 | 3.1x | 1.21 | 3.73 | 3.1x | 9.4 | 23.9 | 2.5x |
| VL1, lossy | 1.91 | 5.35 | 2.8x | 1.87 | 5.31 | 2.9x | 15.6 | 35.0 | 2.2x |

The efficiency cores, at the low clock that macOS gives background work, stand in for a slow phone. The times vary by a fifth
from one hour to the next, the ratios hardly.

The first frames cost more, because the engine has not optimised the module yet (`bench/cold.mjs`; V8, medians of fresh processes):

| ms | load | 1st | 2nd | 6th | OpenJPH: load | 1st | 2nd | 6th |
|---|--:|--:|--:|--:|--:|--:|--:|--:|
| CT1 | 0.4 | 2.6 | 1.1 | 0.7 | 2.3 | 6.8 | 2.6 | 1.8 |
| RG3 | 0.4 | 8.5 | 3.5 | 3.3 | 2.3 | 22.4 | 15.5 | 13.6 |
| CT1, efficiency cores | 2.1 | 15.7 | 7.5 | 3.4 | 11.2 | 43.6 | 19.7 | 10.1 |
| RG3, efficiency cores | 2.1 | 54.5 | 25.9 | 23.6 | 11.7 | 140.3 | 93.6 | 90.7 |

### Subresolutions

Halved once, twice and so on, from just the bytes that this takes. These frames are RPCL without tile-part lengths in their headers.

| | size | bytes needed | of the frame | ms: this | OpenJPH | ratio | MB used: this | OpenJPH |
|---|---|--:|--:|--:|--:|--:|--:|--:|
| CT1 | 256x256 | 57,070 | 31% | 0.12 | 0.42 | 3.5x | 0.5 | 0.8 |
| | 128x128 | 16,875 | 9% | 0.04 | 0.11 | 3.0x | 0.4 | 0.5 |
| RG3 | 880x880 | 245,373 | 28% | 0.88 | 3.66 | 4.2x | 0.6 | 3.0 |
| | 440x440 | 67,640 | 8% | 0.26 | 1.01 | 3.8x | 0.5 | 1.2 |
| MG1 | 1532x2387 | 3,293,735 | 26% | 5.53 | 23.47 | 4.2x | 0.9 | 14.9 |
| | 766x1194 | 819,853 | 6% | 1.54 | 5.93 | 3.9x | 0.6 | 4.4 |
| | 383x597 | 216,106 | 2% | 0.45 | 1.51 | 3.3x | 0.4 | 1.7 |
| US1 | 320x240 RGB | 60,435 | 36% | 0.25 | 0.97 | 3.8x | 0.7 | 1.8 |
| | 160x120 RGB | 19,587 | 12% | 0.08 | 0.27 | 3.5x | 0.5 | 1.1 |
| RG3, lossy | 880x880 | 35,285 | 90% | 1.18 | 2.99 | 2.5x | 0.6 | 2.7 |
| | 440x440 | 24,247 | 62% | 0.37 | 0.96 | 2.6x | 0.4 | 1.1 |

On the efficiency cores the lead is 2.6 to 3.7x for lossless frames and 2.0 to 2.1x for lossy ones.

### Kakadu

Kakadu is generally held to be the fastest implementation. It was not run here: its licence terms of March 2026 forbid making the software
available to AI tools (13.1(b)), and an AI assistant works on this project. With a copy of your own, `bench/kakadu.mjs` compares pixels and times.
It times this decoder as WebAssembly and natively. Run it yourself, outside an assistant's session. So far it has only been tried with a stand-in for Kakadu.

Its published HTJ2K numbers are all for native x86 programs, most of them with many threads. The closest match to what can be measured here is
3840x2160 with three components of 12 bits, in billions of samples per second:

| | lossless, 6.5 bits per sample | lossy 9/7, 2 bits per pixel |
|---|--:|--:|
| Kakadu, 8 threads on the 4 cores of an i7-6700 of 2015 ([paper](https://kakadusoftware.com/wp-content/uploads/icip2019.pdf), 2019) | 1.7 | 3.1 |
| the same for each core | 0.42 | 0.78 |
| this, WebAssembly, one fast core of an M2 of 2022 | 0.70 | 0.59 |
| this, natively, the same core | 0.86 | 0.75 |
| OpenJPH, WebAssembly, the same core | 0.17 | 0.21 |

So for lossless frames one new core running this natively does twice as much as one old core running Kakadu, and for lossy ones about as much. How the two compare on
equal hardware is open: a core of an M2 is well ahead of one of 2015, but Kakadu used vectors twice as wide. The contents differ too: the image used here is made up of soft
shapes and noise.

Three published comparisons have Kakadu next to open decoders, all native and on one thread. The first two come from authors of a competing decoder, and time
whole programs:

| | Kakadu | OpenJPH | PrimeJPEG | j2k |
|---|--:|--:|--:|--:|
| [PrimeJPEG](https://github.com/alam00000/PrimeJPEG#benchmarks), December 2026: 1,591 files, seconds, Intel Xeon 8581C | 60 | 85 | 47 | 132 |
| the same, AMD EPYC 9B45 | 46 | 68 | 37 | 92 |
| [j2k](https://github.com/frames-sg/j2k/blob/main/book/performance.md): one 4096x2048 RGB frame, lossless, ms, Apple M5 Max | 64 | | | 45 |
| the same, lossy | 47 | | | 38 |
| [OpenEXR](https://github.com/user-attachments/files/17349244/openexr%2Bht-v10.pdf), 2024: lossless 16-bit floats, x86, OpenJPH = 1 | 0.6 | 1 | | |

So Kakadu decodes 1.4 to 1.7 times as fast as OpenJPH on x86, and two Rust decoders claim to beat it. One of them is j2k, on a processor of the same family as here. If its
numbers hold, this decoder is probably ahead of Kakadu natively on such processors, since j2k takes 1.6 times as long as this one. Only a direct comparison can tell. No
numbers for Kakadu in a browser were found.

### Size

| Whole-frame module | bytes | gzip -9 | brotli |
|---|--:|--:|--:|
| this, `build/dist/htj2k.wasm` | 55,099 | 27,167 | 24,241 |
| OpenJPH SIMD, compiled here for speed, with a one-function wrapper (`bench/ref/ojph_frame.cpp`) | 208,760 | 68,485 | 56,522 |
| OpenJPH SIMD, the module in its repository | 121,249 | 41,734 | 35,155 |

The host, `web/htj2k.mjs`, adds 3 KB gzipped, not minified. OpenJPH's own module needs 6 KB of JavaScript.

## Using it

`web/htj2k.mjs` is the host. Ship it with `build/dist/htj2k.wasm`, and `NOTICE` with both: some tables derive from OpenJPH.

```js
import { createDecoder } from "./htj2k.mjs";

const decoder = await createDecoder(fetch("htj2k.wasm")); // or bytes, or a compiled WebAssembly.Module
const { width, height, components, bits, signed, pixels } = decoder.decode(bytes);
```

- `decode(bytes, { reduce, rgb, target })` returns the pixels in a new typed array, or in `target`, a buffer or typed array of yours with enough room.
  `decode(bytes, target)` will do, too. Components are interleaved, as 8-bit integers for up to 8 bits per sample, 16-bit ones for up to 16, and
  32-bit ones above. `reduce` halves width and height that many times, rounded up. A frame allows as many as its `levels`; more give the smallest size.
  Samples come as they are stored: YCbCr stays YCbCr, with colour of half the width or height repeated to the full size (`subsampled` tells).
  `rgb: true` turns it into RGB in the same pass (0.15 ms more for 640x480 on an M2). It changes nothing for frames whose own colour transform already gives RGB,
  and for those without three components.
- `breakpoints(bytes)` tells how many of its first bytes a frame needs for each size: `breakpoints(bytes)[reduce]`. It works with the
  beginning of a frame too. What that does not tell is `undefined`.
- `decodeRows(bytes, use, { reduce, rgb })` calls `use(rows, y, info)` for one stripe after another and keeps nothing: `rows` are the bytes of some whole rows
  from row `y` on, and only valid during the call. With `texSubImage2D` in there, a frame can go to the screen without ever being whole in JavaScript's memory.
- `info(bytes, { reduce })` reads the header only.
- `release()` lets go of the module's memory, which otherwise stays as large as the largest frame needed, and resolves when the
  decoder is ready for the next one. Only a page's main thread has to wait for that, for older versions of Chrome.

A bad frame throws a `FrameError` whose `reason` is `damaged`, `unsupported`, `out of memory`, or `incomplete` if it ends before the size asked
for is complete; the decoder can go on with the next one. A frame with any bad block fails as a whole, but `decodeRows` may already have handed out rows by then. Decoding
is synchronous, so use a worker, and one decoder in each: a compiled `Module` can be posted to all of them.

This shows an image as soon as its first 64 KB are there, as large as they allow, and then at full size:

```js
const part = async (from, to = "") => new Uint8Array(await (await fetch(url, { headers: { Range: `bytes=${from}-${to}` } })).arrayBuffer());
const start = await part(0, 65535), needed = decoder.breakpoints(start);
const reduce = needed.findIndex((n) => n <= start.length); // the largest size that is complete, or -1
if (reduce >= 0) show(decoder.decode(start, { reduce }));
if (reduce !== 0) {
  const rest = await part(start.length), bytes = new Uint8Array(start.length + rest.length);
  bytes.set(start);
  bytes.set(rest, start.length);
  show(decoder.decode(bytes));
}
```

The packets of a frame come size by size, the smallest first, if its progression order is RPCL, RLCP or LRCP, and also in the other two if it has one
component. DICOM prescribes RPCL for one of its HTJ2K transfer syntaxes ([1.2.840.10008.1.2.4.202](https://dicom.nema.org/medical/dicom/current/output/chtml/part05/sect_10.18.html)),
together with the lengths of all tile-parts in the header (TLM). If there is a tile-part for each size, `breakpoints` knows all sizes from the
header alone. Otherwise it knows each one once the header of its last packet is there. An encoder might divide its tile-parts in an odd way and
mislead the header's numbers. Then decoding says `incomplete`, and more of the frame helps.

It needs a browser with WebAssembly SIMD: Chrome 91, Firefox 89 or Safari 16.4 (iOS 16.4), or later. Older ones need another decoder.

Without the host: the module exports `memory`, `hb_decoder_size`, `hb_frame_info`, `hb_window`, `hb_breakpoints` and `hb_frame`, and has no allocator.

1. Give it `hb_decoder_size()` zeroed bytes (110 KB) as `state`, aligned to 16. Reuse them for every frame.
2. `hb_frame_info(state, data, data_len, reduce, info, 13, rgb)` writes thirteen 32-bit words: width, height, components, bit depth, signed,
   bytes of output, 32-bit words of scratch memory, how often the frame can be halved, how often it will be, how many of its first bytes this
   takes, or 0 if the header does not tell, two for `hb_window`, and 1 for colour of half the width plus 2 for half the height. `rgb` is 1 to turn YCbCr into RGB, or 0.
   The beginning of a frame is enough, if the header is complete.
3. `hb_frame(state, data, data_len, scratch, scratch_words, out, out_len)` writes as many whole rows as fit in `out`, or all that
   are left. Call it until the image is complete, and leave `data` and `scratch` alone in between. `scratch` should be aligned to 16 too: lossy frames
   take longer if it is not.
4. `hb_breakpoints(state, data, data_len, scratch, scratch_words, ends, 33)`, after `hb_frame_info` with `reduce` 0, writes the bytes needed for
   each size, the full one first, or 0. Call `hb_frame_info` again before decoding.

They return 0, or 1 for a damaged frame, 2 for an unsupported one, 3 for too little memory, 4 if the data ends too early. After a 4 the same call can be
repeated with more data behind the old. A trap means a bug here: no input should cause one, and the host should then discard the instance.

There are two ways to save memory. `hb_window(state, base, total)`, called after `hb_frame_info`, says that `data` only has the part of the frame from byte
`base` on, and how many bytes there are in all. Word 11 of `info` tells how large that part should be, or has 0xffffffff if it has to be all. And word 10
tells how much scratch memory does as long as samples fit in 16 bits, as in most frames.

`hb_frame` can then return three more numbers, and `hb_breakpoints` the first of them. What they ask for is at the end of the scratch memory, from word
`scratch_words - 66` on. The first of these words is how many rows `hb_frame` finished before it had to ask, so go on behind them in `out`. Do what is asked, call
`hb_window` again if `data` has changed, and then the same function.

- 5: `data` has to start with the byte that the second word names, or if it does already, to go on for longer.
- 6: it needs some blocks. The second word says how many, and then there are two words for each: its first byte and its length. Put them into `data` one after
  another, with 0xffffffff for `base`.
- 7: 16 bits are not enough. Give it all of the scratch memory, with what it had at its start.

Natively the same functions are in `build/libhtj2k_blood.a`, declared in `build/htj2k.h`. `bench/ref/blood_frame.cpp` shows how to call them.

## What it accepts

One tile with its origin at 0,0; up to 4 components of the same depth, up to 16 bits, all of one size, or three of which the last two have half the
width, half the height or both (4:2:2, 4:4:0, 4:2:0), in up to 15 levels; one quality layer; HT blocks only; any number
of tile-parts; precincts of any size; the 5/3 and 9/7 wavelets; the RCT and ICT colour transforms; LRCP, RLCP and RPCL, and PCRL and CPRL with one
precinct per resolution; up to 65,535 samples wide and high, and 2^27 in all. Anything else is refused as unsupported: several tiles or layers,
other subsampling, per-component coding styles, regions of interest, changes of the order, packed packet headers, HT blocks mixed with older ones, and
the transforms of Part 2.

Grey frames without loss may have up to 32 bits, as maps of radiation dose do. What counts is how large the values are. Those of up to 25 bits always
decode, unless code blocks are 1,024 samples wide, and the 24 real dose maps tested needed at most 22. Beyond that a frame is refused as unsupported if
32-bit numbers might not be enough on the way: some frames from 26 bits on, nearly all above 30. Unsigned values from 2^31 on, which OpenJPH's encoder
writes as negative ones, only come out right at full size.

Lossless output is exact. Lossy output may differ from OpenJPH's by 1, because the two round differently in 32-bit floats.
In the checked files at most 3.9% of the samples differ, and over 2,000 random frames the squared error against the originals came out
within 0.03% of OpenJPH's. The native build can differ from the module by 1 as well, since it multiplies and adds with a single rounding.

## Public test suites

`scripts/conformance.mjs` runs the 157 HTJ2K streams of seven public suites through the module and the native library. Both decode 97 of them, and
all of those come out as their suite demands. The other 60 have something that is ruled out above, and are refused as unsupported.

| | streams | decoded | judged by |
|---|--:|--:|---|
| [JPEG committee](https://gitlab.com/wg1/htj2k-codestreams): HTJ2K sets of ISO/IEC 15444-4 | 41 | 6 | reference images, with the largest and the mean error that the standard allows for each |
| JPEG committee: JPH files | 20 | 18 | exactly what OpenJPEG makes of the JP2 originals, or for shortened ones the errors that the committee published |
| [OpenJPH](https://github.com/aous72/jp2k_test_codestreams) | 70 | 48 | the original images: exactly, or if lossy with the errors of OpenJPH, give or take 1% |
| [Cornerstone](https://github.com/cornerstonejs/codecs) | 17 | 17 | its checksums and the original images |
| [Cornerstone3D](https://github.com/cornerstonejs/cornerstone3D): DICOM files | 2 | 2 | the same files, uncompressed |
| [OpenJPEG](https://github.com/uclouvain/openjpeg-data) | 4 | 4 | the original images, or if lossy the errors of OpenJPEG |
| [Grok](https://github.com/GrokImageCompression/grok-test-data) | 3 | 2 | the same |

This is not a compliance class of the standard: those want all of the committee's streams for a profile, and most have several layers or tiles, or
components in sizes that this decoder does not take. The code blocks inside can be checked all the same. `scripts/suite-blocks.sh` takes the 41 streams apart with OpenHTJ2K, which reads all of
them, and each of the 51,234 HT blocks comes out exactly as from OpenJPH's scalar decoder, natively and in WebAssembly.

The runner tests the limits, too: in 55 of the 97 images they notice a single sample that is off by one, and in the rest one wrong bit in every sample.

One of Cornerstone's streams, US1-color-nct, shows a mistake in its `openjphjs` (2.4.12): for colour without a colour transform, the encoder hands over the rows
of the interleaved image where OpenJPH expects those of single components. Its decoder does the same, so within Cornerstone nobody notices. Any other decoder,
this one included, shows such a frame scrambled, and Cornerstone scrambles the correct ones. Frames with the transform are fine.

## What the design does

Blocks:

1. Removes bit-stuffing from each stream once, into a flat buffer, so later reads are one load and a shift. That goes sixteen bytes at a time, with or without
   stuffing among them.
2. Reads the VLC data of four blocks side by side. Each block is a chain of dependent lookups; four fill the waiting time. Blocks of about the same
   width go together, so that all four last to the end of a row.
3. Decodes a whole row of quads, then computes that row's exponent predictors and the next row's contexts with SIMD.
4. Reads sixteen samples at a time, in 8-bit lanes for a row whose exponents are all 8 or less, as in most rows, and in 16-bit ones up to 15. OpenJPH and
   OpenHTJ2K rule 16 bits out when the block header allows more than about 14. Every block in the 16-bit medical files does, yet almost
   none needs them.
5. Queues MEL runs ahead of the VLC loop, which keeps that loop short enough for the engine's registers.
6. Stores its code tables in compact form and expands them on first use, into a single one of 16 KB.

Frames:

7. Reads all packet headers first, into three words per block. After that a row of the image is asked for, and every resolution
   takes just the steps that this row depends on. Each keeps one row of code blocks for its three bands, and 4 (5/3) or 6 (9/7)
   rows of its own image. So the coded frame passes through a window of 256 KB, first for the headers, then for up to 32 blocks at a time.
8. Keeps samples in 16 bits as long as that is certain to be enough: from the largest coefficient seen so far in each band it knows how
   large any sum can get. To bring 16-bit images within reach it subtracts the middle of the smallest resolution's range, which 5/3 passes
   through exactly. When 16 bits are not certain to be enough, it asks for more memory and widens everything there, in the middle of a frame if need be.
   Frames of more than 16 bits use 32 from the start, and are refused if the same bounds say that these might not be enough.
9. Does both steps of 5/3 in one sweep, or all four of 9/7, along rows and down columns, so each sample is loaded once for each. Where the blocks of a
   band have nothing but zeros in a row, it skips the band.
10. Gives colour of half the size levels of its own, and repeats its samples only in the rows that it hands out. So it costs about as much as its own samples do.
11. Folds the 9/7 scale factors into the step sizes, and undoes the colour transform, rounds, clamps and packs pixels in one
    pass, straight into the caller's stripe.
12. Checks bounds once per row in the innermost loops, in a form that lets Blood prove the checks inside unnecessary. `scripts/check-proofs.sh`
    makes sure that it still can.

The gain over OpenJPH is the design, not the language: a C++ copy of the first block decoder (`bench/ref/twin.cpp`) was 3 to 6%
faster than it. There is no C++ copy of the current design. Blood is here for memory safety.

### What Blood and the engines have to do with it

One source gives both builds. What helped:

- `blood profile htj2k --prove` lists every bounds check that is left. An `assert` in front of a loop, in the right form, removes those inside: see `src/wavelet.blood`.
- `std.os.target()` is a constant, so a condition on it costs nothing. Where one instruction on one side is many on the other, each build has its own few lines. Natively
  those are multiply-and-add in one step, and a store that interleaves three vectors.
- `@inline(always)` functions with constant arguments give several specialised loops from one text, such as 16-bit, 32-bit and float samples.
- `u8x16.from_array` with elements of other vectors becomes a single shuffle, where a table look-up would take a register and a load.
- V8 on arm64 makes a vector constant again each time it is used, with about ten instructions. The pattern of a shuffle is one, too, unless ARM has an instruction for that
  shuffle. Those that loops need are in tables that the compiler cannot see through, so they stay in registers. `scripts/plain-constants.py` rewrites the rest
  after the optimiser.
- V8 calls a function for `trailing_zeros` on ARM, and for every `memory.fill` and `memory.copy`. `leading_zeros` does as well for the one, and a few
  stores for the others.
- V8 compiles whole functions, and keeps running slow code until the optimised one is complete. The optimiser after LLVM would put nearly all of the block decoder
  into one function. `--no-inline` keeps out what only some frames need: the first frame takes 5 to 9% less, the others the same.
- LLVM merges two copies of a loop that differ in a constant into one with a test inside, unless each is in an `@inline(never)` function of its own.
- Storing a vector across a multiple of 16 bytes can take much longer on the M2, so all rows and buffers begin at such multiples.

What did not: building with a profile (`--pgo`: lossless frames up to 12% slower, lossy ones the same), `BLOOD_CPU` for this very processor (no difference),
link-time optimisation to remove checks, eight blocks side by side instead of four, 32-bit numbers in the reader (WebAssembly 0.7% faster, native 3.5% slower),
and functions of their own for parts that every frame needs (first frame up to 15% faster, all others 2% slower).

## On a phone

`scripts/bench-phone.sh` puts the benchmark and six frames into one page and serves it. Open the address that it prints on a phone
in the same network. The page also checks that both decoders give the same pixels. It was tried in Chrome and Firefox
on the Mac: there an earlier version of this decoder took 0.61 and 0.74 ms for CT1, OpenJPH 1.77 and 2.00.

## Known weak spots

- Lossy frames gain less than lossless ones, because less of their time goes to block decoding.
- Rows with exponents above 15 use scalar code, so 16-bit noise gains little, and more than 16 bits gain less than others: real dose maps take 0.40 of the
  time that OpenJPH needs. The refinement passes were not tuned.
- Measured and tuned on one arm64 machine. No x86 and no phone. OpenJPH has vector code for x86 but not for ARM, so natively it would do better there.
- OpenJPH's encoder declares no bit-planes at all for 1-bit images coded without a wavelet. This decoder calls such a frame damaged;
  OpenJPH decodes it.

## Checks

`scripts/test.sh htj2k` runs them all, in about 90 seconds. `TIMES=1` shows how long each takes.

- Whole frames, with the module that ships, in V8 and in Safari's engine: 178 match OpenJPH, 36 of them also compared with the image they were
  made from. The module refuses 287 files as unsupported, most of them conformance files. It agrees with OpenJPH that 16 are damaged, and
  refuses one more that OpenJPH accepts (a comment marker with an impossible length). One that OpenJPH fails on is decoded, but
  nothing confirms its pixels.
- Each of these frames is also decoded at every subresolution, 661 in all, from the whole frame and from just the bytes that `breakpoints` names, and
  compared with OpenJPH. One byte less must be refused as incomplete. At one more size, the 32nd halving, OpenJPH fails.
- Every frame is decoded three times: with both functions of the host, and in a single call with memory of exactly the promised size, full of rubbish.
  Nothing may be written behind it, and the stack must stay below half of its 32 KB (4.8 KB is the most seen).
- The native library has to agree with OpenJPH on the same frames, at every size.
- `scripts/fuzz-frames.mjs` draws images, coding options and formats at random, one in eight with subsampled colour and one in sixteen with more than 16 bits,
  has OpenJPH code them, and compares, natively too.
  RGB is checked against the formula, and against frames with a transform of their own. Half of each run is new. Lossless
  frames must give back the original; lossy ones may differ from OpenJPH's by 1, with the same squared error overall. Subresolutions of lossless frames
  must equal what the forward transform leaves of the original, which the script works out by itself.
- The [public test suites](#public-test-suites), if `scripts/fetch-suites.sh` has got them.
- Code blocks: every one must match OpenJPH's scalar decoder, natively and in wasm.
- Blood's own tests: blocks in random groups, damaged and cut-off frames and blocks, impossible headers, frames with too large samples, rows handed out in random
  portions, frames read through windows of a few bytes, 16-bit samples against 32-bit ones, and both wavelets against their definitions.
- `scripts/mutants.py` plants 219 bugs and expects each to be caught.
- `scripts/check-host.mjs` tests `web/htj2k.mjs`: every kind of input and output, every size, how much of a frame is copied for it, frames that are never in
  memory whole, tile-part lengths in all their forms, and what is left after errors.
- `scripts/check-safety.sh` rejects `std.Unsafe` and similar escape hatches, and `scripts/check-proofs.sh` bounds checks in the innermost loops.

## Running it

```sh
export PATH="$HOME/.blood/bin:$PATH"
scripts/build-refs.sh      # references, once
scripts/heldout.sh         # the held-out images that the tests use, once
scripts/build.sh htj2k     # Blood: the modules, the native library and what tests it
scripts/fetch-suites.sh    # the public test suites at fixed versions, once: 400 MB
scripts/suite-blocks.sh    # the code blocks of the JPEG committee's streams, once: 300 MB
scripts/test.sh htj2k
node scripts/conformance.mjs -v    # only the suites, with a line for each stream
scripts/build-rivals.sh    # the other decoders, once: fetches them at fixed versions; minutes the first time
python3 -I scripts/make-bench-frames.py               # the frames that the next one needs besides the test images, once
node bench/compare.mjs -m "what changed"              # all decoders, native and WebAssembly: writes htj2k/BENCHMARKS.md, in a minute and a half
node bench/frame.mjs bench FILE.j2c...                # whole frames against OpenJPH
taskpolicy -c background node bench/frame.mjs bench FILE.j2c...   # on the efficiency cores; compare only within one run
scripts/bench-safari.sh frame bench FILE.j2c...       # the same in Safari's engine, macOS only
scripts/bench-phone.sh                                # the same on a phone
node bench/frame.mjs bench -s 2 FILE.j2c...           # halved twice
node bench/kakadu.mjs PATH/TO/kdu_expand FILE.j2c...  # against your copy of Kakadu; not for AI assistants, see above
node bench/memory.mjs [-s 2] FILE.j2c...              # peak memory
node bench/cold.mjs FILE.j2c...                       # the first frames after loading
node bench/wasm.mjs bench corpus/raw/CT1.cb           # block decoders only
```

`.tools/` and `corpus/` are not in version control, and setting them up on a new machine is not scripted. `.tools/refs` holds
OpenJPH `27f647d8`, OpenHTJ2K `7a370ab8`, jedypod/htj2k `593b80dd` (as `htj2k-rs`) and openjphjs `bbf527c4` (test images). `scripts/build-rivals.sh` fetches
the other decoders by itself.
`.tools` also needs emsdk and a Python venv (`py`) with cmake, ninja and numpy. `bench/ref/dump_hook.py` patches a copy of OpenJPH to write
code blocks; `scripts/dump-one.sh` and `scripts/heldout.sh` use it to fill `corpus/`, and `scripts/corpus.py` tells what is in a file of it.
The suites have terms of their own, and the committee's files are only free for products that claim or test conformance, so none of this is in the repository.

`testdata/` is all that `blood test` needs: a few blocks of each corpus file (`scripts/make-fixtures.py`) and small frames
(`scripts/make-frames.mjs`).
