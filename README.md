# htj2k-blood

An HTJ2K (ITU-T T.814) frame decoder in [Blood](https://github.com/anomalyco/blood), tuned for browsers and small devices: baseline
WebAssembly SIMD, one thread, no imports, no unsafe code. It takes a codestream, lossless (5/3) or lossy (9/7), and hands out packed
pixels a few rows at a time, at full size or with width and height halved a number of times. For a smaller size the beginning of a
frame is enough. There is no encoder.

## Result

[BENCHMARKS.md](BENCHMARKS.md) compares this decoder with OpenJPH, OpenHTJ2K, PrimeJPEG, j2k and nd-image-codecs: speed and memory, in WebAssembly and
natively, with a line for every run. One command measures it all again.

- In WebAssembly this one is the fastest and takes the least memory on every frame there. The next best needs twice as long for lossless frames
  (j2k, compiled here because it has no such build; 1.3 times on the mammogram) and 1.5 times for lossy ones (OpenHTJ2K).
- Natively, on the M2, the same holds: j2k needs 1.4 times as long for lossless frames and OpenHTJ2K 1.2 times for lossy ones. The smallest lead on
  any frame is 1.1, over PrimeJPEG for a small lossy one in colour.

The rest of this section is about OpenJPH, on more frames and in more engines.

Measured 24 December 2026 on an Apple M2 (node 26.8.2, macOS 27.2) with other programs running. Both decoders are WebAssembly. OpenJPH
is its SIMD build, compiled here from `27f647d8`. No phone was measured: see [On a phone](#on-a-phone).

### Memory

MB of WebAssembly memory for one frame (`bench/memory.mjs`). *Used* counts the 16 KB pages that hold data after a decode, *reserved*
all that was asked for. Both decoders need the coded frame there. OpenJPH also leaves the whole image there, as its usual wrappers do; this one a
64 KB stripe of it. The image that the application keeps is not counted for either. The module in OpenJPH's own repository hands out single rows.
It uses 1.9 times as much memory as this one, and is slower: see BENCHMARKS.md.

| | size | coded | used: this | OpenJPH | ratio | reserved: this | OpenJPH |
|---|---|--:|--:|--:|--:|--:|--:|
| CT1 | 512x512 | 0.2 | 0.7 | 1.6 | 0.43 | 0.9 | 4.7 |
| MR1 | 512x512 | 0.2 | 0.8 | 1.7 | 0.44 | 1.0 | 4.8 |
| NM1 | 256x1024 | 0.1 | 0.4 | 1.2 | 0.32 | 0.7 | 4.4 |
| XA1 | 1024x1024 | 0.4 | 1.1 | 4.0 | 0.29 | 1.6 | 6.8 |
| RG3 | 1760x1760 | 0.8 | 1.9 | 9.3 | 0.20 | 2.6 | 11.8 |
| MG1 | 3064x4774 | 12.3 | 13.3 | 54.9 | 0.24 | 15.0 | 58.3 |
| US1 | 640x480 RGB | 0.2 | 0.9 | 3.2 | 0.29 | 1.9 | 6.5 |
| VL1 | 756x486 RGB | 0.3 | 1.3 | 3.9 | 0.34 | 2.4 | 7.0 |
| MR2, lossy | 1024x1024 | 0.1 | 0.7 | 3.3 | 0.22 | 1.3 | 6.5 |
| RG3, lossy | 1760x1760 | 0.04 | 1.0 | 7.6 | 0.14 | 1.8 | 11.0 |
| XA1, lossy | 1024x1024 | 0.03 | 0.8 | 3.2 | 0.25 | 1.3 | 6.4 |
| US1, lossy | 640x480 RGB | 0.2 | 1.0 | 3.3 | 0.30 | 2.0 | 6.6 |
| VL1, lossy | 756x486 RGB | 0.2 | 1.3 | 3.9 | 0.35 | 2.3 | 6.9 |

The memory needed grows with the width of a frame and with its coded size, not with its area. Reserved pages that are never
written cost address space, not memory.

The engine needs memory too, mostly to optimise the module while the first frame decodes. In V8, one decode raised the peak size
of the process by 6.1 MB for CT1 (OpenJPH: 9.2), 17.5 for RG3 (40.3) and 51.7 for MG1 (117.9), with the application's image
in all of these.

### Speed

Milliseconds per frame, medians, with the pixels copied out to a JavaScript array.

| | V8: this | OpenJPH | ratio | Safari's engine: this | OpenJPH | ratio | V8, efficiency cores: this | OpenJPH | ratio |
|---|--:|--:|--:|--:|--:|--:|--:|--:|--:|
| CT1 | 0.47 | 1.58 | 3.4x | 0.48 | 1.67 | 3.5x | 3.6 | 10.2 | 2.9x |
| MR1 | 0.48 | 1.70 | 3.6x | 0.49 | 1.70 | 3.5x | 3.8 | 11.2 | 3.0x |
| NM1 | 0.47 | 1.47 | 3.1x | 0.48 | 1.46 | 3.1x | 3.5 | 9.6 | 2.7x |
| XA1 | 1.54 | 5.79 | 3.8x | 1.60 | 5.88 | 3.7x | 12.6 | 40.8 | 3.2x |
| RG3 | 3.52 | 13.18 | 3.7x | 3.67 | 13.52 | 3.7x | 27.5 | 89.7 | 3.3x |
| MG1 | 24.1 | 91.2 | 3.8x | 24.8 | 93.6 | 3.8x |  |  |  |
| US1 | 1.13 | 2.96 | 2.6x | 1.06 | 2.92 | 2.8x | 8.2 | 19.8 | 2.4x |
| VL1 | 1.54 | 4.46 | 2.9x | 1.46 | 4.40 | 3.0x | 11.6 | 29.2 | 2.5x |
| MR2, lossy | 2.22 | 5.25 | 2.4x | 2.17 | 5.32 | 2.5x | 17.2 | 35.8 | 2.1x |
| RG3, lossy | 3.40 | 7.65 | 2.2x | 3.34 | 8.18 | 2.5x | 28.3 | 55.6 | 2.0x |
| XA1, lossy | 1.38 | 3.24 | 2.4x | 1.35 | 3.38 | 2.5x | 11.7 | 22.4 | 1.9x |
| US1, lossy | 1.66 | 3.63 | 2.2x | 1.53 | 3.62 | 2.4x | 13.6 | 24.4 | 1.8x |
| VL1, lossy | 2.24 | 5.18 | 2.3x | 2.10 | 5.16 | 2.5x | 18.9 | 34.6 | 1.8x |

The efficiency cores, at the low clock that macOS gives background work, stand in for a slow phone. The times vary by a fifth
from one hour to the next, the ratios hardly. For RGB frames an earlier version of this table had OpenJPH 10 to 15% slower than it needs to be: the wrapper
here packed its colours one by one.

The first frames cost more, because the engine has not optimised the module yet (`bench/cold.mjs`; V8, medians of fresh processes):

| ms | load | 1st | 2nd | 6th | OpenJPH: load | 1st | 2nd | 6th |
|---|--:|--:|--:|--:|--:|--:|--:|--:|
| CT1 | 0.4 | 2.6 | 1.3 | 0.6 | 2.3 | 6.9 | 2.6 | 1.9 |
| RG3 | 0.4 | 8.8 | 3.8 | 3.7 | 2.3 | 22.4 | 15.6 | 13.3 |
| CT1, efficiency cores | 1.9 | 16.5 | 9.1 | 3.8 | 12.2 | 41.2 | 19.7 | 11.1 |
| RG3, efficiency cores | 1.9 | 56.6 | 27.9 | 27.3 | 11.3 | 139.2 | 99.6 | 91.5 |

### Smaller sizes

Halved once, twice and so on, from just the bytes that this takes. These frames are RPCL without tile-part lengths in their headers.

| | size | bytes needed | of the frame | ms: this | OpenJPH | ratio | MB used: this | OpenJPH |
|---|---|--:|--:|--:|--:|--:|--:|--:|
| CT1 | 256x256 | 57,070 | 31% | 0.13 | 0.41 | 3.1x | 0.5 | 0.8 |
| | 128x128 | 16,875 | 9% | 0.04 | 0.11 | 2.6x | 0.4 | 0.5 |
| RG3 | 880x880 | 245,373 | 28% | 1.00 | 3.55 | 3.5x | 0.9 | 3.0 |
| | 440x440 | 67,640 | 8% | 0.30 | 0.98 | 3.3x | 0.7 | 1.2 |
| MG1 | 1532x2387 | 3,293,735 | 26% | 6.30 | 22.83 | 3.6x | 4.8 | 14.9 |
| | 766x1194 | 819,853 | 6% | 1.72 | 5.76 | 3.4x | 1.6 | 4.4 |
| | 383x597 | 216,106 | 2% | 0.51 | 1.48 | 2.9x | 0.8 | 1.7 |
| US1 | 320x240 RGB | 60,435 | 36% | 0.35 | 0.94 | 2.7x | 0.7 | 1.8 |
| | 160x120 RGB | 19,587 | 12% | 0.10 | 0.26 | 2.5x | 0.5 | 1.1 |
| RG3, lossy | 880x880 | 35,285 | 90% | 1.27 | 2.91 | 2.3x | 0.8 | 2.7 |
| | 440x440 | 24,247 | 62% | 0.39 | 0.94 | 2.4x | 0.6 | 1.1 |

On the efficiency cores the lead is 2.1 to 3.2x for lossless frames and 1.9 to 2.0x for lossy ones.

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
| this, WebAssembly, one fast core of an M2 of 2022 | 0.54 | 0.50 |
| this, natively, the same core | 0.82 | 0.72 |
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
numbers hold, this decoder is probably ahead of Kakadu natively on such processors, since j2k takes 1.4 times as long as this one. Only a direct comparison can tell. No
numbers for Kakadu in a browser were found.

### Size

| Whole-frame module | bytes | gzip -9 | brotli |
|---|--:|--:|--:|
| this, `build/dist/htj2k.wasm` | 36,336 | 19,115 | 17,392 |
| OpenJPH SIMD, compiled here for speed, with a one-function wrapper (`bench/ref/ojph_frame.cpp`) | 205,937 | 67,358 | 55,530 |
| OpenJPH SIMD, the module in its repository | 121,249 | 41,734 | 35,155 |

The host, `web/htj2k.mjs`, adds 3 KB gzipped, not minified. OpenJPH's own module needs 6 KB of JavaScript.

## Using it

`web/htj2k.mjs` is the host. Ship it with `build/dist/htj2k.wasm`, and `NOTICE` with both: some tables derive from OpenJPH.

```js
import { createDecoder } from "./htj2k.mjs";

const decoder = await createDecoder(fetch("htj2k.wasm")); // or bytes, or a compiled WebAssembly.Module
const { width, height, components, bits, signed, pixels } = decoder.decode(bytes);
```

- `decode(bytes, { reduce, target })` returns the pixels in a new typed array, or in `target`, memory that you own. Components are
  interleaved, as 8-bit integers for up to 8 bits per sample and 16-bit ones above. `reduce` halves width and height that many times,
  rounded up. A frame allows as many as its `levels`; more give the smallest size.
- `breakpoints(bytes)` tells how many of its first bytes a frame needs for each size: `breakpoints(bytes)[reduce]`. It works with the
  beginning of a frame too. What that does not tell is `undefined`.
- `decodeRows(bytes, use, { reduce })` calls `use(rows, y, info)` for one stripe after another and keeps nothing. With `texSubImage2D` in
  there, a frame can go to the screen without ever being whole in JavaScript's memory.
- `info(bytes, { reduce })` reads the header only.
- `release()` lets go of the module's memory, which otherwise stays as large as the largest frame needed, and resolves when the
  decoder is ready for the next one.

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

Without the host: the module exports `memory`, `hb_decoder_size`, `hb_frame_info`, `hb_breakpoints` and `hb_frame`, and has no allocator.

1. Give it `hb_decoder_size()` zeroed bytes (244 KB) as `state`, aligned to 16. Reuse them for every frame.
2. `hb_frame_info(state, data, data_len, reduce, info, 16)` writes ten 32-bit words: width, height, components, bit depth, signed,
   bytes of output, 32-bit words of scratch memory, how often the frame can be halved, how often it will be, and how many of its first bytes this
   takes, or 0 if the header does not tell.
3. `hb_frame(state, data, data_len, scratch, scratch_words, out, out_len)` writes as many whole rows as fit in `out`, or all that
   are left. Call it until the image is complete, and leave `data` and `scratch` alone in between. `scratch` should be aligned to 16 too: lossy frames
   take longer if it is not.
4. `hb_breakpoints(state, data, data_len, scratch, scratch_words, ends, 33)`, after `hb_frame_info` with `reduce` 0, writes the bytes needed for
   each size, the full one first, or 0. Call `hb_frame_info` again before decoding.

They return 0, or 1 for a damaged frame, 2 for an unsupported one, 3 for too little memory, 4 if the data ends too early. After a 4 the same call can be
repeated with more data behind the old. A trap means a bug here: no input should cause one, and the host should then discard the instance.

Natively the same functions are in `build/libhtj2k_blood.a`, declared in `build/htj2k.h`. `bench/ref/blood_frame.cpp` shows how to call them.

## What it accepts

One tile with its origin at 0,0; up to 4 components of up to 16 bits, not subsampled; one quality layer; HT blocks only; any number
of tile-parts; the 5/3 and 9/7 wavelets; the RCT and ICT colour transforms; LRCP, RLCP and RPCL, and PCRL and CPRL with one precinct
per resolution; up to 2^27 samples. Anything else is refused as unsupported: several tiles or layers, subsampling, per-component
coding styles, regions of interest, non-linear transforms, packed packet headers.

Lossless output is exact. Lossy output may differ from OpenJPH's by 1, because the two round differently in 32-bit floats.
In the checked files at most 3.9% of the samples differ, and over 2,000 random frames the squared error against the originals came out
within 0.03% of OpenJPH's. The native build can differ from the module by 1 as well, since it multiplies and adds with a single rounding.

## What the design does

Blocks:

1. Removes bit-stuffing from each stream once, into a flat buffer, so later reads are one load and a shift.
2. Reads the VLC data of four blocks side by side. Each block is a chain of dependent lookups; four fill the waiting time.
3. Decodes a whole row of quads, then computes that row's exponent predictors and the next row's contexts with SIMD.
4. Reads sixteen samples at a time, in 8-bit lanes for a row whose exponents are all 8 or less, as in most rows, and in 16-bit ones up to 15. OpenJPH and
   OpenHTJ2K rule 16 bits out when the block header allows more than about 14. Every block in the 16-bit medical files does, yet almost
   none needs them.
5. Queues MEL runs ahead of the VLC loop, which keeps that loop short enough for the engine's registers.
6. Stores its code tables in compact form and expands them on first use, into a single one of 16 KB.

Frames:

7. Reads all packet headers first, into three words per block. After that a row of the image is asked for, and every resolution
   takes just the steps that this row depends on. Each keeps one row of code blocks for its three bands, and 4 (5/3) or 6 (9/7)
   rows of its own image.
8. Keeps samples in 16 bits as long as that is certain to be enough: from the largest coefficient seen so far in each band it knows how
   large any sum can get. To bring 16-bit images within reach it subtracts the middle of the smallest resolution's range, which 5/3 passes
   through exactly. When 16 bits are not certain to be enough, it widens everything where it is, in the middle of a frame if need be.
9. Does both steps of 5/3 in one sweep, or all four of 9/7, along rows and down columns, so each sample is loaded once for each.
10. Folds the 9/7 scale factors into the step sizes, and undoes the colour transform, rounds, clamps and packs pixels in one
    pass, straight into the caller's stripe.
11. Checks bounds once per row in the innermost loops, in a form that lets Blood prove the checks inside unnecessary. `scripts/check-proofs.sh`
    makes sure that it still can.

The gain over OpenJPH is the design, not the language: a C++ copy of the first block decoder (`bench/ref/twin.cpp`) was 3 to 6%
faster than it. There is no C++ copy of the current design. Blood is here for memory safety.

### What Blood and the engines have to do with it

One source gives both builds. What helped:

- `blood profile htj2k --prove` lists every bounds check that is left. An `assert` in front of a loop, in the right form, removes those inside: see `src/wavelet.blood`.
- `std.os.target()` is a constant, so a condition on it costs nothing. Where one instruction on one side is many on the other, each build has its own few lines. Natively
  those are multiply-and-add in one step, a store that interleaves three vectors, and the four blocks of the reader written out one after the other.
- `@inline(always)` functions with constant arguments give several specialised loops from one text, such as 16-bit, 32-bit and float samples.
- `u8x16.from_array` with elements of other vectors becomes a single shuffle, where a table look-up would take a register and a load.
- V8 on arm64 makes a vector constant again each time it is used. Those that loops need are in tables that the compiler cannot see through, so they stay in registers.
  `scripts/plain-constants.py` rewrites the rest after the optimiser.
- Storing a vector across a multiple of 16 bytes can take much longer on the M2, so all rows and buffers begin at such multiples.

What did not: building with a profile (`--pgo`: lossless frames up to 12% slower, lossy ones the same), `BLOOD_CPU` for this very processor (no difference), link-time
optimisation to remove checks, eight blocks side by side instead of four, 32-bit numbers in the reader (WebAssembly 0.7% faster, native 3.5% slower), and the four blocks written out in
WebAssembly too (1.6% faster, but 1.9 KB more).

## On a phone

`scripts/bench-phone.sh` puts the benchmark and six frames into one page and serves it. Open the address that it prints on a phone
in the same network. The page also checks that both decoders give the same pixels. It was tried in Chrome and Firefox
on the Mac: there an earlier version of this decoder took 0.61 and 0.74 ms for CT1, OpenJPH 1.77 and 2.00.

## Known weak spots

- The coded frame is copied into WebAssembly memory as a whole. In a large frame that is most of what is used: 12.3 of 13.3 MB for MG1. For a
  smaller size the host only copies what that takes, or up to twice as much if the header does not tell.
- Lossy frames gain less than lossless ones, because less of their time goes to block decoding.
- Two and four components are interleaved byte by byte, which is slow.
- Rows with exponents above 15 use scalar code, so 16-bit noise gains little. The refinement passes were not tuned.
- Measured and tuned on one arm64 machine. No x86 and no phone. OpenJPH has vector code for x86 but not for ARM, so natively it would do better there.
- OpenJPH's encoder declares no bit-planes at all for 1-bit images coded without a wavelet. This decoder calls such a frame damaged;
  OpenJPH decodes it.

## Checks

`scripts/test.sh` runs them all, in under a minute. `TIMES=1` shows how long each takes.

- Whole frames, with the module that ships, in V8 and in Safari's engine: 160 match OpenJPH, 32 of them also compared with the image they were
  made from. The module refuses 303 files as unsupported, most of them conformance files. It agrees with OpenJPH that 14 are damaged, and
  refuses one more that OpenJPH accepts (a comment marker with an impossible length). One that OpenJPH fails on is decoded, but
  nothing confirms its pixels.
- Each of these frames is also decoded at every smaller size, 619 in all, from the whole frame and from just the bytes that `breakpoints` names, and
  compared with OpenJPH. One byte less must be refused as incomplete. At one more size, the 32nd halving, OpenJPH fails.
- Every frame is decoded three times: with both functions of the host, and in a single call with memory of exactly the promised size, full of rubbish.
  Nothing may be written behind it, and the stack must stay below half of its 32 KB (4.2 KB is the most seen).
- The native library has to agree with OpenJPH on the same frames, at every size.
- `scripts/fuzz-frames.mjs` draws images, coding options and formats at random, has OpenJPH code them, and compares, natively too. Half of each run is new. Lossless
  frames must give back the original; lossy ones may differ from OpenJPH's by 1, with the same squared error overall. Smaller sizes of lossless frames
  must equal what the forward transform leaves of the original, which the script works out by itself.
- Code blocks: every one must match OpenJPH's scalar decoder, natively and in wasm.
- Blood's own tests: blocks in random groups, damaged and cut-off frames and blocks, impossible headers, rows handed out in random
  portions, 16-bit samples against 32-bit ones, and both wavelets against their definitions.
- `scripts/mutants.py` plants 107 bugs and expects each to be caught.
- `scripts/check-host.mjs` tests `web/htj2k.mjs`: every kind of input and output, every size, how much of a frame is copied for it, tile-part lengths in
  all their forms, and what is left after errors.
- `scripts/check-safety.sh` rejects `std.Unsafe` and similar escape hatches, and `scripts/check-proofs.sh` bounds checks in the innermost loops.

## Running it

```sh
export PATH="$HOME/.blood/bin:$PATH"
scripts/build-refs.sh      # references, once
scripts/heldout.sh         # the held-out images that the tests use, once
scripts/build.sh           # Blood: the modules, the native library and what tests it
scripts/test.sh
scripts/build-rivals.sh    # the other decoders, once: fetches them at fixed versions; minutes the first time
python3 -I scripts/make-bench-frames.py               # the frames that the next one needs besides the test images, once
node bench/compare.mjs -m "what changed"              # all decoders, native and WebAssembly: writes BENCHMARKS.md, in a minute and a half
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

`testdata/` is all that `blood test` needs: a few blocks of each corpus file (`scripts/make-fixtures.py`) and small frames
(`scripts/make-frames.mjs`).
