"""Regions of 16x8 neighbouring JPEG tiles from four slides, in every format and tile size that view.mjs compares. Also shows that joined tiles still
give the scanner's own files back, and what the zoom levels cost that scanners leave out."""
import json

from common import *
from pyramid import halve

ACROSS, DOWN = 16, 8
# File, its size, and the first tile (row, column) of a region that is full of tissue and of medium detail for its slide. All are CC BY 4.0.
_BASE = "https://idc-open-data.s3.amazonaws.com/"
SLIDES = [
    (_BASE + "8754a8bf-da9e-4a66-a716-214976512017/ea98f99c-3834-4086-8e98-451c0b3da021.dcm", 769257440, 150, 169),  # GTEx, older Aperio
    (_BASE + "292a5320-a2f7-4217-987e-dc316a627c24/d9c367b1-fe52-4444-ab15-1a3296688a21.dcm", 717230224, 59, 43),  # GTEx, older Aperio
    (_BASE + "7546ce8f-4e7e-4062-9e94-d3a6540f372b/a9ae7ffa-a07f-4456-9e7c-9198eaecddf7.dcm", 1645923768, 258, 261),  # CCG CUPP, GT450
    (_BASE + "7da6c35c-8a12-408c-9c55-206819f291fa/31b74eaa-6058-4a75-be86-f550a36df1d4.dcm", 1873617830, 221, 621),  # CCDI MCI, GT450
]


def cut(b, size, x, y):
    source, target = f"{TMP}/{os.getpid()}-joined.jpg", f"{TMP}/{os.getpid()}-cut.jpg"
    with open(source, "wb") as f: f.write(b)
    subprocess.run(["jpegtran", "-copy", "none", "-crop", f"{size}x{size}+{x}+{y}", "-outfile", target, source], check=True)
    with open(target, "rb") as f: return f.read()


def region(slide):
    url, size, row, column = slide; header, starts, lengths = slide_file(url, size); across = -(-header.TotalPixelMatrixColumns // header.Columns); tiles = []
    for r in range(row, row + DOWN):
        a = r * across + column; b = get(url, int(starts[a]), int(starts[a + ACROSS - 1] + lengths[a + ACROSS - 1] - starts[a])); at = starts[a:a + ACROSS] - starts[a]
        tiles += [b[s:s + n] for s, n in zip(at, lengths[a:a + ACROSS])]
    return header.Rows, [t[:-1] if t[-1] == 0 else t for t in tiles]


def group(tiles, side, x, y): return [tiles[(y * side + b) * ACROSS + x * side + a] for b in range(side) for a in range(side)]


def work(job):
    slide, size, side, number, tiles, quality = job; b = tiles[0] if side == 1 else join(tiles, side, size); a = from_jpeg(b); out = {"jpg": b, "jxl": pack(b)[0]}; again = 0
    if side < 4: out["j2c"] = htj2k(a, quality, 2 + side)
    if side == 2: again = sum(split(cut(b, size, i % 2 * size, i // 2 * size))[1] == split(t)[1] for i, t in enumerate(tiles))
    for kind, data in out.items(): save("views", f"{slide}-{kind}-{side * size}-{number:03}.{kind}", data)
    half = len(pack(jpegli(halve(a), 1.45))[0]) if side == 2 else 0
    return slide, side, {k: len(v) for k, v in out.items()}, again, half, score(a, from_htj2k(out["j2c"])) if side < 4 and number % 4 == 0 else None


if __name__ == "__main__":
    got, jobs, meta = fetch(SLIDES, region, 4), [], []
    for i, (size, tiles) in enumerate(got):
        probes = [from_jpeg(join(group(tiles, 2, x, y), 2, size)) for x, y in ((1, 1), (4, 0), (6, 3))]
        quality = next((q for q in range(85, 99) if np.mean([score(a, from_htj2k(htj2k(a, q, 4))) for a in probes]) >= 90), 98); meta.append({"n": size, "quality": quality})
        jobs += [(i, size, side, n, group(tiles, side, n % (ACROSS // side), n // (ACROSS // side)), quality) for side in (1, 2, 4) for n in range(ACROSS * DOWN // side ** 2)]
    results = spread(work, jobs, 4); save("views", "meta.json", json.dumps(meta).encode())
    for i, (size, tiles) in enumerate(got):
        jpeg = sum(map(len, tiles)); mine = [r for r in results if r[0] == i]; total = lambda side, kind: sum(r[2][kind] for r in mine if r[1] == side) / jpeg
        print(f"slide {i}: tiles of {size}, {8 * jpeg / (ACROSS * DOWN * size ** 2):.2f} bits per pixel. Size against the scanner's files:")
        for side in (1, 2, 4): print(f"  {f'joined {side}x{side}' if side > 1 else 'tiles as they are':18} JPEG {total(side, 'jpg'):.3f}, packed as JPEG XL {total(side, 'jxl'):.3f}" + (f", HTJ2K copy {total(side, 'j2c'):.3f} (score {np.mean([r[5] for r in mine if r[1] == side and r[5]]):.1f})" if side < 4 else ""))
        print(f"  cut out of the 2x2 joined ones again: {sum(r[3] for r in mine)} of {len(tiles)} tiles with exactly the scanner's data, behind {len({split(t)[0] for t in tiles})} header that all share; a level at half size, coded by jpegli and packed, would add {sum(r[4] for r in mine) / jpeg:.2f}")
