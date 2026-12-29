# What each DICOM image format becomes

What to store an incoming image as so that the two decoders here can show it, and what to leave as it came. In short: images without loss become HTJ2K
without loss, JPEG files are packed as JPEG XL, and segmentations and what fits neither stay as they are. [`ingest()`](ingest/README.md) does all of this.

## Converted

Transfer syntaxes are given without their common beginning, `1.2.840.10008.1.2`. Sizes are compared with what arrived.

| Arrives as | Transfer syntax | Stored as | Size | What is kept |
|---|---|---|---|---|
| Uncompressed, up to 16 bits: grey, colour or with a palette | the beginning alone, `.1`, `.2`, `.1.98`, `.1.99` | HTJ2K without loss | CT, MR, mammography −67%; X-ray −55 to −62%; ultrasound −80% | every pixel |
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
results are `.4.202` (HTJ2K without loss), `.4.203` (lossy HTJ2K) and `.4.111` (JPEG XL), or `.4.112` for JPEG files labelled MONOCHROME1, which `.4.111` does
not allow.

### What JPEG 2000 and JPEG-LS files gain

They grow, because HTJ2K gives up some compression for speed. What they get for it, in WebAssembly on one thread of an Apple M2:

| Arrives as | Time to decode as it came, next to HTJ2K with the decoder here | Subresolution from the first part of the file |
|---|---|---|
| JPEG-LS lossless | 6 to 12 times as long | no |
| JPEG 2000 lossless | 18 to 37 times as long | with some decoders: j2k can, Cornerstone's cannot |
| JPEG 2000, lossy, at a tenth of the raw size | 4 to 9 times as long | the same |

The HTJ2K files that `ingest()` made of the lossless ones need their first 26 to 34% for 1:2, and 6 to 11% for 1:4.

