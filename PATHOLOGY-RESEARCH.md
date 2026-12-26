# One format for an archive of pathology slides: research notes

Measured on 2026-12-25 with [tests](bench/pathology/README.md), on public slides, in Chrome on an Apple M2. None of it is built yet.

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
3. **Exceptions:** slides in JPEG 2000 stay as they are, because any other format compresses them a second time, and as JPEG XL they get bigger.
   Fluorescence with 16 bits becomes HTJ2K: JPEG cannot hold it, and HTJ2K decodes 23 times faster than lossless JPEG XL.
4. **Lay the archive out** as [one file of tiles per slide](#layout-of-the-archive), with a small index and the metadata next to it.
5. **Correct [brightness and colour](#what-the-viewer-must-correct) while drawing.** JPEG XL decoders show older Aperio slides up to 3 of 255 too dark, and
   applying a scanner's colour profile the usual way takes longer than decoding.
6. **Ship a JPEG XL decoder for [Edge](#browsers),** which has none.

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
| JPEG 2000, full colour (43% of those slides) | 1.4 at a score of 90 | 0.7 at a score of 90 |
| JPEG 2000, colour at half width (57%) | 1.8 to 1.9 at a score of 90 | 1.45 at a score of 90 |
| Fluorescence, 16 bits | 0.43 of the raw size, nothing lost | 0.46 of the raw size, nothing lost |

JPEG 2000 could become HTJ2K without a second loss, because both store the same numbers. No open tool was found that does it for lossy files. Kakadu may (not
tested).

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

- **A JPEG XL file made from a JPEG has two parts:** the picture, and 271 bytes that say how to rebuild the JPEG. The second part was the same for all tiles
  of a slide, in every slide. Store it once per slide and only the picture per tile, which browsers read just as well. Otherwise the slides take 0.69 instead
  of 0.65 of all bytes.
- **libjxl refuses 12% of the JPEG slides,** because they contain a table that no colour uses. Leave that table out when packing, and keep the original
  headers once per slide.
- **For your own tiles** let jpegli use the standard Huffman tables (`--fixed_code`). Otherwise every tile needs rebuild data of its own.
- **Check at ingest:** unpack every tile again and compare it before you delete an original.
- **Time:** 1.5 ms per tile to pack and 0.6 ms to get the JPEG back, on one core. That is 46 and 18 s for the median full scan (calculated).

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

- **The original can always be rebuilt.** 24 of 24 whole DICOM files came back from these parts with the same SHA-256.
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

Where it is missing, Cornerstone's own wasm decoder reads the same tiles: 374 KB to download, and 22 instead of 17 ms per screen. `dicom-microscopy-viewer`
already falls back to it.

## What it means for this decoder

- **Nothing is missing for slides that were coded as HTJ2K:** 2,796 decodes of 699 tiles at four sizes agree with OpenJPH, 1,450 of them exactly and 1,346
  within 1.
- **Sizes above 65,535 pixels,** which 41% of the slides have, are no problem, because each tile is a picture of its own.
- **Colour at half width** is the one gap. It would matter if JPEG 2000 slides were turned into HTJ2K directly: 57% of them store colour that way.
- **Smaller sizes inside a tile** help radiology, but little here. In lossy tiles at full magnification the half-size part already holds 83% of the bytes.

## How it was measured

- **Slides:** the NCI Imaging Data Commons, index 26.0.0. Counts come from the index; tile formats and sizes from random slides, 997 for the kinds of JPEG,
  272 for packing, 170 and 60 for the rest of the JPEG and JPEG 2000 facts.
- **Uncompressed tissue:** three Aperio scans of `rms_mutation_prediction`, chosen because no trace of an earlier JPEG was found in them.
- **Full screen:** two places each on two slides of GTEx and two of a GT450, in a region of medium detail, 45 tiles per screen. They run through the simulated
  link of the [delivery tests](bench/delivery/README.md). Set to 50 Mbit/s, it reached about 30 with such small tiles. A second run differed by up to 4%.
- **Whole files:** 24 levels of 4 to 20 MB.
- **Versions:** Chrome 159, libjxl 0.13.0, jpegli `c7d342c`, libjpeg-turbo 3.2.1, OpenJPH's encoder from `.tools`, `codec-libjxl` 1.2.1, and this decoder at
  commit `07123c7`.

## Not tested

- **Pathologists.** The score is a formula. Have readers check the setting for uncompressed scans and added levels before relying on it.
- **Other scanners.** Nearly all public JPEG slides come from Aperio scanners. Try your own files first.
- **Phones, Safari, Firefox and Edge,** a real Cloudflare zone, and networks that lose packets.
- **Turning JPEG XL back into JPEG in a Worker or a browser.** It works natively; Cornerstone's module does not offer it.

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
- Cloudflare: [R2 prices](https://developers.cloudflare.com/r2/pricing/),
  [largest file in the cache](https://developers.cloudflare.com/cache/concepts/default-cache-behavior/),
  [Cache API](https://developers.cloudflare.com/workers/runtime-apis/cache/)
- [dicom-microscopy-viewer](https://github.com/ImagingDataCommons/dicom-microscopy-viewer)
