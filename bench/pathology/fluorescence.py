"""Fluorescence slides of 16 bits, one channel: size without loss. Also saves tiles for decode.mjs."""
from common import *


def tiles_of(slide):
    """The four tiles with the most signal, of 14 spread over the slide."""
    maker, url, size = slide; f = io.BytesIO(get(url, 0, 1 << 20)); header = pydicom.dcmread(f, stop_before_pixels=True, force=True); start = f.tell() + 12
    if header.BitsAllocated != 16: return None
    n = header.Rows * header.Columns * 2; tiles = [np.frombuffer(get(url, start + int(k) * n, n), "<u2") for k in np.linspace(header.NumberOfFrames * .15, header.NumberOfFrames * .85, 14)]
    return maker, [t.reshape(header.Rows, header.Columns) for t in sorted((t for t in tiles if t.size * 2 == n), key=np.std)[-4:]]


def work(job):
    number, maker, a = job; ours, other = htj2k(a), jxl(a); assert np.array_equal(from_jxl(other), a)
    save("fluorescence", f"{number:02}.j2c", ours); save("fluorescence", f"{number:02}.jxl", other); return maker, len(ours) / a.nbytes, len(other) / a.nbytes


if __name__ == "__main__":
    slides = index().sql("select maker, url, size from files where colour = 'MONOCHROME2' and syntax = '1.2.840.10008.1.2.1' and size > 2e8 qualify row_number() over (partition by maker, model order by hash(url)) <= 3").fetchall()
    got = [g for g in fetch(slides, tiles_of, 4) if g]; results = spread(work, [(i, m, t) for i, (m, t) in enumerate((m, t) for m, l in got for t in l)])
    for maker in sorted({r[0] for r in results}): l = [r for r in results if r[0] == maker]; print(f"{maker}: {len(l)} tiles, without loss {np.mean([r[1] for r in l]):.2f} of the raw size as HTJ2K, {np.mean([r[2] for r in l]):.2f} as JPEG XL")
    print(f"all: {np.mean([r[1] for r in results]):.3f} as HTJ2K, {np.mean([r[2] for r in results]):.3f} as JPEG XL")
