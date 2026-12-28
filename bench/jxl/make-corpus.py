"""Makes the JPEG files and their JPEG XL transcodes that the tests of jxl/ read, in build/jxl/corpus, from images that earlier work left in
build/ and corpus/. Every transcode must give back its JPEG byte for byte. Those called fix-* are drawn here, so that a few of them can go into jxl/testdata, see
scripts/make-jxl-fixtures.mjs. Run with build/pathology/py/bin/python -I.
  make-corpus.py [BEGINNING OF NAMES]
  make-corpus.py random SEED COUNT DIR    random pictures and settings instead, for scripts/test.sh"""
import glob, os, subprocess, sys
from concurrent.futures import ThreadPoolExecutor
import numpy as np
import pydicom, pydicom.data
from PIL import Image, ImageCms
from pydicom.encaps import generate_frames

T = "build/jxl/libjxl/tools"
OUT = "build/jxl/corpus"
FORMS = {
    "plain": [], "prog": ["--progressive_ac"], "fd1": ["--progressive_ac", "--faster_decoding=1"],
    "e1": ["-e", "1"], "e3": ["-e", "3", "--progressive_ac"], "e8": ["-e", "8"], "e9": ["-e", "9", "--progressive_ac"], "e10": ["-e", "10"], "fd4": ["--faster_decoding=4"],
    "q": ["--qprogressive_ac"], "nocfl": ["--jpeg_reconstruction_cfl=0"], "centre": ["--progressive_ac", "--group_order=1"],
    "bare": ["--container=0", "--allow_jpeg_reconstruction=0"],
}
BASIC, ALL = ["plain", "prog", "fd1"], list(FORMS)


def cjpeg(a, *options):
    head = b"P%d\n%d %d\n255\n" % (5 if a.ndim == 2 else 6, a.shape[1], a.shape[0])
    return subprocess.run(["/opt/homebrew/bin/cjpeg", *options], input=head + a.tobytes(), capture_output=True, check=True).stdout


def grey(path):
    a = np.array(Image.open(path)).astype(np.float64)
    return np.clip(np.rint((a - a.min()) * 255 / max(1, np.ptp(a))), 0, 255).astype(np.uint8)


def drawn(w, h, noise=6):
    """Shades, waves, a disc and stripes, in colours that change."""
    y, x = np.mgrid[0:h, 0:w].astype(np.float64)
    r = np.random.default_rng(w * 1000 + h)
    a = np.stack([90 + x * 130 / w, 110 + 60 * np.sin(x / 7.0 + y / 11.0), 200 - y * 120 / h], -1)
    disc = (x - w * 0.6) ** 2 + (y - h * 0.4) ** 2 < (min(w, h) * 0.3) ** 2
    a[disc] = (150, 40, 90)
    a[(x + 2 * y) % 23 < 3] += 50
    return np.clip(np.rint(a + r.normal(0, noise, a.shape)), 0, 255).astype(np.uint8)


