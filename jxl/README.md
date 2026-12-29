# JPEG XL decoder

A small decoder in [Blood](https://github.com/anomalyco/blood) for one kind of JPEG XL file: JPEG files that libjxl has packed without loss. DICOM calls
that "JPEG XL JPEG Recompression". Baseline WebAssembly SIMD, one thread, no imports, no unsafe code. It gives the picture at full size, or with width and
height halved up to three times. For such a subresolution the beginning of a file is enough, if it was [made for that](#which-files-to-make). All other JPEG XL
files get the error `unsupported`, so that an application can hand them to libjxl.

It was written to find out how fast such a decoder can get next to the [HTJ2K decoder](../htj2k/README.md), and so whether one format would do.

Commands and paths such as `scripts/` and `bench/` start from the root of the repository, one folder up. `src/`, `testdata/` and `NOTICE` are here.

## Results

One tissue tile of 512 x 512 on an Apple M2, one thread, in milliseconds, in WebAssembly but for the last column. [BENCHMARKS.md](BENCHMARKS.md) has more
pictures, Chrome, Safari's engine, sizes and memory, and [the page](https://jmhmd.github.io/minimal-dicom-codecs/jxl/) from `docs/jxl/` has a demo. No phone and no other
processor was measured.

| | full size | 1:2 | 1:4 | 1:8 | full size, native |
|---|--:|--:|--:|--:|--:|
| **JPEG XL with steps, this decoder** | 1.9 | 1.5 | 0.85 | 0.27 | 1.5 |
| JPEG XL with steps, libjxl | 4.5 | – | – | – | 3.5 |
| JPEG XL with steps, jxl-rs | 5.1 | – | – | – | 3.7 |
| JPEG XL with steps, jxl-oxide | 26 | – | – | – | 11 |
| **JPEG XL, plain, this decoder** | 1.6 | 1.6 | 1.4 | 0.27 | 1.2 |
| JPEG XL, plain, libjxl | 4.0 | – | – | – | 3.2 |
| HTJ2K of the same size, this repo's | 1.5 | 0.50 | 0.13 | 0.04 | 1.2 |
| HTJ2K of the same size, OpenJPH | 4.1 | 1.3 | 0.35 | 0.11 | 3.1 |
| HTJ2K without loss, this repo's | 1.1 | 0.30 | 0.09 | 0.03 | 0.92 |
| JPEG, libjpeg-turbo | – | – | – | – | 0.96 |

*With steps* means coded with `--progressive_ac`, so that 1:2 and 1:4 need only a part of the file. libjxl has no subresolutions for these files.

### How fast it gets

- **Against libjxl:** 2.3 to 2.8 times as fast in WebAssembly and 2.4 to 3.0 times natively. The lead is largest for ultrasound and for plain files. The
  download is 37 KB instead of 391 KB.
- **Against jxl-rs**, on which the decoders of [Chrome](https://developer.chrome.com/blog/jpeg-xl-in-chrome) and
  [Firefox](https://groups.google.com/a/mozilla.org/g/dev-platform/c/3YMV4MS34KA) are built, on one thread: 2.4 to 2.9 times as fast in WebAssembly and 2.2 to
  2.6 times natively. jxl-oxide takes at least 5 times as long as this decoder, and jSquash's libjxl, which has no SIMD, 10 to 19 times.
- **Against Chrome's own JPEG XL decoder**, behind `createImageBitmap`: 1.3 to 2.6 times as fast for pictures of up to 640 x 480. At 2268 x 1512 Chrome's is 1.1
  to 1.3 times as fast, but it seems to use several threads there.
- **Against this repo's HTJ2K decoder, with files of the same size:** at full size plain files take 1.0 to 1.2 times as long, and those with steps 1.2 to 1.5
  times. OpenJPH takes 2 to 3 times as long for these HTJ2K files as this decoder for JPEG XL.
- **The same at 1:2, 1:4 and 1:8:** files with steps take 2 to 10 times as long as HTJ2K, plain ones up to 13 times. HTJ2K stores the lowest resolution and what each
  doubling adds to it, so a subresolution is less work. JPEG XL keeps the JPEG's blocks of 8 x 8 samples. Only 1:8 is stored apart from them, so 1:2 and 1:4 take
  all of a plain file.
- **Against what HTJ2K costs:** HTJ2K files of that size have lost quality a second time (they are 35 to 45 dB from the JPEG's pixels). HTJ2K without
  loss takes about the same time, but 3 to 5 times as many bytes as the JPEG. JPEG XL with steps is 8 to 28% smaller than the JPEG and loses nothing.
- **The ceiling is the entropy coding.** Every coefficient has to wait for the one before, and so does every value of the 1:8 image. These two parts take
  about three quarters of the time for a tile, and what SIMD speeds up, the inverse DCT and colours, a sixth. What helps is to read up to four streams in turns
  on one core. That takes a quarter less time for a tile of 512 x 512 than one after the other, but a plain file of up to 256 x 256 has only one stream.
- **It is fast enough to use:** 600 frames of 640 x 480 ultrasound per second in WebAssembly, or 500 tiles of 512 x 512. Safari's engine is as fast as
  Chrome's, but for 1:8, where it takes 5 to 8% longer.

The targets set before the start:

| | Target | Result, WebAssembly and native |
|---|---|---|
| A 512 px tile against libjxl | at least 2 times as fast | met: 2.3 and 2.4 with steps, 2.6 and 2.6 plain |
| The same against HTJ2K at the same size | as fast | **missed** with steps: takes 1.3 and 1.3 times as long. Nearly met plain: 1.03 and 1.04 |
| 1:8 against full size | at least 5 times as fast | met: 7.0 and 6.7 |
| Size of the module | well below libjxl's | met: 80 KB instead of 1,093 KB |

### One format or two

Two: JPEG files as JPEG XL, everything else as HTJ2K. This decoder does not take lossless images, because what it does read already shows that they would
be far slower. The 1:8 image in these files is a small image without loss. In the largest picture, natively and after all tuning, it takes 18 ns per value
with libjxl's usual predictor, and 10.5 ns with the fast one of `--faster_decoding=1`. Lossless HTJ2K takes 1.2 ns per sample.

That fits earlier measurements of [whole images without loss](../PATHOLOGY-RESEARCH.md#images-without-loss) in WebAssembly: libjxl took 17 to 45 times as
long as the HTJ2K decoder for files of the usual setting, and 4 to 7 times for those of the fastest one. If this decoder's lead over libjxl held there too, the
latter would still take 1.4 to 3 times as long (calculated).

### Which files to make

| `cjxl --lossless_jpeg=1` and | Size | Decoding |
|---|---|---|
| nothing else | smallest | fastest at full size, but 1:2 and 1:4 need the whole file and take nearly as long |
| `--progressive_ac` | 1 to 7% larger | takes 14 to 28% longer at full size. 1:4 needs 21 to 44% of the JPEG's bytes, 1:2 37 to 62% |
| `--progressive_ac --faster_decoding=1` | up to 3% larger again | takes 6 to 10% less time than that, and 32 to 43% less at 1:8 |

1:8 needs the first 6 to 20% of the JPEG's bytes. Plain files of up to 256 x 256 pixels are the exception: they are stored in one piece, so every size
needs the whole file. Steps pay off if a viewer asks for parts of files. For small tiles that load as a whole, plain files do better.

Leave `--effort` at its default of 7. For 17 plain files, 8 to 10 changed the size by 1% at most, but decoding took 1.3 to 2.1 times as long, and 2.1 to 2.4
times at 1:8.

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

1. Give it `jb_decoder_size()` zeroed bytes (4.7 MB, much of which stays untouched) as `state`, aligned to 16. Reuse them for every picture.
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

## What was left out

- **A preview at full size.** It holds nothing that the subresolution does not. Let the canvas or the GPU enlarge that.
- **Going on with a decode when more data arrives.** Each size starts from the beginning. All four one after the other take 2 to 2.5 times as long as the full
  one alone.
- **Parts of a picture.** Squares of 256 pixels are coded independently, so it could be added. Tiled slides do not need it.
- **Rebuilding the JPEG file.** libjxl does that, on the server.
- **A module without SIMD.** Browsers have had it since 2023: Chrome 91, Firefox 89, Safari 16.4.
- **Stripes of rows** as the HTJ2K host hands them out. The file and the whole picture lie in WebAssembly memory: 12 MB for 2268 x 1512, a third of what
  libjxl uses. With the file and the picture in JavaScript it is 23 MB in all, half of libjxl's.

## What the design does

1. Reads up to four streams in turns, one number each, because one leaves the processor waiting. Each group of 256 x 256 pixels has one for every pass. Two rows
   of groups go together, so a plain tile of 512 x 512 has four.
2. Avoids branches that a processor cannot guess. Both tables that the next coefficient may need are looked up before it is known, and the number at the start
   of a block is a step like any other.
3. Gets coefficients out of a table, multiplied already and with their place in the block.
4. Replaces the decision trees by a table where they look at one property only, as libjxl's do for the 1:8 image. In planes where nearly all values are the
   same, it counts on the next one being so too.
5. Goes through a picture in rows of blocks across all groups, so scratch memory grows with the width only.
6. Computes the inverse DCT in 16-bit numbers that count 64ths of a brightness step. The coefficients come with factors that leave one multiplication per
   input of a rotation. Blue and red mostly have nothing beyond the first 4 x 4 coefficients, and then go through it together, in registers all the way.
   Subresolutions have transforms of their own.
7. Checks bounds with masks into arrays of fixed size, which Blood can prove to be enough. `scripts/check-proofs.sh` makes sure that no checks come back.

## Checks

`scripts/test.sh jxl` runs them all, in about 65 seconds. `TIMES=1` shows how long each takes.

- Blood's own tests: 53 small pictures at every size, as they are, damaged at random, and cut off at the last byte that a size needs and before. Also whether
  they are right after a damaged one.
- 1,144 transcodes of 299 JPEG files, natively (`scripts/verify-jxl.sh`): slides, tissue, ultrasound, radiology, and pictures drawn to be difficult. Every
  coefficient has to equal the one that libjpeg reads from the JPEG file. Pixels are compared with libjxl, and at all sizes with an exact calculation from
  the coefficients. They are at most 1.27 steps off before rounding, so no value differs by more than 1 afterwards. Every transcode gave its JPEG back byte
  for byte.
- The same files in WebAssembly have to give the same pixels, in V8 and in Safari's engine.
- 250 new random pictures and settings in each run. Before this version was finished, 12,000 files of that kind were right, at most 1.35 steps off.
- 6,000 damaged files, half of them new in each run, must give an error or a picture, never a trap, and the same file without damage has to be right afterwards.
  200,000 more, all new, have the damage in the first bytes, which hold most of a file's structure.
- `scripts/check-jxl.mjs` tests `web/jxl.mjs`: containers, how much of a file each size needs, inputs, errors and release.
- `scripts/mutants.py` plants 61 bugs and expects each to be caught.
- `scripts/check-safety.sh` rejects `std.Unsafe` and similar escape hatches.

## Running it

```sh
export PATH="$HOME/.blood/bin:$PATH"
scripts/build-libjxl.sh                                      # libjxl at a fixed version, once
build/pathology/py/bin/python -I bench/jxl/make-corpus.py    # the JPEG files and their transcodes, once
scripts/build.sh jxl                                         # the modules, the native library and what tests it
scripts/test.sh jxl
build/pathology/py/bin/python -I bench/jxl/make-htj2k.py     # the same pictures as HTJ2K, once
node bench/jxl/compare.mjs                                   # writes jxl/BENCHMARKS.md, and the page's data, in about five minutes
node scripts/make-jxl-fixtures.mjs                           # writes jxl/testdata/frames.bin again
```

Before that, set up what [the HTJ2K decoder](../htj2k/README.md#running-it) and [the tests of slides](../bench/pathology/README.md) need. The corpus takes
its pictures from there, and the comparison the other decoders. It also needs libjpeg-turbo from Homebrew.
