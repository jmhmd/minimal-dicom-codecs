# What each DICOM image format becomes

What to store an incoming image as so that the two decoders here can show it, and what to leave as it came. In short: images without loss become HTJ2K
without loss, JPEG files are packed as JPEG XL, and what fits neither stays as it is.

## Converted

Transfer syntaxes are given without their common beginning, `1.2.840.10008.1.2`. Sizes are compared with what arrived.

| Arrives as | Transfer syntax | Stored as | Size | What is kept |
|---|---|---|---|---|
| Uncompressed, up to 16 bits: grey, colour or with a palette | the beginning alone, `.1`, `.2`, `.1.99` | HTJ2K without loss | CT, MR, mammography −67%; X-ray −55 to −62%; ultrasound −80% | every pixel |
| Uncompressed, grey, 32-bit whole numbers: radiation dose | the same | HTJ2K without loss | −76% | every pixel |
| RLE | `.5` | HTJ2K without loss | −28% | every pixel |
| JPEG Lossless | `.4.57`, `.4.70` | HTJ2K without loss | −3 to −13% | every pixel |
| JPEG-LS lossless | `.4.80` | HTJ2K without loss | +6 to +12% | every pixel |
| JPEG 2000 lossless | `.4.90` | HTJ2K without loss | +8% | every pixel |
| JPEG, 8 bits | `.4.50`, sometimes `.4.51` | JPEG XL | −8 to −28% | the JPEG file, byte for byte |
| JPEG 2000, lossy | `.4.91` | HTJ2K, recoded without going through pixels | +8 to +11% | the picture, **not the file** |
| JPEG, 12 bits | `.4.51` | HTJ2K without loss | CT +86%, more if strongly compressed | the picture, **not the file** |
| JPEG-LS near-lossless | `.4.81` | HTJ2K without loss | +50 to +100%, by the error it allowed | the picture, **not the file** |
| HTJ2K | `.4.201`, `.4.202`, `.4.203` | as it is | | everything |
| JPEG XL made from a JPEG file | `.4.111` | as it is | | everything |

The rows with "not the file" lose no further quality, but the original cannot be rebuilt. If it has to be, leave these three as they came. In DICOM the
results are `.4.201` or `.4.202` (HTJ2K without loss), `.4.203` (lossy HTJ2K) and `.4.111` (JPEG XL).

## Not converted: keep the original

| What | Why |
|---|---|
| Floating-point numbers, as in parametric maps | the decoder has whole numbers only |
| Grey values that need more than 25 bits | the decoder refuses some from 26 bits on and nearly all above 30, so try first |
| Colour with more than 16 bits for each channel | the decoder refuses it; seen only in test images |
| Masks of 1 bit (segmentations) | they work, but take 1.8 times the bytes of deflate: better `.8.1` or `.1.99` |
| JPEG with 4:1:1 or CMYK colour, with arithmetic coding, or cut off | libjxl cannot pack it |
| JPEG whose two colour channels differ in size | libjxl packs it, but the decoder refuses it |
| Lossy JPEG 2000 in several tiles | it can be recoded, but the decoder refuses it; none seen so far |
| HTJ2K in several tiles or quality layers | the decoder refuses it |
| JPEG XL that never was a JPEG file (`.4.110`, often `.4.112`) | the decoder refuses it |
| More than 65,535 pixels wide or high, or more than 44.7 megapixels (grey HTJ2K: 134) | the decoders refuse it. Slides are no problem, since they come in tiles |
| Video (`.4.100` to `.4.108`) | neither format is for video |

Most of these can still be shown: decode them on the server and send the pixels as HTJ2K without loss. That does not work for the first three rows, for
images that are too large, and for video. Cornerstone's loader also reads JPEG, JPEG-LS and JPEG 2000 itself.

## Rules for the converter

1. **Compare before deleting anything.** Decode the new file with the decoder here and compare every pixel; only lossy JPEG 2000 may be off by 1, from
   rounding. For JPEG XL also rebuild the JPEG file with libjxl and compare every byte. If any step fails, keep the original. That also covers whatever the
   list above lacks.
2. **Go by the image data, not by the label.** `.4.51` holds JPEG of 8 or of 12 bits.
3. **Take the number of bits from the pixels, not from Bits Stored.** In 5 of 943 frames the values needed more bits than the header says.
4. **Recode all of `.4.91` without going through pixels,** even if it uses the wavelet for images without loss. It can be lossy all the same, and its pixels
   would then take up to 3 times the bytes.
5. **Colour JPEG 2000 from old software** can repeat its settings for each colour in the header of a tile, which the decoder refuses. Drop the repeats after
   recoding. The one file seen, written by GDCM 2.0, was exact after that.
6. **Give grey images of more than 16 bits at least one wavelet level.** Without any, OpenJPH's encoder spoils them.
7. **JPEG tiles of slides:** libjxl refuses about 12% because of a table that nothing uses. [What to do](PATHOLOGY-RESEARCH.md#packing-without-loss).
8. **When exporting DICOM:** what was ever lossy stays marked as lossy (0028,2110), also in HTJ2K without loss. HTJ2K must have colour at full size there, but
   lossy JPEG 2000 of some slides has it at half the width, also after recoding.

## What this rests on

This repository only decodes. OpenJPH made HTJ2K from pixels, `cjxl --lossless_jpeg=1` of libjxl packed the JPEG files, and `open_htj2k_transcode` of OpenHTJ2K
recoded JPEG 2000.

910 public DICOM files went through the first table: the test collections of GDCM, pydicom and pylibjpeg, and a random sample of the Imaging Data Commons.
All 981 frames came out right, and 437 of them were checked again after the decoder had learned 32 bits. Left over were damaged files, kinds from the second
table, and radiation dose, which was tested later with 24 further files: every value was right. Sizes are for frames of at least 20 KB, since tiny ones can
grow. Those for 8-bit JPEG are from [the benchmarks](jxl/README.md), and the +11% for JPEG 2000 is from
[slides](PATHOLOGY-RESEARCH.md#from-jpeg-2000-to-htj2k-without-loss).

The rows that nearly double are rare in public data: of 473,000 image series in the Imaging Data Commons, without slides and masks, 152 were 12-bit JPEG and
none near-lossless JPEG-LS.
