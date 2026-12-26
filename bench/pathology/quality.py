"""Lossy formats on tissue that was never compressed: size at the same visible quality. Also saves tiles of 512 for decode.mjs."""
from common import *
from survey import darker

SPOTS = [(name, y, x) for name in AREAS for y, x in ((600, 700), (2600, 2500))]
DISTANCES = (.5, .7, 1, 1.5, 2)
# Settings near a score of 86.5, where the browser test compares the formats.
EQUAL = {"htj2k": 90, "jpeg": 78, "jpegli": 1.45, "jxl": 1.25, "avif": 79}


def avif(a, quality): return imagecodecs.avif_encode(a, quality, speed=6, pixelformat="yuv444", bitspersample=8, numthreads=1)
def from_avif(b): return imagecodecs.avif_decode(b, numthreads=1)


def ways(a):
    for q in (80, 90, 95): b = htj2k(a, q); yield "HTJ2K", b, from_htj2k(b)
    for q in (70, 80, 90): b = jpeg(a, q); yield "JPEG, libjpeg-turbo", b, from_jpeg(b)
    for d in DISTANCES: b = jpegli(a, d); yield "JPEG, jpegli", b, from_jpeg(b); b = pack(b)[0]; yield "JPEG, jpegli, packed as JPEG XL", b, from_jxl(b)
    for speed in (0, 4):
        for d in (.7, 1, 1.5): b = jxl(a, d, speed); yield f"JPEG XL{', fastest decoding' if speed else ''}", b, from_jxl(b)
    for q in (70, 80, 90): b = avif(a, q); yield "AVIF 4:4:4", b, from_avif(b)
    for q in (80, 90, 97): b = imagecodecs.webp_encode(a, level=q, lossless=False, method=4); yield "WebP (colour at half width)", b, imagecodecs.webp_decode(b)[..., :3]


def as_scanned(a, quality):
    """JPEG like that of the older Aperio scanners. How far from the scan is what a JPEG decoder shows, and what libjxl shows of the packed file?"""
    b = imagecodecs.jpeg8_encode(a, level=quality, colorspace="RGB", outcolorspace="RGB", subsampling="444"); p, _ = pack(b); packed = from_jxl(p); assert darker(b)
    return [8 * len(x) / a[..., 0].size for x in (b, p)] + [v for shown in (from_jpeg(b), packed, np.clip(np.round(packed + darker(b)), 0, 255).astype(np.uint8)) for v in (np.sqrt(((shown.astype(float) - a) ** 2).mean()), score(a, shown))]


def work(spot):
    name, y, x = spot; a = np.array(area(name)[y:y + 768, x:x + 768]); bits = lambda b: 8 * len(b) / (a.size / 3); out = {}
    for way, b, shown in ways(a): out.setdefault(way, []).append((score(a, shown), bits(b)))
    whole = htj2k(a); assert np.array_equal(from_htj2k(whole), a); whole_jxl = jxl(a); assert np.array_equal(from_jxl(whole_jxl), a)
    for row in range(2):
        for column in range(2):
            t = np.array(area(name)[y + 512 * row:y + 512 * row + 512, x + 512 * column:x + 512 * column + 512]); l = jpegli(t, EQUAL["jpegli"]); tag = f"{name}{y}-{row}{column}"
            for kind, b in (("htj2k.j2c", htj2k(t, EQUAL["htj2k"], 4)), ("jpeg.jpg", jpeg(t, EQUAL["jpeg"])), ("jpegli.jpg", l), ("packed.jxl", pack(l)[0]), ("jxl.jxl", jxl(t, EQUAL["jxl"])), ("avif.avif", avif(t, EQUAL["avif"]))): save("tiles", f"{tag}-{kind}", b)
    return out, bits(whole), bits(whole_jxl), {q: as_scanned(a, q) for q in (30, 70)}


if __name__ == "__main__":
    for name in AREAS: area(name)
    results = spread(work, SPOTS); targets = (85, 86.5, 88)
    print(f"bits per pixel at a score of {', '.join(map(str, targets))}; mean of {len(SPOTS)} areas of 768x768 from {len(AREAS)} slides")
    for way in results[0][0]:
        at = [[at_score(r[0][way], t) for r in results] for t in targets]
        print(f"{way:32}", "  ".join("   - " if None in v else f"{np.mean(v):5.2f}" for v in at))
    print(f"without loss: HTJ2K {np.mean([r[1] for r in results]):.2f}, JPEG XL {np.mean([r[2] for r in results]):.2f}, of 24")
    print("jpegli's setting -d, packed: " + ", ".join("%s gives a score of %.1f with %.2f bits" % (d, *np.mean([r[0]["JPEG, jpegli, packed as JPEG XL"][i] for r in results], 0)) for i, d in enumerate(DISTANCES)))
    for q in (30, 70): v = np.mean([r[3][q] for r in results], 0); print(f"RGB JPEG of quality {q}: {v[0]:.2f} bits per pixel, packed {v[1]:.2f}. rms from the scan and score: JPEG decoder {v[2]:.2f}, {v[3]:.1f}; packed as JPEG XL {v[4]:.2f}, {v[5]:.1f}; with the shift added {v[6]:.2f}, {v[7]:.1f}")
