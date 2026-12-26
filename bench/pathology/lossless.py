"""Radiology frames of the main benchmark, and fluorescence tiles that fluorescence.py has saved: size without loss. Also saves them for decode.mjs."""
from common import *

FRAMES = {"CT": "CT1.pgm", "MR": "MR1.pgm", "angiography": "XA1.pgm", "X-ray": "RG3.pgm", "mammogram": "MG1.pgm", "ultrasound": "US1.ppm"}


def read(name):
    """Not with Pillow, which stretches samples of 9 to 15 bits to 16."""
    with open(f"{ROOT}/corpus/images/{name}", "rb") as f: b = f.read()
    kind, w, h, most = b.split(maxsplit=4)[:4]; shape = (int(h), int(w)) + (3,) * (kind == b"P6"); sample = np.dtype(">u2" if int(most) > 255 else np.uint8)
    return np.frombuffer(b[-int(np.prod(shape)) * sample.itemsize:], sample).reshape(shape).astype(sample.newbyteorder("="))


def work(job):
    name, a = job; sizes = []
    for end, effort in (("j2c", None), ("usual.jxl", 7), ("fastest.jxl", 1)):
        b = htj2k(a) if effort is None else imagecodecs.jpegxl_encode(a, lossless=True, effort=effort, numthreads=1)
        assert effort is None or np.array_equal(from_jxl(b), a); save("lossless", f"{name}.{end}", b); sizes.append(len(b) / a.nbytes)
    return name, a.shape, sizes


def fluorescence(number):
    with open(f"{WORK}/fluorescence/{number:02}.jxl", "rb") as f: return f"fluorescence-{number:02}", from_jxl(f.read())


if __name__ == "__main__":
    save("lossless", "ramp.jxl", imagecodecs.jpegxl_encode(np.arange(65536, dtype=np.uint16).reshape(256, 256), lossless=True))
    results = spread(work, [(name, read(file)) for name, file in FRAMES.items()] + [fluorescence(i) for i in range(0, 24, 2)]); tiles = [r for r in results if "-" in r[0] and r[0] not in FRAMES]
    print("size without loss, of the raw size:    HTJ2K   JPEG XL, usual setting   fastest setting")
    for name, shape, sizes in results[:len(FRAMES)] + [(f"fluorescence, {len(tiles)} tiles", tiles[0][1], np.mean([r[2] for r in tiles], 0))]: print(f"  {name:24} {shape[1]:4} x {shape[0]:4}   {sizes[0]:.3f}   {sizes[1]:.3f}   {sizes[2]:.3f}")
