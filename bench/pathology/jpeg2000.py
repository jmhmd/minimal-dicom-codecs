"""Slides in lossy JPEG 2000: what a second encoding costs in size and quality. Also saves tiles for decode.mjs."""
from common import *


def tiles_of(slide): _, _, url, size, *_ = slide; return sorted(frames(get(url, int(size * .5), 400000)), key=len)[-3:]


def work(job):
    number, tile = job; a = np.array(Image.open(io.BytesIO(tile)).convert("RGB")); half = tile[46] == 2; out = {}
    def add(way, b, shown): out.setdefault(way, []).append((score(a, shown), len(b) / len(tile)))
    for q in (80, 85, 90, 95): b = htj2k(a, q, 3); add("HTJ2K", b, from_htj2k(b))
    for d in (.5, 1, 1.5): b = jxl(a, d); add("JPEG XL", b, from_jxl(b)); b = pack(jpegli(a, d))[0]; add("JPEG, jpegli, packed as JPEG XL", b, from_jxl(b))
    if number % 2 == 0 and not half:
        for kind, b in (("j2k", tile), ("j2c", htj2k(a, 85, 3)), ("jxl", jxl(a, 1))): save("jpeg2000", f"{number:03}.{kind}", b)
    return half, 8 * len(tile) / a[..., 0].size, out


if __name__ == "__main__":
    results = spread(work, list(enumerate(t for l in fetch(sample(f"syntax = '{JPEG2000}' and size > 5e6", 26, "jpeg2000"), tiles_of) for t in l)), 2)
    for name, l in (("full colour", [r for r in results if not r[0]]), ("colour at half width", [r for r in results if r[0]])):
        print(f"{name}: {len(l)} tiles, {np.mean([r[1] for r in l]):.2f} bits per pixel. Size of a copy at a score of 90 against the original:")
        for way in l[0][2]: v = [x for r in l if (x := at_score(r[2][way], 90))]; print(f"  {way:32} {np.mean(v):.2f} ({len(v)} tiles)")
