# From DICOM images to files for the decoders

`ingest()` takes a DICOM image as it arrives and gives frames in the format that suits it, HTJ2K or JPEG XL, each checked with the decoder that will show it.
Segmentations and floating-point maps are deflated instead. Or it says why the original has to stay. The settings are fixed, and images that arrive in HTJ2K or
JPEG XL are brought to them too. It runs in browsers and on servers with Node.

```js
import { createIngest } from "./ingest/index.mjs"; // on a server "./ingest/node.mjs"

const ingest = await createIngest(); // once: the codecs load when they are first needed
const image = await ingest(file); // a File, Blob, Response or bytes, on a server also a path

if (image.rejected) keepOriginal(file, image.rejected); // { reason: "video", message: "video stays as it is" }
else if (!image.frames) saveFile(image.toFile()); // floating-point maps only come as a complete file
else {
  for (const { bytes, breakpoints, brightness } of image.frames) saveFrame(bytes, breakpoints, brightness);
  saveMetadata(image.metadata); // DICOM JSON
  // or everything as one DICOM file:
  saveFile(image.toFile());
}
```

On a server, from file to file:

```js
const image = await ingest("in.dcm");
if (!image.rejected) await writeFile("out.dcm", image.toFile().stream()); // from node:fs/promises
```

It does not store or delete anything, and does not change the source.

## What comes back

