"""Tile sizes and zoom levels, on tissue that was never compressed, at the quality of quality.py."""
from common import *

CODERS = {"HTJ2K": lambda a, levels: htj2k(a, 90, levels), "JPEG XL": lambda a, levels: jxl(a, 1.25)}
LEVELS = {256: 3, 512: 4, 1024: 5}


def halve(a): a = a.astype(np.uint16); return ((a[::2, ::2] + a[1::2, ::2] + a[::2, 1::2] + a[1::2, 1::2] + 2) // 4).astype(np.uint8)


def within(b):
    """Bytes of an HTJ2K tile up to the end of each smaller size, from the lengths of its tile-parts: half, quarter, …"""
    ends, p = [], b.index(b"\xff\x90")
    while b[p:p + 2] == b"\xff\x90": p += struct.unpack(">I", b[p + 6:p + 10])[0]; ends.append(p)
    return np.array(ends[-2:-4:-1])


def work(job):
    name, coder, size, shrink = job; a = np.array(area(name)); inside = np.zeros(2)
    for _ in range(shrink): a = halve(a)
    tiles = [CODERS[coder](a[y:y + size, x:x + size], LEVELS[size]) for y in range(0, len(a), size) for x in range(0, len(a), size)]
    return coder, size, shrink, sum(map(len, tiles)), sum(map(within, tiles)) if coder == "HTJ2K" else inside


if __name__ == "__main__":
    for name in AREAS: area(name)
    results = spread(work, [(n, c, s, k) for c in reversed(CODERS) for s, k in ((1024, 0), (512, 0), (256, 0), (512, 1), (512, 2)) for n in AREAS]); W, H = 1920, 1080
    total = lambda coder, size, shrink, i=3: sum(r[i] for r in results if r[:3] == (coder, size, shrink))
    for coder in CODERS:
        print(coder)
        for size in LEVELS: b = total(coder, size, 0); tiles = (W / size + 1) * (H / size + 1); print(f"  tiles of {size:4}: {8 * b / 4096 ** 2 / len(AREAS):.2f} bits per pixel; a view of {W}x{H} touches {tiles:.0f} tiles with {tiles * size ** 2 * b / 4096 ** 2 / len(AREAS) / 1000:.0f} KB")
        full, half, quarter = (total(coder, 512, k) for k in (0, 1, 2)); print(f"  a level at half size takes {half / full:.2f} of the full one, at quarter size {quarter / full:.2f}; all levels together {1 + half / full + quarter / full * 4 / 3:.2f}, every second one {1 + quarter / full * 16 / 15:.2f}")
    print("bytes up to half and quarter size inside the full HTJ2K tiles of 512:", ", ".join(f"{v:.2f}" for v in total("HTJ2K", 512, 0, 4) / total("HTJ2K", 512, 0)))
