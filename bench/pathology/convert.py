"""Slides in lossy JPEG 2000 turned into HTJ2K by OpenHTJ2K: are the pixels the same, how much bigger is it, and does the way back give the same file?
Also saves tiles for decode.mjs, converted.mjs and cloudflare.mjs."""
from common import *
from survey import tile_format


def tiles_of(slide):
    """A tile full of tissue and two middling ones."""
    l = sorted(frames(get(slide[2], int(slide[3] * .5), 400000)), key=len); return [l[-1], l[len(l) * 3 // 4], l[len(l) // 2]] if len(l) > 3 else []


def work(job):
    number, tile = job; half = tile_format(tile)["half"]; copy = convert(tile); back = convert(copy); pixels, parts = imagecodecs.jpeg2k_decode(tile), planes(tile)
    same = np.array_equal(imagecodecs.jpeg2k_decode(copy), pixels) and all(map(np.array_equal, planes(copy), parts))
    name = f"{'half' if half else 'full'}-{number:03}"; save("converted", f"{name}.j2k", tile); save("converted", f"{name}.j2c", copy)
    if number % 7 == 0: save("converted", f"{name}.planes", b"".join(p.tobytes() for p in parts))
    return half, len(tile), len(copy), same, np.array_equal(imagecodecs.jpeg2k_decode(back), pixels), back == tile


if __name__ == "__main__":
    slides = fetch(sample(f"syntax = '{JPEG2000}' and size > 5e6", 200, "transcode"), tiles_of); results = spread(work, list(enumerate(t for l in slides for t in l)), 4)
    count = lambda i: sum(r[i] for r in results)
    print(f"{len(results)} tiles of {sum(map(bool, slides))} slides as HTJ2K: {count(3)} have the same pixels, in OpenJPEG and in OpenHTJ2K's decoder. Turned back into JPEG 2000: {count(4)} have the same pixels, {count(5)} are the same file")
    for name, half in (("full colour", False), ("colour at half width", True)): l = [r for r in results if r[0] == half]; print(f"  {name}: {len(l)} tiles, {sum(r[2] for r in l) / sum(r[1] for r in l):.2f} of the size")