- `format` tells what decodes the frames: `"htj2k"`, `"jpeg-xl"` or [`"deflate"`](#deflate). `transferSyntax` is the name that DICOM has for it. Colour comes
  out of the decoders as RGB, except from HTJ2K labelled `YBR_FULL` in the header: decode that, and only that, with `{ rgb: true }`.
- `frames`: the `bytes` of each, and its `breakpoints`, which are how many bytes from the beginning each size takes: the full one, then 1:2, 1:4 and so on.
  Store them, and a viewer can fetch just what it needs. `brightness` is only there for some JPEG files, mostly of older slides: add it to red, green and
  blue after decoding, or the picture is a little darker than the JPEG was.
- `metadata`: the new header, with everything that is not text or a number as `InlineBinary`, also the colour profiles of slides, which can take 13 MB.
  `changes`: only the fields that are different now, for those who already have the header in a database.
- `toFile()`: a complete DICOM file.

For long clips `ingest(file, { save: (frame, index) => … })` hands over each frame as soon as it is done, instead of keeping them all in memory.
`ingest.check(file)` only gives the decision. `ingest.restoreJpeg(bytes)` gives the original JPEG file of a JPEG XL frame. The types are in
[index.d.mts](src/index.d.mts).

### Deflate

Segmentations, other images of 1 bit and floating-point maps need no decoder from here. The browser has one:

```js
const inflate = (bytes) => new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer();
```

This gives the pixels as uncompressed DICOM has them. Those of 1 bit are packed 8 to a byte, the first in the lowest bit, and each frame begins with a new
byte. There are no subresolutions.

- **Single frames** are deflated one by one, transfer syntax `1.2.840.10008.1.2.8.1`. DICOM does not allow that for floating-point numbers, so these have no
  `frames`, and with `save` they are refused.
- **The complete file** is deflated as one, transfer syntax `1.2.840.10008.1.2.1.99`, except for its first few fields, which say so. It does not have the
  deflated frames inside, because Cornerstone 5.29.8 fails on such files, sometimes without an error. It may have 1 GB when inflated. Larger segmentations are
  refused unless `save` takes them frame by frame.

## What it takes care of

[FORMATS.md](../FORMATS.md) says what each format becomes and what stays as it is.

- **The image data decides,** not what the header says about it. Where the two contradict each other so much that one must be wrong, the image is refused.
- **Every result has the settings listed here,** however the image arrived, also as HTJ2K or JPEG XL. A result with others is refused, so that a
  [replaced encoder](#the-codecs) cannot bring them in either.
- **HTJ2K** has one tile and one quality layer, with the lowest resolution first and each resolution in a part of its own. Their lengths are in the header, so it
  alone tells how much to load. Without loss there are also blocks of 64 × 64, the bits that the pixels need, colour at full size, and five subresolutions, or
  more if the shorter side has over 2,048 pixels.
- **Lossy JPEG 2000 and lossy HTJ2K** are recoded without going through pixels, so nothing more gets lost. They keep their number of subresolutions, their
  blocks, and colour at half the width.
- **JPEG XL** holds the JPEG file unchanged and loads in steps: 1:8, 1:4, 1:2, all. Slides are packed without steps, because they store their
  lower resolutions as separate images.
- **Deflate** has every pixel, also of masks that arrive in RLE, JPEG-LS, JPEG 2000 or JPEG XL without loss.
- **Every result is checked.** HTJ2K has to give exactly the pixels that were there; only what was recoded may be off by 1, from rounding. From JPEG XL
  the JPEG file has to come back byte for byte. Its pixels are not compared, because JPEG decoders round differently. Our decoder has to take both at the right
  size, and all subresolutions from fewer bytes. What was deflated is inflated again and compared. If one frame fails, the whole image is refused.
  [One thing](#the-codecs) cannot be checked.
- **Mistakes of other software** that would otherwise spoil images without a word are put right: a wrong number of parts in JPEG 2000, needless bits in old JPEG
  files without loss, colours that a JPEG file does not name, and [more](src/images.mjs).
- **The header** follows the pixels. What was ever lossy stays marked as lossy, or gets marked if it was not.

An image that cannot be converted never throws, it gives `rejected` with one of 16 [reasons](src/index.d.mts). What does throw is everything that is not about
the image, for example if a module cannot be loaded.

## The codecs

| Module | With gzip | For |
|---|---|---|
| [OpenJPH](https://github.com/aous72/OpenJPH) | 78 KB | writing HTJ2K |
| [libjxl](https://github.com/libjxl/libjxl) | 924 KB | packing and rebuilding JPEG, reading JPEG XL without loss |
| [OpenHTJ2K](https://github.com/osamu620/OpenHTJ2K) | 135 KB | recoding lossy JPEG 2000 and HTJ2K |
| [libjpeg-turbo](https://github.com/libjpeg-turbo/libjpeg-turbo) | 101 KB | reading JPEG without loss or of 12 bits |
| [CharLS](https://github.com/team-charls/charls) | 49 KB | reading JPEG-LS |
| [OpenJPEG](https://github.com/uclouvain/openjpeg) | 84 KB | reading JPEG 2000 and HTJ2K |

A browser only loads what an image needs. JavaScript and our two decoders add 108 KB. Deflate comes with the browser and with Node. If the modules do not lie
next to `index.mjs`, for example because a bundler moved them, ``createIngest({ load: (name) => fetch(`/wasm/${name}.wasm`) })`` says where they are.

Each codec is a function from bytes to bytes, or for `deflate` one that opens a stream, and can be replaced. The checks stay the same, so a mistake in a new
encoder leads to `check-failed` and not to a wrong image or to one with other settings:

```js
import { CodecError, createIngest } from "./ingest/node.mjs";
const ingest = await createIngest({
  codecs: { jpegToJxl: (jpeg, { steps }) => myEncoder(jpeg, steps) }, // throws a CodecError if it cannot do an image
});
```

**What the checks cannot notice** is a mistake of the libraries that read JPEG without loss, JPEG-LS and JPEG 2000, since their pixels are what the result is
compared with. That is why these were compared with independent decoders, on all public files listed below: the
[libjpeg of Thomas Richter](https://github.com/thorfdbg/libjpeg) and OpenHTJ2K. All 314 different frames in JPEG without loss, 29 in JPEG-LS and 32 in JPEG
2000 without loss were exactly the same. Lossy ones agree within rounding. Test a new library in the same way before you use it. HTJ2K without loss is read by
OpenJPEG and by our decoder, which have to agree. Only one of them reads files with several tiles, quality layers or more than 28 bits. JPEG XL without loss
was only read by libjxl, which also made the test files, so there the pixels were compared with those from before.

**On a server** the codecs are native code and work on up to 4 frames at once. A mistake in one of these libraries could then take the whole process down, or
worse, if somebody makes a file for that. `createIngest({ native: false })` keeps them inside WebAssembly there too, mostly at 1 to 4 times the time.

## Speed and memory

Milliseconds for each frame on an M2, everything included. The files are public.

| | Native | WebAssembly |
|---|---|---|
| CT, 512 × 512, uncompressed | 5 | 3 |
| X-ray clip, 512 × 512, uncompressed, 56 frames | 0.8 | 3 |
| Mammogram, 3064 × 4664, JPEG without loss | 280 | 335 |
| Ultrasound clip, 640 × 480, JPEG, 120 frames | 3.5 | 15 |
| Slide, JPEG, 240 × 240 | 1.2 | 4.4 |
| Slide, lossy JPEG 2000, 256 × 256 | 1.6 | 5.4 |
| Segmentation, 512 × 512, 1 bit, uncompressed, 3,583 frames | 0.3 | 0.4 |

Packing large JPEG images takes the most memory: about 130 MB per megapixel in WebAssembly and 60 natively. WebAssembly has 4 GB at most, which ends near 30
megapixels; larger ones give `too-large`. The memory is given back after each large image. Segmentations are read frame by frame, but files that arrive in
`.1.99` have to be inflated as a whole: one with 984 MB inside took 1.1 GB.

In a browser the work holds up the page, so do it in a Web Worker. By the features it uses it takes Chrome 103, Firefox 114 or Safari 16.4. Tested are the
current Chrome and the engine of the current Safari.

## Good to know

- **JPEG files with red, green and blue in them,** as many slides have, look slightly different as JPEG XL: about 1 of 255 levels on average, single pixels
  up to 36. libjxl predicts these colours from each other, and JPEG XL decoders, also others, undo that without the rounding of the JPEG file. The JPEG file
  itself comes back exactly. Without the prediction the files would take 14% more.
- **Some lossy JPEG 2000 slides** have colour at half the width. Recoding keeps that, and the decoder shows it, but DICOM has no name for it in HTJ2K. The
  file is labelled `YBR_FULL`.
- **Cornerstone's own HTJ2K decoder** (`codec-openjph` 2.4.13) shows colour that is labelled `YBR_FULL` or `RGB` wrong, without an error, and never finishes
  if the colour has half the height. The frames are right, and other decoders show them so. With the labels `YBR_RCT` and `YBR_ICT`, which most colour gets
  here, and with grey it has no trouble. Its encoder [makes the same mistake](../htj2k/README.md#public-test-suites): colour frames that it wrote without a
  colour transform look wrong in every other decoder. `ingest()` cannot notice that, because nothing in the file is against the standard.
- **JPEG XL files from native code and from WebAssembly** are not always identical, and their sizes can differ by a few bytes. The JPEG file in them and the
  steps are the same.
- **Wrongly packed masks:** DICOM wants uncompressed frames of 1 bit one after another without a gap, even if one ends inside a byte. Files where each begins
  with a new byte are refused if their size shows it.
- **Small pictures inside the header** (icons) are left out of the new file if they are compressed, and so are digital signatures, which no longer hold.
- **UIDs** stay the same, since the picture does.

## Building and checking

    scripts/build.sh                     # the two decoders, if build/dist/ does not have them yet
    scripts/build-ingest.sh              # all, or only one of: web, native, js
    scripts/test.sh ingest               # 40 seconds

The result is the folder `build/dist/ingest/`, about 4 MB without the native code, with all licences in `LICENSES.txt`. An application only needs to copy it.
Native code is built for the system that the script runs on, with CMake, Ninja and a C++ compiler; macOS on ARM and Linux on ARM and x86 were tested. For the
web part Emscripten has to be in `.tools/emsdk`.

`ingest/testdata/` has a small file for each format and each oddity, made by `scripts/make-ingest-fixtures.py`, and what has to become of it. Beyond these, the
following went through it:

- 710 public files from the test collections of GDCM, pydicom and pylibjpeg, natively and in WebAssembly. The pixels agree with [other
  decoders](#the-codecs), and the headers with what pydicom reads, but for a few broken files.
- 251 files from random series of the public Imaging Data Commons, of 17 kinds and from 66 collections, natively and in WebAssembly. 245 were converted, to
  41% of their size, one of them only frame by frame, since it has more than 1 GB of pixels. The other 6 have no image. Other programs find the same pixels in
  old and new files, looking at up to five frames each, and the same headers.
- 5 larger segmentations from there, with up to 256 MB, or 984 MB inflated. In these and in the 31 among the 251 every frame was compared. The code that
  Cornerstone 5.29.8 has for segmentations also reads the 30 complete files and their single frames right.
- 41 whole files of public slides, with up to 702 tiles, natively and in WebAssembly.
- 897 single tiles in JPEG, also as JPEG XL with and without steps, and 600 in lossy JPEG 2000, also as HTJ2K. However a tile arrived, it had the same settings
  and the same picture afterwards. From JPEG and JPEG XL it even became the same file.
- 182 HTJ2K files made with other settings: all five orders, other blocks, several tiles, quality layers, 8 to 32 bits, and colour at half the width or height.
  152 were converted, and OpenJPH or OpenJPEG find the same picture in them as before. The other 30 were refused: lossy ones in several tiles, colour with
  negative numbers or more than 16 bits, and grey values that need 30 bits or more.
- 96 JPEG XL files, packed by libjxl in 12 ways. 80 became the same files as from JPEG. The other 16 had no data to rebuild the JPEG file, and were refused.
- 122 JPEG XL files without loss, made by libjxl in several settings, with 1 to 16 bits, grey and colour. All became HTJ2K with every pixel right.
- Over a million damaged files. Each gave a result or a reason, in at most 0.4 seconds.
- 38 codecs that go wrong on purpose. None got a wrong image or other settings through.