def shades(w, h):
    """Blocks of one colour each, alike at the edges and ever wilder towards the middle: next to nothing but means, and those of all kinds."""
    r = np.random.default_rng(w * 1000 + h)
    y, x = np.mgrid[0:h // 8, 0:w // 8].astype(np.float64)
    wild = 160 * np.exp(-((x * 16 / w - 1) ** 2 + (y * 16 / h - 1) ** 2) * 5)
    a = np.stack([90 + 2 * x, 110 + x - y, 150 - y], -1) + r.normal(0, 1, (h // 8, w // 8, 3)) * wild[..., None]
    return np.clip(np.rint(a), 0, 255).astype(np.uint8).repeat(8, 0).repeat(8, 1)


def turned(jpeg, orientation):
    """The JPEG with an EXIF segment that says how to turn it."""
    exif = b"Exif\0\0MM\0*\0\0\0\x08\0\x01\x01\x12\0\x03\0\0\0\x01\0" + bytes([orientation]) + b"\0\0\0\0\0\0"
    return jpeg[:2] + b"\xff\xe1" + (len(exif) + 2).to_bytes(2, "big") + exif + jpeg[2:]


def fixtures():
    os.makedirs(OUT, exist_ok=True)
    open(OUT + "/drawn.icc", "wb").write(ImageCms.ImageCmsProfile(ImageCms.createProfile("sRGB")).tobytes())
    yield "fix-444", cjpeg(drawn(40, 33), "-quality", "85", "-sample", "1x1"), ALL
    yield "fix-420", cjpeg(drawn(50, 47), "-quality", "80", "-sample", "2x2"), ALL
    yield "fix-422", cjpeg(drawn(47, 30), "-quality", "80", "-sample", "2x1"), BASIC
    yield "fix-440", cjpeg(drawn(30, 47), "-quality", "80", "-sample", "1x2"), BASIC
    yield "fix-grey", cjpeg(drawn(61, 45)[..., 1], "-quality", "80", "-grayscale"), ALL
    yield "fix-rgb", cjpeg(drawn(33, 40), "-quality", "80", "-rgb"), ALL
    yield "fix-wide", cjpeg(drawn(560, 16), "-quality", "70", "-sample", "1x1"), ALL
    yield "fix-tall", cjpeg(drawn(20, 300), "-quality", "70", "-sample", "2x2"), ALL
    yield "fix-dot", cjpeg(drawn(1, 1), "-quality", "80", "-sample", "1x1"), BASIC
    yield "fix-small", cjpeg(drawn(7, 9), "-quality", "80", "-sample", "2x2"), BASIC
    yield "fix-noise", cjpeg(drawn(40, 40, 90), "-quality", "97", "-sample", "1x1"), ALL
    yield "fix-shades", cjpeg(shades(320, 288), "-quality", "40", "-sample", "1x1"), ALL
    # Two groups, one below the other.
    yield "fix-high", cjpeg(drawn(24, 290), "-quality", "70", "-sample", "1x1"), ALL
    yield "fix-high-grey", cjpeg(drawn(30, 280)[..., 1], "-quality", "80", "-grayscale"), BASIC
    # The largest coefficients: while streams take turns, in either group, and when one is left.
    fine = drawn(272, 8)
    for x in (0, 240, 256): fine[:, x:x + 16] = (np.add.outer(np.arange(8), np.arange(16)) % 2 * 255)[..., None]
    yield "fix-fine", cjpeg(fine, "-quality", "100", "-sample", "1x1"), ALL
    # One coefficient, the same in every block. With steps, the last pass has them in no bytes at all.
    wave = 128 + 80 * np.cos((2 * (np.arange(16) % 8) + 1) * 3 * np.pi / 16)
    yield "fix-same", cjpeg(np.repeat(wave[:, None], 160, 1).round().astype(np.uint8), "-quality", "10", "-grayscale"), BASIC
    # Each colour with a size of its own, which the decoder refuses.
    yield "fix-odd", cjpeg(drawn(20, 20), "-quality", "80", "-sample", "2x2,2x1,1x1"), ["plain"]
    yield "fix-icc", cjpeg(drawn(24, 24), "-quality", "80", "-icc", OUT + "/drawn.icc"), BASIC
    yield "fix-turned", turned(cjpeg(drawn(25, 17), "-quality", "80"), 6), BASIC


def random_jobs(seed, count):
    r = np.random.default_rng(seed)
    side = lambda: int(r.integers(1, [20, 70, 300, 700][r.integers(4)]))
    for i in range(count):
        w, h = side(), side()
        a = drawn(w, h, [0, 3, 20, 120][r.integers(4)])
        kind = r.integers(6)
        if kind == 0: a[:] = r.integers(0, 256, 3)
        if kind == 1: a = np.where(r.random((h, w, 1)) < 0.03, 255 - a, a // 8)
        if kind == 2: a[:, w // 2:] = np.where(np.add.outer(np.arange(h), np.arange(w - w // 2))[..., None] // r.integers(1, 9) % 2, 255, 0)
        best, colour = r.integers(1, 101), r.integers(1, 101)
        options = ["-quality", "%d,%d" % (best, colour) if r.random() < 0.4 else str(best)]
        if r.random() < 0.2: options.append("-progressive")
        if r.random() < 0.1: options += ["-restart", "1"]
        grey, rgb = r.random() < 0.15, r.random() < 0.15
        if grey: a, options = a[..., 1], options + ["-grayscale"]
        else: options += ["-rgb"] if rgb else ["-sample", ["1x1", "2x1", "2x2", "1x2"][r.integers(4)]]
        yield "random-%d-%d" % (seed, i), cjpeg(a, *options), list(r.choice([f for f in ALL if f != "q"], 3, replace=False))


def jobs():
    yield from fixtures()
    tiles = sorted(glob.glob("build/pathology/jpeg/*.jpg"))
    for i, p in enumerate(tiles):
        name = os.path.basename(p)[:-4]
        # One in nine, and more from the slide with subsampled colour.
        if i % 9 == 4 or name in ("168-15", "168-00"):
            yield "scan-" + name, open(p, "rb").read(), ALL if i % 90 == 4 or name == "168-15" else BASIC
    for p in sorted(glob.glob("build/pathology/tiles/*-jpeg.jpg")): yield "tile-" + os.path.basename(p)[:-9], open(p, "rb").read(), ALL if "A2600-00" in p else BASIC
    # Ultrasound as a device has compressed it, 4:2:0.
    d = pydicom.dcmread(pydicom.data.get_testdata_file("examples_ybr_color.dcm", download=False))
    for i, frame in enumerate(generate_frames(d.PixelData, number_of_frames=int(d.NumberOfFrames))): yield "cine-%02d" % i, frame[:frame.rindex(b"\xff\xd9") + 2], BASIC
    us, vl = np.array(Image.open("corpus/images/US1.ppm")), np.array(Image.open("corpus/images/VL1.ppm"))
    for s in ("1x1", "2x1", "1x2", "2x2"):
        yield "us-" + s, cjpeg(us, "-quality", "85", "-sample", s), ALL
        yield "vl-" + s, cjpeg(vl, "-quality", "92", "-sample", s), BASIC
    yield "vl-rgb", cjpeg(vl, "-quality", "90", "-rgb"), BASIC
    yield "vl-progressive", cjpeg(vl, "-quality", "80", "-progressive"), BASIC
    yield "vl-restart", cjpeg(vl, "-quality", "60", "-restart", "2"), ["plain"]
    yield "vl-coarse", cjpeg(vl, "-quality", "5", "-sample", "2x2"), BASIC
    yield "vl-fine", cjpeg(vl, "-quality", "100", "-sample", "1x1"), BASIC
    for n in ("CT1", "MR1", "MG1", "RG3", "XA1"):
        p = glob.glob("corpus/images/%s.p?m" % n)
        if p: yield "grey-" + n, cjpeg(grey(p[0]), "-quality", "85", "-grayscale"), ALL if n == "CT1" else BASIC
    r = np.random.default_rng(1)
    noise = r.integers(0, 256, (600, 700, 3), np.uint8)
    yield "noise", cjpeg(noise, "-quality", "95", "-sample", "1x1"), BASIC
    yield "noise-420", cjpeg(noise, "-quality", "30", "-sample", "2x2"), BASIC
    flat = np.full((520, 260, 3), (200, 30, 90), np.uint8)
    yield "flat", cjpeg(flat, "-quality", "80", "-sample", "2x1"), BASIC
    edges = np.where((np.add.outer(np.arange(300), np.arange(530)) // 11 % 2)[..., None], (255, 255, 0), (0, 0, 255)).astype(np.uint8)
    yield "edges", cjpeg(edges, "-quality", "75", "-sample", "1x1"), BASIC
    yield "edges-420", cjpeg(edges, "-quality", "50", "-sample", "2x2"), BASIC
    for w, h in ((1, 1), (2, 3), (7, 9), (8, 8), (9, 8), (15, 17), (16, 16), (17, 16), (24, 40), (33, 65), (255, 257), (257, 255), (256, 256), (264, 8), (300, 20), (20, 300), (513, 31), (760, 1), (1, 480)):
        for s in ("1x1", "2x1", "1x2", "2x2"): yield "size-%dx%d-%s" % (w, h, s), cjpeg(vl[-h:, -w:] if w <= 756 else np.concatenate([vl, vl], 1)[:h, :w], "-quality", "75", "-sample", s), BASIC
        yield "size-%dx%d-grey" % (w, h), cjpeg((vl if w <= 756 else np.concatenate([vl, vl], 1))[:h, :w, 1], "-quality", "75", "-grayscale"), ["plain", "prog"]
    raw = np.fromfile("build/pathology/raw/A.rgb", np.uint8).reshape(4096, 4096, 3)
    yield "area-444", cjpeg(raw[100:1612, 700:2968], "-quality", "80", "-sample", "1x1"), ["plain", "prog", "fd1", "centre"]
    yield "area-420", cjpeg(raw[100:1612, 700:2968], "-quality", "80", "-sample", "2x2"), BASIC
    # More than one group of 1:8 values each way.
    yield "large", cjpeg(raw[:2100, :2600], "-quality", "70", "-sample", "2x1"), ["prog", "fd1"]
    icc = [p for p in glob.glob("/System/Library/ColorSync/Profiles/*.icc") if os.path.getsize(p) < 60000]
    for p in sorted(icc)[:3]:
        name = "".join(c for c in os.path.basename(p)[:-4].lower() if c.isalnum())
        open(OUT + "/profile.icc", "wb").write(open(p, "rb").read())
        yield "icc-" + name, cjpeg(us, "-quality", "85", "-icc", OUT + "/profile.icc"), BASIC


def without_unused_tables(b):
    """libjxl refuses a JPEG with a quantisation table that no colour uses, as one slide in eight has."""
    tables, used, i = [], set(), 2
    while b[i + 1] != 0xda:
        n = int.from_bytes(b[i + 2:i + 4], "big")
        if b[i + 1] == 0xdb: tables.append((i, n))
        if b[i + 1] in (0xc0, 0xc1, 0xc2): used = {b[i + 12 + 3 * k] for k in range(b[i + 9])}
        i += 2 + n
    for i, n in reversed(tables):
        part, at = b"", i + 4
        while at < i + 2 + n:
            size = 1 + (128 if b[at] >> 4 else 64)
            if b[at] & 15 in used: part += b[at:at + size]
            at += size
        b = b[:i] + (b"\xff\xdb" + (len(part) + 2).to_bytes(2, "big") + part if part else b"") + b[i + 2 + n:]
    return b


def make(name, jpeg, forms):
    jpeg = without_unused_tables(jpeg)
    j = "%s/%s.jpg" % (OUT, name)
    open(j, "wb").write(jpeg)
    bad = []
    for f in forms:
        x, back = "%s/%s-%s.jxl" % (OUT, name, f), "%s/%s-%s-back.jpg" % (OUT, name, f)
        r = subprocess.run([T + "/cjxl", j, x, "--lossless_jpeg=1", "--num_threads=0", "--quiet", *FORMS[f]], capture_output=True, text=True)
        if r.returncode:
            bad.append("%s-%s: %s" % (name, f, (r.stderr.strip().splitlines() or ["cjxl failed"])[-1]))
        elif f != "bare":
            subprocess.run([T + "/djxl", x, back, "--quiet"], capture_output=True)
            same = os.path.exists(back) and open(back, "rb").read() == jpeg
            if os.path.exists(back): os.remove(back)
            if not same:
                bad.append("%s-%s: the JPEG does not come back" % (name, f))
                os.remove(x)
    return bad


if sys.argv[1:2] == ["random"]: OUT = sys.argv[4]
os.makedirs(OUT, exist_ok=True)
with ThreadPoolExecutor(6) as pool:
    all_jobs = list(random_jobs(int(sys.argv[2]), int(sys.argv[3]))) if sys.argv[1:2] == ["random"] else [j for j in jobs() if j[0].startswith(sys.argv[1] if len(sys.argv) > 1 else "")]
    bad = [b for r in pool.map(lambda a: make(*a), all_jobs) for b in r]
print("\n".join(bad))
print(len(all_jobs), "JPEG files,", len(glob.glob(OUT + "/*.jxl")), "JPEG XL files,", len(bad), "failed")