Measured on 2026-12-28 with ten grey images without loss (CT, MR, X-ray, angiography, nuclear medicine, mammography) and five lossy ones, one of them in colour. JPEG-LS was
decoded with CharLS, from `@cornerstonejs/codec-charls` 1.2.8, and JPEG 2000 with the faster of two: [j2k](https://github.com/frames-sg/j2k) 0.15.1, and OpenJPEG from
`@cornerstonejs/codec-openjpeg` 1.3.7. OpenJPEG alone takes 26 to 64 times as long without loss.

## Not converted: keep the original

The last column is the reason that `ingest()` gives.

| What | Why | Reason |
|---|---|---|
| Floating-point numbers, as in parametric maps | the decoder has whole numbers only | `float` |
| Grey values that need more than 25 bits | the decoder refuses some from 26 bits on and nearly all above 30, so it is tried first | `too-many-bits` |
| Colour with more than 16 bits for each channel | the decoder refuses it; seen only in test images | `too-many-bits` |
| Segmentations (DICOM SEG): masks of 1 bit, fractional ones of 8 bits, label maps | HTJ2K takes 1.8 to 3.5 times the bytes of deflate, and lower resolutions of a label map show labels that are not there. Better `.8.1` or `.1.99` | `segmentation` |
| Other images of 1 bit | HTJ2K takes more bytes than deflate here too | `one-bit` |
| JPEG with 4:1:1 colour or arithmetic coding | libjxl cannot pack it | `jpeg-kind` |
| JPEG whose two colour channels differ in size | libjxl packs it, but the decoder refuses it | `jpeg-kind` |
| CMYK, or colour with negative numbers | libjxl cannot pack the first, and the second was left out; none seen | `colour` |
| Lossy JPEG 2000 in several tiles | it can be recoded, but the decoder refuses it; none seen so far | `tiles` |
| HTJ2K in several tiles or quality layers | the decoder refuses it | `tiles` |
| JPEG XL that never was a JPEG file (`.4.110`, often `.4.112`) | the decoder refuses it | `jxl-not-jpeg` |
| More than 65,535 pixels wide or high, or more than 44.7 megapixels (grey HTJ2K: 134) | the decoders refuse it. Slides are no problem, since they come in tiles | `too-large` |
| An overlay in the unused bits of the pixels, as in some old files | it would be lost | `overlay-in-pixels` |
| Video (`.4.100` to `.4.108`) | neither format is for video | `video` |
| Files whose header contradicts the image, or with frames of different kinds | one of both is wrong | `header` |
| Damaged files, private transfer syntaxes, and files without an image | | `damaged`, `syntax`, `no-image`, `not-dicom` |

Most of these can still be shown: decode them on the server and send the pixels as HTJ2K without loss. That does not work for the first three rows, for
images that are too large, and for video, and with label maps only at full resolution. Cornerstone's loader also reads JPEG, JPEG-LS and JPEG 2000 itself.

## Rules for the converter

`ingest()` follows them. They are here for whoever writes another one.

1. **Compare before deleting anything.** Decode the new file with the decoder here. For HTJ2K compare every pixel; only lossy JPEG 2000 may be off by 1, from
   rounding. For JPEG XL rebuild the JPEG file with libjxl and compare every byte. If any step fails, keep the original. That also covers whatever the list
   above lacks.
2. **Go by the image data, not by the label.** `.4.51` holds JPEG of 8 or of 12 bits.
3. **Take the number of bits from the pixels, not from Bits Stored.** In 5 of 943 frames the values needed more bits than the header says.
4. **Recode all of `.4.91` without going through pixels,** even if it uses the wavelet for images without loss. It can be lossy all the same, and its pixels
   would then take up to 3 times the bytes.
5. **Colour JPEG 2000 from old software** can repeat its settings for each colour in the header of a tile, which the decoder refuses. Drop the repeats after
   recoding. The one file seen, written by GDCM 2.0, was exact after that.
6. **Give every image at least one wavelet level,** even if it is only one pixel wide. Without any, OpenJPH's encoder spoils the lowest number that the bits
   allow, which is 0 in most images.
7. **JPEG tiles of slides:** libjxl refuses about 12% because of a table that nothing uses. [What to do](PATHOLOGY-RESEARCH.md#packing-without-loss).
8. **When exporting DICOM:** what was ever lossy stays marked as lossy (0028,2110), also in HTJ2K without loss. HTJ2K must have colour at full size there, but
   lossy JPEG 2000 of some slides has it at half the width, also after recoding.
9. **Mind old JPEG files without loss.** One encoder put 16 needless bits after each jump by 32,768. libjpeg-turbo and others take them for pixels and show a
   shifted picture without a warning. Cut these bits out first.
10. **Count the parts of JPEG 2000 files.** If the header counts too few, OpenJPEG leaves out the last one, also without a warning.
11. **Tell libjxl about red, green and blue.** If DICOM says RGB but the JPEG file does not, libjxl takes the three for brightness and colour differences. An
    "Adobe" mark in the JPEG file prevents that.
12. **Recognize segmentations by their class or their modality.** A few are stored as CT images, with only the modality `SEG` to tell: 12 of 228,920 series in the
    Imaging Data Commons.

## What this rests on

OpenJPH made HTJ2K from pixels, `cjxl --lossless_jpeg=1` of libjxl packed the JPEG files, and `open_htj2k_transcode` of OpenHTJ2K recoded JPEG 2000. The same
encoders are in `ingest/`.

910 public DICOM files went through the first table: the test collections of GDCM, pydicom and pylibjpeg, and a random sample of the Imaging Data Commons.
980 of 981 frames came out right, and 437 of them were checked again after the decoder had learned 32 bits. The other one is a JPEG file as in rule 9: it was
compared with what libjpeg-turbo showed, which was already wrong, so this only came out later. Left over were damaged files, kinds from the second table, and
radiation dose, which was tested later with 24 further files: every value was right. Sizes are for frames of at least 20 KB, since tiny ones can grow. Those
for 8-bit JPEG are from [the benchmarks](jxl/README.md), and the +11% for JPEG 2000 is from
[slides](PATHOLOGY-RESEARCH.md#from-jpeg-2000-to-htj2k-without-loss).

710 of these files went through `ingest()` later, among them that JPEG file, which is right there. [More on that](ingest/README.md#building-and-checking).

31 public segmentations were compared with deflate. HTJ2K took 1.8 times its bytes for 11 with 1 bit, 2 times for 2 that came as JPEG-LS, and 3.5 times for 18
uncompressed ones with 8 or 16 bits. Those 18 would still have become 85% smaller than they came, but 96% with deflate. In five label maps, 0.1 to 10% of the
pixels at edges had a label at half size that is not there at full size.

The rows that nearly double are rare in public data: of 473,000 image series in the Imaging Data Commons, without slides and masks, 152 were 12-bit JPEG and
none near-lossless JPEG-LS.
