# One format for an archive of pathology slides: research notes

Measured on 2026-12-25 and 26 with [tests](bench/pathology/README.md), on public slides, in Chrome on an Apple M2. None of it is built yet.

**Question:** which single compression format is best for an own archive of digital pathology slides, if speed and size count most, and how should that
archive be laid out? Its files need not be DICOM files, Cloudflare delivers them, and the archive's other images are HTJ2K.

*Score* is SSIMULACRA2, a computed measure of visible differences: 100 is identical, and its authors call 90 visually lossless. KB is 1,000 bytes. Numbers
marked "calculated" follow from measured ones.

## What to do

**Store JPEG data, packed as JPEG XL.** Scanners already compress to JPEG while they scan. JPEG XL can hold exactly that data in about a third less space,
and gives the scanner's file back byte for byte. DICOM calls it "JPEG XL JPEG Recompression" (1.2.840.10008.1.2.4.111).

1. **Slides in JPEG:** [pack](#packing-without-loss) every tile as it is. Do not decode it and compress it again.
2. **Uncompressed scans, and [zoom levels](#layout-of-the-archive) that you add:** code them with Google's JPEG encoder jpegli, then pack them the same way.
   So the whole archive decodes alike, and all of it can be handed out as ordinary JPEG.
3. **Slides in JPEG 2000:** turn them into HTJ2K [without loss](#from-jpeg-2000-to-htj2k-without-loss). The pixels stay exactly the same, the files get 11%
   bigger, and the tiles decode about four times faster. As JPEG XL they would lose quality a second time and get bigger.
4. **Fluorescence with 16 bits** becomes HTJ2K too. JPEG cannot hold it, and HTJ2K decodes [5 to 38 times faster](#images-without-loss) than lossless JPEG XL.
5. **Lay the archive out** as [one file of tiles per slide](#layout-of-the-archive), with a small index and the metadata next to it.
6. **Correct [brightness and colour](#what-the-viewer-must-correct) while drawing.** JPEG XL decoders show older Aperio slides up to 3 of 255 too dark, and
   applying a scanner's colour profile the usual way takes longer than decoding.
7. **Ship a [JPEG XL decoder](#in-a-worker-and-in-the-browser) for [Edge](#browsers),** which has none.

## What is inside a slide

- **A pyramid.** The full scan, and two or three smaller copies of it, mostly a factor of 4 apart. The median full scan has 53,783 x 35,669 pixels.
- **Tiles.** Each level is cut into tiles of 240 or 256 pixels, and each tile is a small picture of its own: 30,653 of them in the median full scan. In
  DICOM a level is a file and a tile is a frame.
- **Lossy from the start.** 84% of the 77,939 slides are JPEG and 15% lossy JPEG 2000. Only 0.8% are lossless or uncompressed. The loss happened in the
  scanner, and nothing brings the original back. About three quarters of the older Aperio slides have JPEG quality 70, and a quarter only 30. Those of the
  newer Aperio GT450 have 91, with colour at half width.
- **Mostly glass.** 70% of the full scan's tiles are nearly empty. They take 29% of its bytes.
- **Often no table of tile positions:** it is missing in 51% of the JPEG and 90% of the JPEG 2000 files.
- **Extra pictures:** a thumbnail, often an overview photo, and sometimes the label, which can show patient details.

None of these slides is HTJ2K or JPEG XL. That says nothing about how suitable they are: DICOM only added them in November 2023 and September 2024.

## The formats compared

### Size, by what the scanner delivered

| Source | As JPEG XL | As HTJ2K |
|---|---|---|
| JPEG, older Aperio (93% of the JPEG slides) | 0.61 of the size, nothing lost | |
| JPEG, newer kind (7%) | 0.71 of the size, nothing lost | |
| All JPEG slides | 0.62 for the average slide, 0.65 of all bytes | 1.19 at a score of 90, or 5.0 without further loss |
| JPEG 2000, full colour (43% of those slides) | 1.4 at a score of 90 | 1.11, nothing lost, or 0.7 at a score of 90 |
| JPEG 2000, colour at half width (57%) | 1.8 to 1.9 at a score of 90 | 1.10, nothing lost, or 1.45 at a score of 90 |
| Fluorescence, 16 bits | 0.43 of the raw size, nothing lost | 0.46 of the raw size, nothing lost |

### Uncompressed tissue at the same visible quality

Six areas of three uncompressed scans, at a score of 86.5. The time is for one tile of 512 pixels.

| Format | Bits per pixel | Decoding in Chrome | In wasm |
|---|--:|--:|--:|
| JPEG XL, its own lossy mode | 1.91 | 3.2 ms | 5.7 ms |
| **JPEG by jpegli, packed as JPEG XL** | **1.93** | **2.3 ms** | **4.0 ms** |
| AVIF, full colour | 2.05 | 5.3 ms | |
| JPEG by jpegli | 2.33 | 1.3 ms | |
| JPEG, usual encoder | 2.60 | 1.4 ms | |
| HTJ2K | 2.73 | | 1.4 ms (this decoder), 3.7 ms (Cornerstone's) |
| WebP | 2.84 | | |

- **Setting for jpegli:** start with `-d 1`. It gave a score of 89.5 with 2.5 bits per pixel.
- **Without loss** it takes 15.7 bits per pixel as HTJ2K and 13.9 as JPEG XL, six to seven times more. That is hard to justify for tissue scans.
- **If your scanner can deliver uncompressed files, use them.** JPEG like that of the older Aperio scanners, at quality 70, took 4.6 bits per pixel, or 3.3
  packed. jpegli reached the same score with 2.2 packed.

### Images without loss

Radiology frames from this repo's benchmark, and 12 fluorescence tiles. Sizes are parts of the raw size.

| Frame | HTJ2K | This decoder | Cornerstone's | JPEG XL, usual setting | In wasm | JPEG XL, fastest setting | In wasm |
|---|--:|--:|--:|--:|--:|--:|--:|
| CT, 512 x 512 | 0.34 | 0.4 ms | 1.7 ms | 0.30 | 15.7 ms | 0.34 | 2.4 ms |
| MR, 512 x 512 | 0.47 | 0.4 ms | 1.8 ms | 0.43 | 18.2 ms | 0.47 | 2.7 ms |
| Angiography, 1024 x 1024 | 0.21 | 1.5 ms | 6.3 ms | 0.18 | 42.8 ms | 0.21 | 10.0 ms |
| X-ray, 1760 x 1760 | 0.14 | 3.5 ms | 15.1 ms | 0.13 | 121.9 ms | 0.15 | 25.0 ms |
| Mammogram, 3064 x 4774 | 0.44 | 23.6 ms | 99.2 ms | 0.42 | 1,063 ms | 0.43 | 145.5 ms |
| Ultrasound in colour, 640 x 480 | 0.18 | 0.9 ms | 3.5 ms | 0.10 | 15.0 ms | 0.12 | 3.4 ms |
| Fluorescence, 1024 x 1024 | 0.47 | 2.1 ms | 7.1 ms | 0.45 | 78.7 ms | 0.47 | 10.4 ms |

- **Chrome's own JPEG XL decoder does not help here.** It hands out 8 bits: a file with 65,536 different values came back with 256. So these times are for
  Cornerstone's wasm decoder.
- **The smaller files rarely pay off.** For the CT frame JPEG XL is faster in total only below about 11 Mbit/s here, and below about 3 on a device four times
  slower (calculated, one thread).
- **Colour is JPEG XL's strength:** the ultrasound frame got 47% smaller. That was one frame only.

### Time until the screen is full

1920x1080 pixels in the middle of tissue, on four slides that came as JPEG:

| | Data | 10 Mbit/s, 50 ms | 50 Mbit/s, 20 ms | Tiles in memory |
|---|--:|--:|--:|--:|
| JPEG as scanned | 1,359 KB | 1.25 s | 0.40 s | 12 ms |
| **Packed as JPEG XL** | 1,049 KB | **0.96 s** | **0.32 s** | 17 ms |
| The same, decoded in wasm | 1,049 KB | 0.96 s | 0.31 s | 22 ms |
| HTJ2K copy at a score of 90 | 1,380 KB | 1.25 s | 0.39 s | 12 ms |

- **The network decides.** From memory all are drawn within one or two frames of the display.
- **HTJ2K would win** on this machine above about 500 Mbit/s, on a device five times slower above about 100 Mbit/s (calculated).
- **A vendor's study** (Dicom Systems, September 2026) also advises to pack JPEG slides as JPEG XL and to turn JPEG 2000 ones into HTJ2K. For interactive
  viewing in general it prefers HTJ2K, for its decoding speed and its standard way of streaming.

## Packing without loss

`pack` and `unpack` in [common.py](bench/pathology/common.py) show it. 14,768 tiles of 272 random slides came back byte for byte.
[`ingest()`](ingest/README.md) does it for slides that are DICOM files.

- **A JPEG XL file made from a JPEG has two parts:** the picture, and 271 bytes that say how to rebuild the JPEG. The second part was the same for all tiles
  of a slide, in every slide. Store it once per slide and only the picture per tile, which browsers read just as well. Otherwise the slides take 0.69 instead
  of 0.65 of all bytes.
- **libjxl refuses 12% of the JPEG slides,** because they contain a table that no colour uses. Leave that table out when packing, and keep the original
  headers once per slide.
- **For your own tiles** let jpegli use the standard Huffman tables (`--fixed_code`). Otherwise every tile needs rebuild data of its own.
- **Check at ingest:** unpack every tile again and compare it before you delete an original.
- **Time:** 1.5 ms per tile to pack and 0.6 ms to get the JPEG back, on one core. That is 46 and 18 s for the median full scan (calculated).

### In a Worker and in the browser

**Take `@cornerstonejs/codec-libjxl`.** It packs JPEG without loss, gives it back, and decodes for browsers without JPEG XL. Sizes are with gzip; times are for
packed tiles of 256 and 512 pixels in Chrome.

| Package | Decoder | 256 | 512 | Memory | Encoder | Packs JPEG |
|---|--:|--:|--:|--:|--:|---|
| Chrome itself | | 0.9 ms | 2.3 ms | | | |
| **`@cornerstonejs/codec-libjxl` 1.2.1** | 387 KB | 1.0 ms | 3.9 ms | 17 MB | 948 KB | yes |
| `icodec` 0.6.0 | 312 KB | 1.1 ms | 4.3 ms | 19 MB | 882 KB | no |
| `jpegxl` 9.1.0 | 183 KB | 1.4 ms | 8.9 ms | 9 MB | 385 KB | yes |
| `@jsquash/jxl` 1.3.0 | 315 KB | 4.3 ms | 18.7 ms | 24 MB | 513 KB | no |
| `jxl-oxide-wasm` 0.12.6, gives PNG | 604 KB | 25 ms | 59 ms | 11 MB | none | |
| `jxl-rs-polyfill` 0.2.0, gives PNG | 535 KB | 19 ms | 71 ms | 12 MB | none | |

- **For decoding alone** this repo has had [a decoder of its own](jxl/README.md) since 2026-12-27: 37 KB, 2.3 to 2.8 times as fast as Cornerstone's in
  WebAssembly, and with smaller sizes from the beginning of a file. Packing, and giving the JPEG back, still take the package.
- **In Cloudflare's runtime** (`workerd`, on this machine) Cornerstone's package took 2.3 ms per tile to pack and 0.9 ms to give the JPEG back, with 53 MB of
  memory for both. 836 of 897 tiles came back byte for byte, and the other 61 with the workaround for unused tables above.
- **Two traps there:** its loader reads `location`, which Workers lack, so set `globalThis.location` first. And import the `.wasm` file as a module and hand it
  over through `instantiateWasm`, because Workers do not compile WebAssembly from bytes.
- **`jpegxl` is the alternative.** At its effort 3 the files are 4% smaller, and it takes tiles with unused tables as they are. But it needs 12.2 and 3.9 ms per
  tile, and one person maintains it.
- **Cost:** about 2 minutes of CPU time for all 41,000 tiles of a median slide, a quarter of a cent (calculated). The paid plan allows at most 5 minutes per
  call, so spread a slide over several.

## From JPEG 2000 to HTJ2K without loss

Both formats store the same numbers and differ only in the last coding step. `open_htj2k_transcode`, a part of OpenHTJ2K, swaps that step.

- **Nothing is lost.** 600 of 600 tiles from 200 random slides gave the same pixels before and after, both in OpenJPEG and in OpenHTJ2K's own decoder.
- **The way back gives the same picture, but not the same file** (600 of 600 tiles). Keep the originals if you need them byte for byte.
- **Check every tile at ingest:** the tool was first released on 23 November 2026.
- **It can run in a Worker.** There is no package, but compiled to wasm it took 1.8 ms per tile in `workerd` and wrote the same 600 files. It has 130 KB with
  gzip and used 17 MB of memory.
- **The faster decoding outweighs the bigger files** from about 6 Mbit/s here, and sooner on slower devices (calculated, one thread).

| One tile | JPEG 2000, Cornerstone's decoder | HTJ2K, this decoder | HTJ2K, Cornerstone's | HTJ2K, OpenHTJ2K's |
|---|--:|--:|--:|--:|
| Full colour | 1.9 ms | 0.5 ms | 0.9 ms | 0.7 ms |
| Colour at half width (57% of these slides) | 2.0 ms | 0.3 ms | **wrong colours** | 0.5 ms |

Colour at half width needs care in the viewer. This decoder repeats it to the full width, or hands out RGB on request, in the same time. OpenHTJ2K's hands out
brightness and colour separately, and the shader has to join them.

## What the viewer must correct

### Brightness of older Aperio slides

They store red, green and blue directly, and libjxl rounds the brightness of such files down to a whole step of their JPEG table. The stored data is right,
and the JPEG comes back exactly, but every JPEG XL decoder shows the picture too dark by a constant:

| JPEG quality of the full scan | Too dark by, of 255 | Measured in Chrome and in Cornerstone's decoder |
|---|--:|--:|
| 70 | 0.5 | 0.49 |
| 30 | 3.1 | 3.23 |

- **Add it back in the shader.** The constant is (1024 mod *q*) / 8, where *q* is the first entry of the JPEG table. It costs nothing there.
- **Store it for each level.** Smaller levels have finer tables and are only 0.1 to 0.5 too dark, so without the correction the brightness jumps while zooming.
- **After that** the picture is as close to the scan as what a JPEG decoder shows: a score of 78.0 against 78.1 at quality 30, and of 88.0 against 88.3 at 70.
- **Single pixels** still differ by up to 36, about 1 on average, because libjxl predicts red and blue from green, and JPEG XL decoders undo that without the
  rounding of the JPEG. Packing without the prediction would take 14% more.
- **Not affected:** slides of the newer kind, and what jpegli writes.
- No report of this was found among libjxl's issues.

### Colour profiles

- **Size:** 13.1 MB in slides of the GT450, 142 KB or 1.7 MB in older ones. The viewer that Cornerstone3D uses (`dicom-microscopy-viewer`) fetches one per
  level. They hardly differ: one and the same file in 200 of 200 older slides, and in 12 of 13 of the GT450.
- **Time:** the viewer applies them on the CPU, in 6.3 ms per tile of 512 after 28 to 46 ms of preparation.
- **As a table on the GPU** they took no measurable time: 15 tiles were drawn in 1.2 ms with and without.

| Table | Size with gzip | Off from the viewer's colours, of 255 |
|---|--:|---|
| 52 x 52 x 52 | 51 to 60 KB | at most 4 to 15, on average 0.1 to 0.3 |
| 103 x 103 x 103 | 270 to 336 KB | at most 3 to 8, on average 0.1 to 0.3 |

## Layout of the archive

| File | Holds |
|---|---|
| `slide.json` | what the viewer needs at once: levels, tile size, pixel spacing, brightness correction, colour table |
| `tiles.bin` | the tiles of all levels, one after another, the smallest level first |
| `index.bin` | the length of every tile: 2 to 3 bytes each, about 100 KB for the median slide with all levels (calculated) |
| `rest.xz` | everything else of the original files, for search, export, and to rebuild them: 2% of their bytes in the test |
| `label.jpg`, `overview.jpg` | the photos, with their own access rule because of patient details |
| `profiles/<checksum>` | colour profile and table, once for all slides that share it |

- **The original of a JPEG slide can always be rebuilt.** 24 of 24 whole DICOM files came back from these parts with the same SHA-256. For JPEG 2000 that needs
  the original tiles, because the way back from HTJ2K does not give the same bytes.
- **Keep the scanner's tile size.** Neighbouring JPEG tiles can be joined without loss, and the scanner's tiles can still be cut out exactly (512 of 512). But
  joining 2x2 of them saves only 2 to 4%, and because more lies outside the view, the screen was full 20% later at 10 Mbit/s. At 50 Mbit/s it was 9% sooner.
- **Add the missing zoom levels.** Between levels a factor of 4 apart the viewer loads up to 16 times the tiles it shows, instead of up to 4 times. A level at
  half size adds 16 to 22% of the full scan's JPEG bytes. Packed and with all levels, a slide still takes about a sixth less than before (calculated).
- **One object per slide, not per tile.** Writing 41,000 tiles as single objects to R2 costs $0.18, as much as storing the slide for three to four years
  (calculated). From 15 March 2027 storage costs $0.0185 instead of $0.015 per GB and month for existing accounts.
- **One URL per tile.** A Worker looks up the range in the index, reads it from R2 and answers with `200`. Then Cloudflare can keep the tile. Ranges of the
  big file itself cannot be relied on: below the Enterprise plan Cloudflare only keeps files up to 512 MB, and `cache.put` refuses `206`. The Worker must
  check access before it looks into the cache, because the cache gives a tile to anyone who asks.
- **Glass last.** The lengths show which tiles are nearly empty. Tell the viewer with one bit per tile (5 KB, calculated), so that it draws their background at
  once and fetches them after the others. Do not drop them: a tile that looks empty may hold faint tissue.

## Browsers

| | JPEG XL |
|---|---|
| Chrome | from 155 |
| Safari, also on iPhones | from 17 |
| Firefox | from 158 |
| Edge, Samsung Internet | not supported |

Where it is missing, Cornerstone's own wasm decoder reads the same tiles: 387 KB to download, and 22 instead of 17 ms per screen. `dicom-microscopy-viewer`
already falls back to it.

## What it means for this decoder

- **Nothing is missing for slides that were coded as HTJ2K:** 5,268 decodes of 1,317 tiles and frames at four sizes agree with OpenJPH, 2,867 of them exactly
  and 2,401 within 1.
- **Sizes above 65,535 pixels,** which 41% of the slides have, are no problem, because each tile is a picture of its own.
- **Colour at half width,** as 57% of the JPEG 2000 slides have it, was the one gap. It is closed since 26 December.
- **Smaller sizes inside a tile** help radiology, but little here. In lossy tiles at full magnification the half-size part already holds 83% of the bytes.

## How it was measured

- **Slides:** the NCI Imaging Data Commons, index 26.0.0. Counts come from the index; tile formats and sizes from random slides, 997 for the kinds of JPEG,
  272 for packing, 170 and 60 for the rest of the JPEG and JPEG 2000 facts.
- **Uncompressed tissue:** three Aperio scans of `rms_mutation_prediction`, chosen because no trace of an earlier JPEG was found in them.
- **Full screen:** two places each on two slides of GTEx and two of a GT450, in a region of medium detail, 45 tiles per screen. They run through the simulated
  link of the [delivery tests](bench/delivery/README.md). Set to 50 Mbit/s, it reached about 30 with such small tiles. A second run differed by up to 4%.
- **Whole files:** 24 levels of 4 to 20 MB.
- **Images without loss:** JPEG XL's usual setting is effort 7, its fastest effort 1.
- **Versions:** OpenHTJ2K `7a370ab`, `workerd` of 2026-12-23, Chrome 159, libjxl 0.13.0, jpegli `c7d342c`, libjpeg-turbo 3.2.1, OpenJPH's
  encoder from `.tools`, `codec-libjxl` 1.2.1, and this decoder at commit `07123c7`, or for colour at half width the version after `66aec78`.

## Not tested

- **Pathologists.** The score is a formula. Have readers check the setting for uncompressed scans and added levels before relying on it.
- **Other scanners.** Nearly all public JPEG slides come from Aperio scanners. Try your own files first.
- **Phones, Safari, Firefox and Edge,** Cloudflare itself, and networks that lose packets.

## Sources

- [Index of the Imaging Data Commons](https://github.com/ImagingDataCommons/idc-index-data/releases/tag/26.0.0)
- DICOM: [HTJ2K](https://www.dicomstandard.org/News-dir/ftsup/docs/sups/sup235.pdf) (14 November 2023),
  [JPEG XL](https://www.dicomstandard.org/News-dir/ftsup/docs/sups/sup232.pdf) (18 September 2024),
  [its three transfer syntaxes](https://dicom.nema.org/medical/dicom/current/output/chtml/part05/sect_A.4.12.html)
- [Codec strategy for digital pathology](https://dcmsys.com/project/codec-strategy-for-digital-pathology-and-large-format-medical-imaging-executive-brief/),
  Dicom Systems
- Browsers: [Chrome](https://developer.chrome.com/blog/jpeg-xl-in-chrome), [Safari](https://webkit.org/blog/14445/webkit-features-in-safari-17-0/),
  [MDN's table](https://raw.githubusercontent.com/mdn/browser-compat-data/main/mediatypes/image/jxl.json), [caniuse](https://caniuse.com/jpegxl)
- libjxl: [where it rounds the brightness](https://github.com/libjxl/libjxl/blob/main/lib/jxl/enc_frame.cc) (`1024 / qt_dc[c]`),
  [where it refuses unused tables](https://github.com/libjxl/libjxl/blob/main/lib/jxl/jpeg/jpeg_data.cc). [jpegli](https://github.com/google/jpegli),
  [SSIMULACRA2](https://github.com/cloudinary/ssimulacra2)
- Converter: [OpenHTJ2K](https://github.com/osamu620/OpenHTJ2K)
- Packages: [codec-libjxl](https://www.npmjs.com/package/@cornerstonejs/codec-libjxl), [jpegxl](https://www.npmjs.com/package/jpegxl),
  [icodec](https://github.com/Kaciras/icodec), [jSquash](https://github.com/jamsinclair/jSquash), [jxl-oxide-wasm](https://www.npmjs.com/package/jxl-oxide-wasm),
  [jxl-rs-polyfill](https://www.npmjs.com/package/jxl-rs-polyfill)
- Cloudflare: [Workers limits](https://developers.cloudflare.com/workers/platform/limits/),
  [Workers prices](https://developers.cloudflare.com/workers/platform/pricing/), [R2 prices](https://developers.cloudflare.com/r2/pricing/),
  [largest file in the cache](https://developers.cloudflare.com/cache/concepts/default-cache-behavior/),
  [Cache API](https://developers.cloudflare.com/workers/runtime-apis/cache/)
- [dicom-microscopy-viewer](https://github.com/ImagingDataCommons/dicom-microscopy-viewer)
