"""Makes ingest/testdata/: a small DICOM file for each row of FORMATS.md and each oddity that ingest/src knows, and expected.json with what has to become of
each. The pixels in it are those drawn here, or what the decoders of imagecodecs make of them, never what ingest() made.
  build/pathology/py/bin/python scripts/make-ingest-fixtures.py"""
import hashlib, io, json, struct, zlib
from pathlib import Path

import imagecodecs as ic
import numpy as np
from PIL import Image
from pydicom import dcmread
from pydicom.dataset import Dataset, FileMetaDataset
from pydicom.encaps import encapsulate
from pydicom.pixels.encoders import RLELosslessEncoder
from pydicom.uid import RLELossless

OUT, UID = Path(__file__).resolve().parent.parent / "ingest/testdata", "1.2.840.10008.1.2"
CLASS = "1.2.840.10008.5.1.4.1.1"; CT, SECONDARY, SEGMENTATION, LABEL_MAP, SLIDE = f"{CLASS}.2", f"{CLASS}.7", f"{CLASS}.66.4", f"{CLASS}.66.7", f"{CLASS}.77.1.6"
y, x = np.mgrid[:50, :75]; random = np.random.default_rng(1)
ct = (1900 * np.sin(x / 9) * np.cos(y / 7) + random.normal(0, 15, x.shape)).astype(np.int16)  # 12 bits with a sign
cr, grey = (ct + 2048).astype(np.uint16), ((ct + 2048) >> 4).astype(np.uint8)
colour = np.stack([grey, 200 - x - y // 2, 60 + (grey // 3)[:, ::-1]], -1).astype(np.uint8)
clip = np.stack([grey, grey[::-1], 255 - grey])
expected = {}


def file(name, syntax, pixels, like, bits, label="MONOCHROME2", frames=1, save={}, **more):
    """Writes a file. `pixels` are bytes, or a list with the image files of the frames. `like` has the size and type of a frame."""
    d = Dataset(); d.preamble = bytes(128); m = d.file_meta = FileMetaDataset(); m.FileMetaInformationGroupLength = 0; m.FileMetaInformationVersion = b"\0\1"
    d.SOPClassUID, d.SOPInstanceUID, d.PatientName, d.Modality = SECONDARY, f"1.2.3.{len(expected) + 1}", "Test^" + name, "OT"
    m.MediaStorageSOPClassUID, m.MediaStorageSOPInstanceUID, m.TransferSyntaxUID, m.ImplementationClassUID = SECONDARY, d.SOPInstanceUID, UID + syntax if syntax[:1] in ("", ".") else syntax, "1.2.3"
    if frames > 1 or isinstance(pixels, list) and len(pixels) > 1: d.NumberOfFrames = max(frames, len(pixels) if isinstance(pixels, list) else 1)
    d.Rows, d.Columns = like.shape[:2]; d.SamplesPerPixel = like.shape[2] if like.ndim > 2 else 1; d.PhotometricInterpretation = label
    if like.ndim > 2: d.PlanarConfiguration = 0
    d.BitsAllocated, d.BitsStored, d.HighBit, d.PixelRepresentation = 8 * like.itemsize, bits, bits - 1, int(like.dtype.kind == "i")
    if pixels is not None: d.PixelData = encapsulate(pixels) if isinstance(pixels, list) else pixels + bytes(len(pixels) % 2); d["PixelData"].VR = "OB" if isinstance(pixels, list) or like.itemsize == 1 else "OW"
    for k, v in more.items():
        if v is None: del d[k]
        else: setattr(d, k, v)
    if "BitsStored" in more and "HighBit" not in more: d.HighBit = more["BitsStored"] - 1
    if syntax == ".8.1": d["PixelData"].is_undefined_length = True
    # pydicom does not know the transfer syntaxes of JPEG XL, so it has to be told how to write.
    d.save_as(OUT / f"{name}.dcm", force_encoding=True, **{"implicit_vr": syntax == "", "little_endian": True, **save})
    return d


def becomes(name, source, stored, want, changes="", label="MONOCHROME2", exact=True, jpeg=None, steps=True, **more):
    """What has to become of a file: `want` are the pixels of all frames as the decoder has to give them, `changes` the fields that get another value.
    In `more` can be `sizes`, how many sizes there are, and `values`, some fields as they have to be in DICOM JSON."""
    a = want if isinstance(want, list) else [want]; e = expected[name] = {"from": source, "transferSyntax": UID + stored, "label": label, "frames": len(a), "changes": changes.split(), "steps": steps}
    e["type"] = {"u": "Uint", "i": "Int"}[a[0].dtype.kind] + f"{8 * a[0].itemsize}Array"
    if exact: e["pixels"] = hashlib.sha1(b"".join(f.tobytes() for f in a)).hexdigest()
    else: e["means"] = [[round(float(m), 2) for m in np.atleast_1d(f.mean((0, 1)))] for f in a]
    if jpeg: e["jpeg"] = hashlib.sha1(b"".join(jpeg)).hexdigest()
    e.update(more)


def deflates(name, source, frames, changes=""):
    """The same for what is deflated. `frames` are the pixels as DICOM has them without compression, bool for 1 bit. Only complete files can have floating-point numbers."""
    plain = lambda a: np.packbits(a, bitorder="little").tobytes() if a.dtype == bool else a.astype(a.dtype.newbyteorder("<")).tobytes()
    a, sha = np.stack(frames), lambda b: hashlib.sha1(b).hexdigest(); whole = plain(a); floats = a.dtype.kind == "f"
    expected[name] = {"deflated": True, "from": source, "transferSyntax": UID + (".1.99" if floats else ".8.1"), "changes": changes.split(), **({} if floats else {"frames": [sha(plain(f)) for f in a]}),
        "tag": {"f4": "7FE00008", "f8": "7FE00009"}.get(a.dtype.str[1:], "7FE00010"), "vr": {"f4": "OF", "f8": "OD", "u2": "OW"}.get(a.dtype.str[1:], "OB"), "length": len(whole) + len(whole) % 2, "pixels": sha(whole + bytes(len(whole) % 2))}


def refused(name, reason): expected[name] = {"reason": reason}


# ---- uncompressed and run-length coded
LOSSY, LABEL, PLANAR, ALLOCATED, STORED = "00282110 00282112 00282114", "00280004", "00280006", "00280100", "00280101 00280102"
file("implicit", "", ct.tobytes(), ct, 12); becomes("implicit", "uncompressed", ".4.202", ct)
file("frames", ".1", clip.tobytes(), grey, 8, "MONOCHROME1", 3); becomes("frames", "uncompressed", ".4.202", list(clip), label="MONOCHROME1")
file("big-endian", ".2", np.stack([cr, cr[::-1]]).astype(">u2").tobytes(), cr, 12, frames=2, save={"little_endian": False}); becomes("big-endian", "uncompressed", ".4.202", [cr, cr[::-1]])
odd = clip[:2, :49]; d = file("big-endian-bytes", ".2", odd.reshape(-1, 2)[:, ::-1].tobytes(), odd[0], 8, frames=2, save={"little_endian": False})
d["PixelData"].VR = "OW"; d.save_as(OUT / "big-endian-bytes.dcm", force_encoding=True, implicit_vr=False, little_endian=False)
becomes("big-endian-bytes", "uncompressed", ".4.202", list(odd))
file("deflated", ".1.99", ct.tobytes(), ct, 12); becomes("deflated", "deflate", ".4.202", ct)
file("in-fragments", ".1.98", [grey.tobytes(), grey[::-1].tobytes()], grey, 8); becomes("in-fragments", "uncompressed", ".4.202", [grey, grey[::-1]])
file("planar", ".1", colour.transpose(2, 0, 1).tobytes(), colour, 8, "RGB", PlanarConfiguration=1); becomes("planar", "uncompressed", ".4.202", colour, f"{LABEL} {PLANAR}", "YBR_RCT")
deep = (colour.astype(np.uint16) << 6) + 9; file("deep-colour", ".1", deep.tobytes(), deep, 14, "RGB"); becomes("deep-colour", "uncompressed", ".4.202", deep, LABEL, "YBR_RCT")
table = dict(RedPaletteColorLookupTableDescriptor=[256, 0, 8], RedPaletteColorLookupTableData=bytes(range(256)))
file("palette", ".1", grey.tobytes(), grey, 8, "PALETTE COLOR", **table, **{k.replace("Red", c): v for k, v in table.items() for c in ("Green", "Blue")}); becomes("palette", "uncompressed", ".4.202", grey, label="PALETTE COLOR")
even = colour[:, :74]; half = even[:, ::2, 1:]; file("half-colour", ".1", np.dstack([even[:, ::2, 0], even[:, 1::2, 0], half]).tobytes(), even, 8, "YBR_FULL_422")
becomes("half-colour", "uncompressed", ".4.202", np.dstack([even[..., :1], half.repeat(2, 1)]), LABEL, "YBR_FULL")
dose = cr.astype(np.uint32) * 1000 + 7; file("dose", ".1", dose.tobytes(), dose, 32); becomes("dose", "uncompressed", ".4.202", dose, STORED, values={"00280101": {"vr": "US", "Value": [22]}})
low = cr.astype(np.uint32); file("dose-low", ".1", low.tobytes(), low, 32); becomes("dose-low", "uncompressed", ".4.202", low, STORED, values={"00280100": {"vr": "US", "Value": [32]}, "00280101": {"vr": "US", "Value": [17]}})
file("more-bits", ".1", (cr * 2).tobytes(), cr, 12); becomes("more-bits", "uncompressed", ".4.202", cr * 2, STORED, values={"00280101": {"vr": "US", "Value": [13]}, "00280102": {"vr": "US", "Value": [12]}})
none = cr * (x % 3 > 0) * (y % 3 > 0)
for name, a in dict(narrow=none[:, 1:2], flat=none[1:2], pixel=none[:1, :1], **{"narrow-dose": none[:, 1:2].astype(np.uint32) * 1000}).items(): file(name, ".1", a.tobytes(), a, 8 * a.itemsize); becomes(name, "uncompressed", ".4.202", a, STORED if a.itemsize > 2 else "")
rows, columns = np.mgrid[:2100, :2200]; plate = ((rows // 100 + columns // 100) * 90 + rows % 100).astype(np.uint16)
file("mammogram", ".1.99", plate.tobytes(), plate, 12); becomes("mammogram", "deflate", ".4.202", plate, sizes=7)
file("no-upper-bits", ".1", (ct & 0xfff).tobytes(), ct, 12); becomes("no-upper-bits", "uncompressed", ".4.202", ct)
rle = lambda a, **k: RLELosslessEncoder.encode(a.astype(a.dtype.newbyteorder("<")).tobytes(), rows=a.shape[0], columns=a.shape[1], samples_per_pixel=a.shape[2] if a.ndim > 2 else 1, bits_allocated=8 * a.itemsize,
    bits_stored=8 * a.itemsize, pixel_representation=0, number_of_frames=1, photometric_interpretation="RGB" if a.ndim > 2 else "MONOCHROME2", planar_configuration=0, encoding_plugin="pydicom")
file("rle", ".5", [rle(cr), rle(cr[::-1])], cr, 12); becomes("rle", "rle", ".4.202", [cr, cr[::-1]])
file("rle-colour", ".5", [rle(colour)], colour, 8, "RGB"); becomes("rle-colour", "rle", ".4.202", colour, LABEL, "YBR_RCT")

# ---- JPEG
lossless = lambda a, bits: ic.jpeg8_encode(a, lossless=True, predictor=1, bitspersample=bits)
file("jpeg-lossless", ".4.70", [lossless(cr, 16)], cr, 12); becomes("jpeg-lossless", "jpeg-lossless", ".4.202", cr)
file("jpeg-lossless-signed", ".4.57", [lossless(ct.view(np.uint16), 16)], ct, 12); becomes("jpeg-lossless-signed", "jpeg-lossless", ".4.202", ct)
j = bytearray(lossless(cr, 16)); at = j.index(b"\xff\xda"); j[at + 2 + struct.unpack(">H", j[at + 2:at + 4])[0] - 2] = 63
file("jpeg-lossless-last", ".4.70", [bytes(j)], cr, 12); becomes("jpeg-lossless-last", "jpeg-lossless", ".4.202", cr)


def needless_bits(a):
    """JPEG without loss as an old encoder wrote it, with 16 more bits after the code for a jump by 32768. All codes have 5 bits here."""
    bits, before = "", np.concatenate([[1 << 15], a[1:, 0] * 0 + a[:-1, 0]]) if a.shape[0] > 1 else [1 << 15]
    for row, first in zip(a.astype(int), before):
        for v, p in zip(row, [int(first), *row[:-1]]):
            d = ((v - p + 32768) & 0xffff) - 32768; n = 16 if d == -32768 else int(abs(d)).bit_length()
            bits += f"{n:05b}" + ("0" + "1" * 15 if n == 16 else f"{d if d > 0 else d + (1 << n) - 1:0{n}b}" if n else "")
    bits += "1" * (-len(bits) % 8); data = int(bits, 2).to_bytes(len(bits) // 8, "big").replace(b"\xff", b"\xff\0")
    head = b"\xff\xd8\xff\xc4" + struct.pack(">H", 2 + 17 + 17) + b"\0" + bytes([0, 0, 0, 0, 17] + [0] * 11) + bytes(range(17))
    return head + b"\xff\xc3" + struct.pack(">HBHHB", 11, 16, *a.shape, 1) + b"\1\x11\0" + b"\xff\xda" + struct.pack(">HB", 8, 1) + b"\1\0\1\0\0" + data + b"\xff\xd9"


old = cr.copy(); old[0, 0] = 0; old[20, 30:33] = 5, 32773, 5; file("jpeg-lossless-needless-bits", ".4.70", [needless_bits(old)], old, 16); becomes("jpeg-lossless-needless-bits", "jpeg-lossless", ".4.202", old)
photo = [ic.jpeg8_encode(c, 90, subsampling="420") for c in (colour, colour[::-1])]; rgb = [ic.jpeg8_decode(j) for j in photo]
file("jpeg", ".4.50", photo, colour, 8, "YBR_FULL_422", LossyImageCompression="01", LossyImageCompressionRatio="9", LossyImageCompressionMethod="ISO_10918_1")
becomes("jpeg", "jpeg", ".4.111", rgb, label="YBR_FULL_422", exact=False, jpeg=photo)
j = ic.jpeg8_encode(grey, 90); file("jpeg-grey", ".4.51", [j], grey, 8, "MONOCHROME1"); becomes("jpeg-grey", "jpeg", ".4.112", ic.jpeg8_decode(j), LOSSY, "MONOCHROME1", False, [j], sizes=4, values={"00282110": {"vr": "CS", "Value": ["01"]}, "00282112": {"vr": "DS", "Value": [round(grey.size / (len(j) + len(j) % 2), 2)]}, "00282114": {"vr": "CS", "Value": ["ISO_10918_1"]}})
direct = ic.jpeg8_encode(colour, 60, colorspace="RGB", outcolorspace="RGB"); at = direct.index(b"\xff\xee"); bare = bytearray(direct[:at] + direct[at + 16:])
for mark, first in (b"\xff\xc0", 10), (b"\xff\xda", 5):
    for k in range(3): bare[bare.index(mark) + first + k * (3 if mark == b"\xff\xc0" else 2)] = k + 1
bare = bytes(bare); file("jpeg-unmarked", ".4.50", [bare], colour, 8, "RGB"); becomes("jpeg-unmarked", "jpeg", ".4.111", ic.jpeg8_decode(direct, colorspace="RGB", outcolorspace="RGB"), LOSSY, "RGB", False, [bare])
at = direct.index(b"\xff\xdb"); tile = direct[:at] + b"\xff\xdb" + struct.pack(">HB", 67, 3) + bytes([99] * 64) + direct[at:]
file("slide", ".4.50", [tile, tile], colour, 8, "RGB", SOPClassUID=SLIDE); becomes("slide", "jpeg", ".4.111", [ic.jpeg8_decode(direct, colorspace="RGB", outcolorspace="RGB")] * 2, LOSSY, "RGB", False, [tile, tile], False)
j = ic.jpeg8_encode(cr, 90, bitspersample=12); file("jpeg-12-bit", ".4.51", [j], cr, 12); becomes("jpeg-12-bit", "jpeg-12-bit", ".4.202", ic.jpeg8_decode(j), LOSSY)
sof = direct.index(b"\xff\xc0"); patched = lambda at, *v: direct[:at] + bytes(v) + direct[at + len(v):]
for name, j in dict(arithmetic=patched(sof, 0xff, 0xc9), quarter=patched(sof + 11, 0x41), uneven=patched(sof + 11, 0x22, 0, 2, 0x11, 0, 3, 0x12)).items(): file("jpeg-" + name, ".4.50", [j], colour, 8, "RGB"); refused("jpeg-" + name, "jpeg-kind")
file("jpeg-kinds", ".4.50", [photo[0], ic.jpeg8_encode(colour, 90, subsampling="444")], colour, 8, "YBR_FULL_422"); refused("jpeg-kinds", "header")
cmyk = np.dstack([colour, grey]); file("jpeg-cmyk", ".4.50", [ic.jpeg8_encode(cmyk, 80, colorspace="CMYK", outcolorspace="CMYK")], colour, 8, "RGB"); refused("jpeg-cmyk", "colour")

# ---- JPEG-LS
j = ic.jpegls_encode(cr, 0, bitspersample=12); file("jpeg-ls", ".4.80", [j], cr, 12); becomes("jpeg-ls", "jpeg-ls", ".4.202", cr)
j = ic.jpegls_encode(grey, 3); file("jpeg-ls-near", ".4.81", [j], grey, 8); becomes("jpeg-ls-near", "jpeg-ls-near", ".4.202", ic.jpegls_decode(j), LOSSY)

# ---- JPEG 2000 and HTJ2K
j2k = lambda a, **k: ic.jpeg2k_encode(a, **{"codecformat": "j2k", "reversible": True, **k})
file("jpeg-2000", ".4.90", [j2k(ct, bitspersample=12)], ct, 12); becomes("jpeg-2000", "jpeg-2000", ".4.202", ct)
boxed = ic.jpeg2k_encode(colour, codecformat="jp2", reversible=True)[:-2] + bytes(5); at = boxed.index(b"jp2c") - 4; boxed = boxed[:at] + struct.pack(">I", len(boxed) - at) + boxed[at + 4:]
file("jpeg-2000-boxed", ".4.90", [boxed], colour, 8, "RGB"); becomes("jpeg-2000-boxed", "jpeg-2000", ".4.202", colour, LABEL, "YBR_RCT")
whole = j2k(cr, bitspersample=12); at = whole.index(b"\xff\x90"); data = whole[at + 14:-2]; third = len(data) // 3
parts = [data[:third], data[third:2 * third], data[2 * third:]]; counted = whole[:at] + b"".join(b"\xff\x90" + struct.pack(">HHIBB", 10, 0, 14 + len(p), i, 2) + b"\xff\x93" + p for i, p in enumerate(parts)) + b"\xff\xd9"
file("jpeg-2000-parts", ".4.90", [counted], cr, 12); becomes("jpeg-2000-parts", "jpeg-2000", ".4.202", cr)
d = file("jpeg-2000-signed", ".4.90", [j2k(ct, bitspersample=12)], cr, 12, SmallestImagePixelValue=0); d.add_new(0x00280106, "US", 65535 - 1899)
r = Dataset(); r.add_new(0x00409216, "US", 65535); d.add_new(0x00409096, "SQ", [r]); d.save_as(OUT / "jpeg-2000-signed.dcm")
becomes("jpeg-2000-signed", "jpeg-2000", ".4.202", ct, "00280103 00280106 00409096", values={"00280106": {"vr": "SS", "Value": [-1900]}, "00409096": {"vr": "SQ", "Value": [{"00409216": {"vr": "SS", "Value": [-1]}}]}})
file("jpeg-2000-kinds", ".4.90", [whole, j2k(cr, bitspersample=16)], cr, 12); refused("jpeg-2000-kinds", "header")
lossy = j2k(colour, level=42, reversible=False); file("jpeg-2000-lossy", ".4.91", [lossy], colour, 8, "YBR_ICT"); becomes("jpeg-2000-lossy", "jpeg-2000-lossy", ".4.203", ic.jpeg2k_decode(lossy), LOSSY, "YBR_ICT", False)
exact = j2k(colour); file("jpeg-2000-exact", ".4.91", [exact], colour, 8, "YBR_RCT"); becomes("jpeg-2000-exact", "jpeg-2000-lossy", ".4.203", colour, "", "YBR_RCT")
segment = lambda b, mark: b[(at := b.index(mark)) + 4:at + 2 + struct.unpack(">H", b[at + 2:at + 4])[0]]
cod, qcd, at = segment(exact, b"\xff\x52"), segment(exact, b"\xff\x5c"), exact.index(b"\xff\x90")
again = b"".join(b"\xff\x53" + struct.pack(">H", 9) + bytes([c, cod[0] & 1]) + cod[5:] + b"\xff\x5d" + struct.pack(">HB", 3 + len(qcd), c) + qcd for c in range(3))
repeated = exact[:at + 6] + struct.pack(">I", struct.unpack(">I", exact[at + 6:at + 10])[0] + len(again)) + exact[at + 10:at + 12] + again + exact[at + 12:]
file("jpeg-2000-repeats", ".4.91", [repeated], colour, 8, "YBR_RCT"); becomes("jpeg-2000-repeats", "jpeg-2000-lossy", ".4.203", colour, "", "YBR_RCT")
def tiled(a, **k): f = io.BytesIO(); Image.fromarray(a).save(f, "JPEG2000", tile_size=(32, 32), no_jp2=True, **k); return f.getvalue()
file("jpeg-2000-tiles", ".4.91", [tiled(colour, irreversible=True, quality_mode="dB", quality_layers=[42])], colour, 8, "YBR_ICT"); refused("jpeg-2000-tiles", "tiles")
file("jpeg-2000-tiles-exact", ".4.90", [tiled(grey)], grey, 8); becomes("jpeg-2000-tiles-exact", "jpeg-2000", ".4.202", grey)
ht = lambda a, **k: ic.htj2k_encode(a, **{"reversible": True, "prog_order": "RPCL", "tlm": True, "tilepart": "RESOLUTIONS", **k})
file("htj2k", ".4.202", [ht(cr, bitspersample=12)], cr, 12); becomes("htj2k", "htj2k", ".4.202", cr)
file("htj2k-tiles", ".4.201", [ht(cr, bitspersample=12, tile=(32, 32))], cr, 12); becomes("htj2k-tiles", "htj2k", ".4.202", cr)

# ---- JPEG XL
pack = lambda j: ic.jpegxl_encode_jpeg(j, usecontainer=True)  # without steps
file("jpeg-xl", ".4.111", [pack(j) for j in photo], colour, 8, "YBR_FULL_422"); becomes("jpeg-xl", "jpeg-xl", ".4.111", rgb, LOSSY, "YBR_FULL_422", False, photo)
file("jpeg-xl-lossless", ".4.110", [ic.jpegxl_encode(colour, lossless=True)], colour, 8, "RGB"); becomes("jpeg-xl-lossless", "jpeg-xl-lossless", ".4.202", colour, LABEL, "YBR_RCT")

# ---- frames in several fragments, with a table of offsets that is wrong or empty, and an end mark too many
cut = lambda b, n: [b[i:i + n] for i in range(0, len(b), n)]; item = lambda b: b"\xfe\xff\x00\xe0" + struct.pack("<I", len(b) + len(b) % 2) + b + bytes(len(b) % 2); END = b"\xfe\xff\xdd\xe0\0\0\0\0"
two = [j2k(a, bitspersample=12) for a in (cr, cr[::-1])]; pieces = b"".join(item(p) for t in two for p in cut(t, 1000))
for name, offsets in ("fragments", b""), ("wrong-offsets", struct.pack("<2I", 0, 1234)):
    d = file(name, ".4.90", two, cr, 12); d.PixelData = item(offsets) + pieces + END; d.save_as(OUT / f"{name}.dcm"); becomes(name, "jpeg-2000", ".4.202", [cr, cr[::-1]])

# The second fragment begins like an image, with a small picture inside the first one, so that only the table tells where the second one is.
small, first = ic.jpeg8_encode(grey[:8, :8]), ic.jpeg8_encode(grey, 90); start = first[:2] + b"\xff\xe1" + struct.pack(">H", 2 + 12 + len(small)) + bytes(12)
seen = [start + small + first[2:], ic.jpeg8_encode(grey[::-1], 90)]; head = item(start); offsets = struct.pack("<2I", 0, len(head) + len(item(seen[0][len(start):])))
d = file("small-picture", ".4.50", seen, grey, 8); d.PixelData = item(offsets) + head + item(seen[0][len(start):]) + item(seen[1]) + END; d.save_as(OUT / "small-picture.dcm")
becomes("small-picture", "jpeg", ".4.111", [ic.jpeg8_decode(j) for j in seen], LOSSY, exact=False, jpeg=seen)
d = file("icon", ".4.90", [whole], cr, 12); i = Dataset(); i.Rows = i.Columns = 8; i.PixelData = encapsulate([ic.jpeg2k_encode(grey[:8, :8], codecformat="j2k", reversible=True)]); i["PixelData"].VR = "OB"; i["PixelData"].is_undefined_length = True
d.IconImageSequence = [i]; d.save_as(OUT / "icon.dcm"); becomes("icon", "jpeg-2000", ".4.202", cr, "00880200")

# ---- the rest of what is refused, and two that are deflated
no_bits = dict(BitsStored=None, HighBit=None, PixelRepresentation=None)
file("float", ".1", None, cr, 12, FloatPixelData=cr.astype(np.float32).tobytes(), BitsAllocated=32, **no_bits); deflates("float", "uncompressed", [cr.astype(np.float32)])
file("no-image", ".1", None, cr, 12); refused("no-image", "no-image")
file("mask", ".1", bytes(50 * 75 // 8 + 1), grey, 1, BitsAllocated=1); deflates("mask", "uncompressed", [np.zeros((50, 75), bool)])
noise = random.integers(0, 2**32, (50, 75), np.uint32); file("noise", ".1", noise.tobytes(), noise, 32); refused("noise", "too-many-bits")
wide = colour.astype(np.uint32) << 20; file("wide-colour", ".1", wide.tobytes(), wide, 32, "RGB"); refused("wide-colour", "too-many-bits")
file("large", ".1", bytes(100), grey, 8, Rows=40000, Columns=40000); refused("large", "too-large")
file("video", ".4.102", [bytes(100)], colour, 8, "YBR_PARTIAL_420"); refused("video", "video")
file("private-syntax", "1.2.840.113619.5.2", ct.tobytes(), ct, 12, save={"implicit_vr": True}); refused("private-syntax", "syntax")
file("other-size", ".4.80", [ic.jpegls_encode(cr[:40], 0, bitspersample=12)], cr, 12); refused("other-size", "header")
file("too-short", ".1", cr.tobytes()[:-500], cr, 12); refused("too-short", "damaged")
file("too-many-frames", ".1", clip.tobytes(), grey, 8); refused("too-many-frames", "header")
file("other-colours", ".1", colour.tobytes(), colour, 8, "HSV"); refused("other-colours", "colour")
d = file("overlay-in-pixels", ".1", cr.tobytes(), cr, 12); refused("overlay-in-pixels", "overlay-in-pixels")
for tag, vr, v in (0x10, "US", 50), (0x11, "US", 75), (0x40, "CS", "G"), (0x50, "SS", [1, 1]), (0x100, "US", 16), (0x102, "US", 12): d.add_new(0x60000000 + tag, vr, v)
d.save_as(OUT / "overlay-in-pixels.dcm")

# ---- a header with every type of value and several character sets, and what pydicom makes of it
d = file("header", ".1", ct.tobytes(), ct, 12, SpecificCharacterSet=["", "ISO 2022 IR 87"], PatientName="Yamada^Tarou=山田^太郎=やまだ^たろう", PatientBirthDate="", OtherPatientNames=["A^B", "C"])
for tag, vr, v in ((0x00080306, "UC", "a long code"), (0x00080120, "UR", "https://example.org/a?b=c"), (0x00102000, "LO", ["one", "", "two "]), (0x00104000, "LT", " a\\b\r\nc "), (0x0040A160, "UT", "text"),
    (0x00280009, "AT", 0x00181063), (0x00181063, "DS", ["33.3", "-1e2"]), (0x00200013, "IS", "7"), (0x00189074, "DT", "20261228120000.5+0100"), (0x00101010, "AS", "042Y"), (0x00080030, "TM", "101112"),
    (0x00189087, "FD", 1.1), (0x00189089, "FD", [0.0, -1.5, 1e300]), (0x00186020, "SL", -7), (0x00186018, "UL", 4000000000), (0x00720082, "SV", -(2**60)), (0x00720083, "UV", 2**63), (0x00720076, "FL", 0.5),
    (0x00280106, "SS", -2000), (0x00281101, "US", [256, 0, 16]), (0x00189020, "CS", ""), (0x00110010, "LO", "TEST"), (0x00111001, "OB", b"\1\2\3\4"), (0x00111002, "UN", b"\5\6"), (0x00111003, "OW", b"\7\0"),
    (0x00030010, "LO", "TEST"), (0x00031001, "LO", "in a group that DICOM does not allow")): d.add_new(tag, vr, v)
names = [("ISO_IR 192", "Größe^Ω=山田"), ("ISO_IR 100", "Äneas^Rüdiger"), ("ISO_IR 144", "Люкceмбypг"), ("GB18030", "Wang^XiaoDong=王^小东"), ("\\ISO 2022 IR 149", "Hong^Gildong=洪^吉洞=홍^길동"), ("ISO_IR 13\\ISO 2022 IR 87", "ﾔﾏﾀﾞ^ﾀﾛｳ=山田^太郎=やまだ^たろう")]
items = []
for charset, person in names: i = Dataset(); i.SpecificCharacterSet = charset.split("\\"); i.PatientName = person; i.ReferencedSOPSequence = [Dataset()]; i.is_undefined_length_sequence_item = True; items.append(i)
d.add_new(0x00081140, "SQ", items); d.add_new(0x00081115, "SQ", []); d.add_new(0x00400555, "SQ", [Dataset(), Dataset()]); d.add_new(0xfffcfffc, "OB", bytes(100)); d.add_new(0x7fe10010, "LO", "TEST"); d.add_new(0x7fe11001, "OB", bytes(6))
d[0x00081140].is_undefined_length = True; d.save_as(OUT / "header.dcm"); becomes("header", "uncompressed", ".4.202", ct); read = dcmread(OUT / "header.dcm")
expected["header"]["metadata"] = {k: v for k, v in json.loads(read.to_json()).items() if k not in ("7FE00010", "FFFCFFFC")}

# ---- segmentations, which are deflated. Two are only recognized by their class and by their modality
labels = np.digitize(cr, [1000, 2000, 3000]).astype(np.uint8); chance = np.where(labels == 3, grey, 0).astype(np.uint8); seg = dict(Modality="SEG", SOPClassUID=SEGMENTATION); one = dict(BitsAllocated=1, **seg)
masks = [labels == 3, labels == 2, labels[::-1] == 3]; bits = lambda *a: np.packbits(np.stack(a), bitorder="little").tobytes()  # frames of 3750 bits, so that the others begin inside a byte
file("segmentation", ".1", bits(masks[0]), grey, 1, **one); deflates("segmentation", "uncompressed", masks[:1])
file("segmentation-fractional", ".4.80", [ic.jpegls_encode(chance, 0)], chance, 8, **seg); deflates("segmentation-fractional", "jpeg-ls", [chance])
file("label-map", ".1.99", labels.tobytes(), labels, 8, SOPClassUID=LABEL_MAP); deflates("label-map", "deflate", [labels])
wide = labels.astype(np.uint16); file("label-map-as-ct", ".1", wide.tobytes(), wide, 16, Modality="SEG", SOPClassUID=CT); deflates("label-map-as-ct", "uncompressed", [wide])
file("segmentation-frames", "", bits(*masks), grey, 1, frames=3, **one); deflates("segmentation-frames", "uncompressed", masks)
d = file("segmentation-big-endian", ".2", (b := np.frombuffer(bits(*masks) + b"\0", np.uint8)).reshape(-1, 2)[:, ::-1].tobytes(), grey, 1, frames=3, save={"little_endian": False}, **one)
d["PixelData"].VR = "OW"; d.add_new(0x7fe10010, "LO", "TEST"); d.add_new(0x7fe11001, "US", 258); d.save_as(OUT / "segmentation-big-endian.dcm", force_encoding=True, implicit_vr=False, little_endian=False); deflates("segmentation-big-endian", "uncompressed", masks)
def deflated(b): c = zlib.compressobj(wbits=-15); return c.compress(b) + c.flush()
file("segmentation-deflated", ".8.1", [deflated(bits(m)) for m in masks], grey, 1, **one); deflates("segmentation-deflated", "deflate", masks)
file("segmentation-rle", ".5", [rle(m.astype(np.uint8)) for m in masks], grey, 1, **one); deflates("segmentation-rle", "rle", masks)
file("segmentation-htj2k", ".4.201", [ht(m.astype(np.uint8), bitspersample=1) for m in masks], grey, 1, **one); deflates("segmentation-htj2k", "htj2k", masks)
file("segmentation-colour", ".5", [rle(colour)], colour, 8, "RGB", PlanarConfiguration=1, **seg); deflates("segmentation-colour", "rle", [colour], PLANAR)
twice = [cr.astype(np.float64) / 7, -cr.astype(np.float64)]; file("float-big-endian", ".2", None, cr, 12, frames=2, save={"little_endian": False}, DoubleFloatPixelData=np.stack(twice).astype(">f8").tobytes(), BitsAllocated=64, **no_bits); deflates("float-big-endian", "uncompressed", twice)
file("deflated-frames", ".8.1", [deflated(cr.tobytes()), deflated(cr[::-1].tobytes())], cr, 12); becomes("deflated-frames", "deflate", ".4.202", [cr, cr[::-1]])
odd = cr.copy(); odd[0, 0] = 0x0aff  # begins like JPEG XL
file("deflated-frames-odd", ".8.1", [deflated(odd.tobytes())], odd, 12); becomes("deflated-frames-odd", "deflate", ".4.202", [odd])
file("deflated-frames-short", ".8.1", [deflated(cr.tobytes()), deflated(cr.tobytes()[:-2])], cr, 12); refused("deflated-frames-short", "damaged")
file("fragments-odd", ".1.98", [odd.tobytes()], odd, 12); becomes("fragments-odd", "uncompressed", ".4.202", [odd])
file("segmentation-padded", ".1", b"".join(bits(m) for m in (masks * 3)[:8]), grey, 1, frames=8, **one); refused("segmentation-padded", "header")
file("segmentation-no-bits", ".5", [rle(m.astype(np.uint8)) for m in masks], grey, 1, **{**one, "BitsAllocated": 0}); refused("segmentation-no-bits", "header")
file("segmentation-deflated-no-bits", ".8.1", [deflated(bits(m)) for m in masks], grey, 1, **{**one, "BitsAllocated": None}); refused("segmentation-deflated-no-bits", "header")
d = file("segmentation-odd", ".1", bits(masks[0]), grey, 1, **one); (OUT / "segmentation-odd.dcm").write_bytes((OUT / "segmentation-odd.dcm").read_bytes() + b"\xe1\x7f\x10\0LO\4\0TEST\xe1\x7f\1\x10UN\0\0\3\0\0\0abc\xe1\x7f\2\x10US\1\0\1"); deflates("segmentation-odd", "uncompressed", masks[:1])
for name, syntax, frame, bits_, reason in (("jpeg", ".4.50", ic.jpeg8_encode(chance, 95), 8, "segmentation"), ("htj2k-lossy", ".4.202", ht(chance, reversible=False), 8, "segmentation"), ("htj2k-as-lossy", ".4.203", ht(chance), 8, "segmentation"),
    ("more-bits", ".4.80", ic.jpegls_encode(chance, 0), 1, "header"), ("larger", ".5", rle(labels), 1, "damaged"), ("short", ".8.1", deflated(bits(masks[0])[:-1]), 1, "damaged"), ("long", ".8.1", deflated(bits(*masks)), 1, "header")):
    file("segmentation-" + name, syntax, [frame], grey, bits_, **{**seg, "BitsAllocated": bits_}); refused("segmentation-" + name, reason)

# ---- HTJ2K and JPEG XL with other settings than ours
other = dict(prog_order="CPRL", tlm=False, tilepart=None, resolutions=3, block_size=(32, 32)); lossy = dict(reversible=False, level=0.01)
file("htj2k-other-settings", ".4.201", [ht(colour, rgb=False, **other)], colour, 8, "RGB"); becomes("htj2k-other-settings", "htj2k", ".4.202", colour, LABEL, "YBR_RCT", sizes=6)
file("htj2k-dose", ".4.202", [ht(dose, bitspersample=22, block_size=(32, 32))], dose, 22); becomes("htj2k-dose", "htj2k", ".4.202", dose)  # only the blocks are not ours
file("htj2k-noise", ".4.201", [ht(noise)], noise, 32); refused("htj2k-noise", "too-many-bits")
def layers(a, **k):
    """With a second quality layer in which every packet is empty: one byte for each size of each colour."""
    j = bytearray(ht(a, **{**k, "prog_order": "LRCP", "tlm": False, "tilepart": None})); cod, sot = j.index(b"\xff\x52"), j.index(b"\xff\x90"); empty = bytes((j[cod + 9] + 1) * (3 if a.ndim > 2 else 1)); j[cod + 7] = 2
    j[sot + 6:sot + 10] = struct.pack(">I", struct.unpack(">I", j[sot + 6:sot + 10])[0] + len(empty)); return bytes(j[:-2]) + empty + b"\xff\xd9"
file("htj2k-layers", ".4.201", [layers(cr, bitspersample=12)], cr, 12); becomes("htj2k-layers", "htj2k", ".4.202", cr)
j = ht(colour, **lossy, **other); seen = ic.htj2k_decode(j)
file("htj2k-lossy", ".4.203", [j], colour, 8, "YBR_ICT"); becomes("htj2k-lossy", "htj2k-lossy", ".4.203", seen, LOSSY, "YBR_ICT", False, sizes=3)
file("htj2k-lossy-layers", ".4.203", [layers(colour, **lossy, **other)], colour, 8, "YBR_ICT"); becomes("htj2k-lossy-layers", "htj2k-lossy", ".4.203", seen, LOSSY, "YBR_ICT", False, sizes=3)
file("htj2k-lossy-tiles", ".4.203", [ht(colour, tile=(32, 32), **lossy)], colour, 8, "YBR_ICT"); refused("htj2k-lossy-tiles", "tiles")
file("htj2k-exact", ".4.203", [ht(colour, **other)], colour, 8, "YBR_RCT"); becomes("htj2k-exact", "htj2k-lossy", ".4.203", colour, "", "YBR_RCT", sizes=3)
file("jpeg-xl-slide", ".4.111", [pack(direct)], colour, 8, "RGB", SOPClassUID=SLIDE); becomes("jpeg-xl-slide", "jpeg-xl", ".4.111", ic.jpeg8_decode(direct, colorspace="RGB", outcolorspace="RGB"), LOSSY, "RGB", False, [direct], False)
# libjxl took this one for brightness and colour differences, so that is what it shows, whatever the file says.
file("jpeg-xl-unmarked", ".4.111", [pack(bare)], colour, 8, "RGB"); becomes("jpeg-xl-unmarked", "jpeg-xl", ".4.111", ic.jpegxl_decode(pack(bare)), f"{LABEL} {LOSSY}", "YBR_FULL_422", False, [bare])
j = pack(photo[0]); at = j.index(b"jbrd") - 4; file("jpeg-xl-no-jpeg", ".4.111", [j[:at] + j[at + struct.unpack(">I", j[at:at + 4])[0]:]], colour, 8, "YBR_FULL_422"); refused("jpeg-xl-no-jpeg", "jxl-not-jpeg")
file("jpeg-xl-damaged", ".4.111", [j[:-len(j) // 3]], colour, 8, "YBR_FULL_422"); refused("jpeg-xl-damaged", "damaged")
high = dose.copy(); high[1, 24] = 2**32 - 9; file("dose-high", ".1", high.tobytes(), high, 32); becomes("dose-high", "uncompressed", ".4.202", high)  # beyond what OpenJPEG reads

# ---- JPEG XL without loss, which only the transfer syntax tells
xl = lambda a, **k: ic.jpegxl_encode(a, lossless=True, **k); ten = (cr >> 2).astype(np.uint16); j = xl(ct.astype(np.uint16) & 4095, bitspersample=12)
file("jpeg-xl-lossless-signed", ".4.110", [j, xl(ct[::-1].astype(np.uint16) & 4095, bitspersample=12)], ct, 12); becomes("jpeg-xl-lossless-signed", "jpeg-xl-lossless", ".4.202", [ct, ct[::-1]])
file("jpeg-xl-lossless-10-bit", ".4.110", [xl(ten, bitspersample=10, usecontainer=True)], ten, 10); becomes("jpeg-xl-lossless-10-bit", "jpeg-xl-lossless", ".4.202", ten)
file("segmentation-jpeg-xl", ".4.110", [xl(chance)], chance, 8, **seg); deflates("segmentation-jpeg-xl", "jpeg-xl-lossless", [chance])
file("jpeg-xl-lossless-cut", ".4.110", [j[:-len(j) // 3]], ct, 12); refused("jpeg-xl-lossless-cut", "damaged")
file("jpeg-xl-lossless-kinds", ".4.110", [xl(cr, bitspersample=12), xl(ten, bitspersample=10)], cr, 12); refused("jpeg-xl-lossless-kinds", "header")
file("jpeg-xl-lossless-other-size", ".4.110", [xl(cr[:40], bitspersample=12)], cr, 12); refused("jpeg-xl-lossless-other-size", "header")
file("jpeg-xl-wrong-syntax", ".4.110", [ic.jpegxl_encode(colour, distance=1.0)], colour, 8, "RGB"); refused("jpeg-xl-wrong-syntax", "jxl-not-jpeg")
file("jpeg-xl-from-pixels", ".4.112", [xl(colour)], colour, 8, "RGB"); refused("jpeg-xl-from-pixels", "jxl-not-jpeg")

(OUT / "expected.json").write_text(json.dumps(expected, indent=0, ensure_ascii=False) + "\n")
print(len(expected), "files,", sum(f.stat().st_size for f in OUT.iterdir()) // 1000, "KB")
