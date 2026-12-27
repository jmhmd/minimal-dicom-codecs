# JPEG XL decoder

A small decoder in [Blood](https://github.com/anomalyco/blood) for one kind of JPEG XL file: JPEG files that libjxl has packed without loss. DICOM calls
that "JPEG XL JPEG Recompression". Baseline WebAssembly SIMD, one thread, no imports, no unsafe code. It gives the picture at full size, or with width and
height halved up to three times. For a smaller size the beginning of a file is enough. All other JPEG XL files get the error `unsupported`, so that an
application can hand them to libjxl.

It was written to find out how fast such a decoder can get next to the [HTJ2K decoder](../htj2k/README.md), and so whether one format would do.

Commands and paths such as `scripts/` and `bench/` start from the root of the repository, one folder up. `src/`, `testdata/` and `NOTICE` are here.

## Results

One tissue tile of 512 x 512 on an Apple M2, one thread, in milliseconds, in WebAssembly but for the last column. [BENCHMARKS.md](BENCHMARKS.md) has more
pictures, Chrome, Safari's engine, sizes and memory. No phone and no other processor was measured.

| | full size | 1:2 | 1:4 | 1:8 | full size, native |
|---|--:|--:|--:|--:|--:|
| **JPEG XL with steps, this decoder** | 3.3 | 2.0 | 1.2 | 0.35 | 2.4 |
| JPEG XL with steps, libjxl | 4.5 | – | – | – | 3.5 |
| **JPEG XL, plain, this decoder** | 2.4 | 2.0 | 1.9 | 0.35 | 1.8 |
| JPEG XL, plain, libjxl | 4.0 | – | – | – | 3.2 |
| HTJ2K of the same size, this repo's | 1.5 | 0.51 | 0.13 | 0.05 | 1.2 |
| HTJ2K of the same size, OpenJPH | 4.5 | 1.4 | 0.38 | 0.12 | 3.1 |
| JPEG, libjpeg-turbo | – | – | – | – | 0.96 |

*With steps* means coded with `--progressive_ac`, so that 1:2 and 1:4 need only a part of the file. libjxl has no smaller sizes for these files.

### How fast it gets

- **Against libjxl:** 1.3 to 2.0 times as fast in WebAssembly and 1.5 to 2.3 times natively. The lead is largest for ultrasound and for plain files. The
  download is 30 KB instead of 391 KB.
- **Against this repo's HTJ2K decoder, with files of the same size:** files with steps take twice as long at full size and 3 to 12 times as long at smaller
  sizes, plain ones 1.3 to 1.7 times as long at full size. OpenJPH is slower with these HTJ2K files than this decoder with JPEG XL, by a factor of 1.2 to
  1.7.
- **Against what HTJ2K costs:** HTJ2K files of that size have lost quality a second time (they are 35 to 45 dB from the JPEG's pixels). HTJ2K without loss
  is about as fast, but 3 to 5 times as large as the JPEG. JPEG XL with steps is 8 to 28% smaller than the JPEG and loses nothing.
- **The ceiling is the entropy coding.** Every coefficient has to wait for the one before, and so does every value of the 1:8 image. These two parts take
  about three quarters of the time: 1.3 ms of a plain tile natively, when the HTJ2K decoder needs 1.2 ms for everything. So even if pixels cost nothing,
  JPEG XL would not be faster. What SIMD speeds up, the inverse DCT and colours, is down to a fifth. Reading two streams in turns on one core gained 5.5 to
  9%.
- **It is fast enough to use:** 420 frames of 640 x 480 ultrasound per second in WebAssembly, or 300 tiles of 512 x 512. Safari's engine is as fast as
  Chrome's, and a quarter slower at 1:8.

The targets set before the start:

| | Target | Result, WebAssembly and native |
|---|---|---|
| A 512 px tile against libjxl | at least 2 times as fast | **missed:** 1.4 and 1.5 with steps, 1.7 and 1.8 plain |
| The same against HTJ2K at the same size | as fast | **missed:** takes 2.1 and 2.0 times as long with steps, 1.6 and 1.5 plain |
| 1:8 against full size | at least 5 times as fast | met: 9.3 and 8.5 |
| Size of the module | well below libjxl's | met: 58 KB instead of 1,093 KB |

### One format or two

Two: JPEG files as JPEG XL, everything else as HTJ2K. This decoder does not take lossless images, because what it does read already shows that they would
be far slower. The 1:8 image in these files is a small image without loss. In the largest picture, natively and after all tuning, it takes 21 ns per value
with libjxl's usual predictor, and 12 ns with the fast one of `--faster_decoding=1`. Lossless HTJ2K takes 1.1 ns per sample.

That fits earlier measurements of [whole images without loss](../PATHOLOGY-RESEARCH.md#images-without-loss) in WebAssembly: libjxl took 17 to 45 times as
long as the HTJ2K decoder for files of the usual setting, and 4 to 7 times for those of the fastest one. With this decoder's lead over libjxl, the latter
would still be 2 to 5 times (calculated).

### Which files to make

| `cjxl --lossless_jpeg=1` and | Size | Decoding |
|---|---|---|
| nothing else | smallest | fastest at full size, but 1:2 and 1:4 need the whole file |
| `--progressive_ac` | 1 to 7% larger | takes a quarter to a third longer at full size. 1:4 needs 21 to 44% of the JPEG's bytes, 1:2 37 to 62% |
| `--progressive_ac --faster_decoding=1` | up to 3% larger again | 3 to 10% faster than that, and 1:8 by a third |

1:8 needs the first 6 to 20% in all of them. Steps pay off if a viewer asks for parts of files. For small tiles that load as a whole, plain files do
better.

## Using it

`web/jxl.mjs` is the host. Ship it with `build/dist/jxl.wasm`, and `NOTICE` with both: some tables derive from libjxl.

```js
import { createDecoder } from "./jxl.mjs";

const decoder = await createDecoder(fetch("jxl.wasm")); // or bytes, or a compiled WebAssembly.Module
const { width, height, components, orientation, pixels } = decoder.decode(bytes);
```

- `decode(bytes, { reduce, target })` returns the pixels in a new array, or in `target`, a buffer or typed array of yours with enough room. They have 8
  bits, and are RGB if `components` is 3, or grey if it is 1. `reduce` halves width and height that many times, rounded up. More than 3 is the same as 3.
- `breakpoints(bytes)` tells how many of its first bytes a file needs for each size: `breakpoints(bytes)[reduce]`. It works with the beginning of a file
  too. What that does not tell is `undefined`.
- `info(bytes, { reduce })` reads the headers only.
- `release()` lets go of the module's memory, as with the [HTJ2K host](../htj2k/README.md#using-it), and errors are the same, too: a `FrameError` whose
  `reason` is `damaged`, `unsupported`, `out of memory` or `incomplete`. The example there that shows an image from its first bytes works with this decoder
  as well.

What an application has to do itself:

- **Turn the picture**, if `orientation` is not 1. The number means the same as in EXIF.
- **Apply a colour profile**, if it wants to. The decoder skips it.
- **Correct the brightness of some slides.** JPEG files that store red, green and blue directly come out up to 3 of 255 too dark, with every JPEG XL
  decoder. See [what the viewer must correct](../PATHOLOGY-RESEARCH.md#what-the-viewer-must-correct).

Without the host: the module exports `memory`, `jb_decoder_size`, `jb_frame_info` and `jb_frame`, and has no allocator. It takes the bare codestream, so
what is in a file's `jxlc` or `jxlp` boxes has to be put together first, without the four bytes that number a `jxlp`.

1. Give it `jb_decoder_size()` zeroed bytes (4.3 MB, much of which stays untouched) as `state`, aligned to 16. Reuse them for every picture.
2. `jb_frame_info(state, data, data_len, reduce, info, 10)` writes ten 32-bit words: width, height, components, orientation, bytes of output, 16-bit words
   of scratch memory, and how many bytes of `data` it takes for each of the four sizes, the full one first.
3. `jb_frame(state, data, data_len, scratch, scratch_words, out, out_len)`, right after that, writes the picture. `scratch` should be aligned to 16.

They return 0, or 1 for a damaged file, 2 for an unsupported one, 3 for too little memory, 4 if the data ends too early. A trap means a bug here: no input
should cause one, and the host should then discard the instance. Natively the same functions are in `build/jxl/libjxl_blood.a`, declared in
`build/jxl/jxl.h`.

## What it accepts

What `cjxl` makes of JPEG files with `--lossless_jpeg=1`, at every effort from 1 to 10, also with `--progressive_ac`, `--faster_decoding`, `--group_order`
and `--jpeg_reconstruction_cfl=0`, in a container or bare:

- grey, RGB, and YCbCr with colour at full size (4:4:4) or at half the width (4:2:2), the height (4:4:0) or both (4:2:0);
- up to 44.7 megapixels, and 65,535 pixels each way.

It refuses files made with `--qprogressive_ac`, JPEG files whose two colours differ in size, and everything that did not start as a JPEG file: lossless
images, other sizes of blocks, more than 8 bits, transparency, animations, filters, patches, splines and noise.

**A known gap:** the format lets several passes add to the same coefficient. libjxl only does that with `--qprogressive_ac`, which the headers show. A file
from another encoder that does it without telling would decode, but wrongly, because here the last pass counts.

## What was left out

- **A preview at full size.** It holds nothing that the smaller picture does not. Let the canvas or the GPU enlarge that.
- **Going on with a decode when more data arrives.** Each size starts from the beginning. All four one after the other take twice as long as the full one
  alone.
- **Parts of a picture.** Squares of 256 pixels are coded independently, so it could be added. Tiled slides do not need it.
- **Rebuilding the JPEG file.** libjxl does that, on the server.
- **A module without SIMD.** Browsers have had it since 2023: Chrome 91, Firefox 89, Safari 16.4.
- **Stripes of rows** as the HTJ2K host hands them out. The file and the whole picture lie in WebAssembly memory: 12 MB for 2268 x 1512, a third of what
  libjxl uses.

## What the design does

1. Reads two streams in turns, because one leaves the processor waiting: those of two groups, or two passes of one. Only plain files of up to 256 x 256
   pixels have a single stream.
2. Looks up both tables that the next coefficient may need before it is known, so that there is no branch on whether it is zero.
3. Gets coefficients out of a table, multiplied already and with their place in the block.
4. Replaces the decision trees by a table where they look at one property only, as libjxl's do for the 1:8 image.
5. Goes through a picture in rows of blocks across all groups, so scratch memory grows with the width only.
6. Computes the inverse DCT in 16-bit numbers that count 64ths of a brightness step. The coefficients come with factors that leave one multiplication per
   input of a rotation. Smaller sizes have transforms of their own.
7. Checks bounds with masks into arrays of fixed size, which Blood can prove to be enough. `scripts/check-proofs.sh` makes sure that no checks come back.

## Checks

`scripts/test.sh jxl` runs them all, in about 50 seconds. `TIMES=1` shows how long each takes.

- Blood's own tests: 50 small pictures at every size, as they are, damaged at random, and cut off at the last byte that a size needs and before.
- 1,128 transcodes of 297 JPEG files, natively (`scripts/verify-jxl.sh`): slides, tissue, ultrasound, radiology, and pictures drawn to be difficult. Every
  coefficient has to equal the one that libjpeg reads from the JPEG file. Pixels are compared with libjxl, and at all sizes with an exact calculation from
  the coefficients. They are at most 1.27 steps off before rounding, so no value differs by more than 1 afterwards. Every transcode gave its JPEG back byte
  for byte.
- The same files in WebAssembly have to give the same pixels, in V8 and in Safari's engine.
- 250 new random pictures and settings in each run. Before this version was finished, 12,000 files of that kind were right, at most 1.35 steps off.
- 6,000 damaged files, half of them new in each run, must give an error or a picture, never a trap.
- `scripts/check-jxl.mjs` tests `web/jxl.mjs`: containers, how much of a file each size needs, inputs, errors and release.
- `scripts/mutants.py` plants 48 bugs and expects each to be caught.
- `scripts/check-safety.sh` rejects `std.Unsafe` and similar escape hatches.

## Running it

```sh
export PATH="$HOME/.blood/bin:$PATH"
scripts/build-libjxl.sh                                      # libjxl at a fixed version, once
build/pathology/py/bin/python -I bench/jxl/make-corpus.py    # the JPEG files and their transcodes, once
scripts/build.sh jxl                                         # the modules, the native library and what tests it
scripts/test.sh jxl
build/pathology/py/bin/python -I bench/jxl/make-htj2k.py     # the same pictures as HTJ2K, once
node bench/jxl/compare.mjs                                   # writes jxl/BENCHMARKS.md, in about two minutes
node scripts/make-jxl-fixtures.mjs                           # writes jxl/testdata/frames.bin again
```

Before that, set up what [the HTJ2K decoder](../htj2k/README.md#running-it) and [the tests of slides](../bench/pathology/README.md) need. The corpus takes
its pictures from there, and the comparison the other decoders. It also needs libjpeg-turbo from Homebrew.
