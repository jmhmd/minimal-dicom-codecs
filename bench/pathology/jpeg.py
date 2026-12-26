"""JPEG slides over their whole area, empty glass included: what packing as JPEG XL saves and costs, and what an HTJ2K copy would take. Also saves tiles
for shown.mjs and cloudflare.mjs."""
import time

from common import *
from survey import darker, kind, tile_format


def tiles_of(slide):
    size = slide[3]; return size, [t for place in (.08, .25, .42, .58, .75, .92) for t in frames(get(slide[2], int(size * place), 80000))]


def work(job):
    number, size, tiles = job; headers = {split(t)[0] for t in tiles}; assert len(headers) == 1; header, = headers
    start = time.process_time(); packed = [pack(t) for t in tiles]; packing = time.process_time() - start
    start = time.process_time(); assert [unpack(*p, header) for p in packed] == tiles; restoring = time.process_time() - start
    if number % 7 == 0:
        for i, t in enumerate(tiles[:24]): save("jpeg", f"{number:03}-{i:02}.jpg", t)
    exact, copies = [], []
    for t, (p, _) in sorted(zip(tiles, packed), key=lambda x: len(x[0]))[int(len(tiles) * .85):][:1] if number < 90 else []:  # tissue
        a = from_jpeg(t); exact.append(len(htj2k(a, levels=3)) / len(t))
        copies.append(at_score([(score(a, from_htj2k(b)), len(b) / len(t)) for q in (85, 90, 95, 98) for b in [htj2k(a, q, 3)]], 90))
        for end, b in (("jpg", t), ("jxl", p)): save("shown", f"{'rgb' if tile_format(t).get('rgb') else 'ycc'}-{darker(t):.3f}-{number:02}.{end}", b)
    return kind(tiles[0]), size, [len(t) for t in tiles], [len(p) for p, _ in packed], packing, restoring, exact, [c for c in copies if c], [len(r) for r in {r for _, r in packed}]


if __name__ == "__main__":
    jobs = [(i, *j) for i, j in enumerate(fetch(sample(f"syntax = '{JPEG}' and size > 5e6", 320, "jpeg"), tiles_of)) if len(j[1]) > 12]
    results = spread(work, jobs, 4); ratio = lambda r: sum(r[3]) / sum(r[2])
    print(f"{len(results)} random slides, {sum(len(r[2]) for r in results):,} tiles; all could be packed, and all came back byte for byte. Size as JPEG XL against the JPEG:")
    for k in sorted({r[0] for r in results}): v = [ratio(r) for r in results if r[0] == k]; print(f"  {k:16} {len(v):3} slides: {np.mean(v):.2f} (10% to 90%: {np.quantile(v, .1):.2f} to {np.quantile(v, .9):.2f})")
    print(f"  all              {np.mean([ratio(r) for r in results]):.2f} for the average slide, {sum(ratio(r) * r[1] for r in results) / sum(r[1] for r in results):.2f} for all their bytes together")
    both = [(a, b, b < 2 * np.quantile(r[2], .02)) for r in results for a, b in zip(r[3], r[2])]
    for name, l in (("nearly empty tiles", [t for t in both if t[2]]), ("others", [t for t in both if not t[2]])): a, b, _ = map(sum, zip(*l)); print(f"  {name}: {len(l):,}, on average {b / len(l):,.0f} bytes, packed {a / len(l):,.0f} ({a / b:.2f})")
    rebuild = [r[8] for r in results]; print(f"  to get the files back: {np.mean([sum(r) / len(r) for r in rebuild]):.0f} bytes, the same for all tiles of a slide in {sum(len(r) == 1 for r in rebuild)} of {len(rebuild)} slides, at most {max(map(len, rebuild))} different ones")
    n = sum(len(r[2]) for r in results); print(f"one core: {1000 * sum(r[4] for r in results) / n:.1f} ms per tile to pack, {1000 * sum(r[5] for r in results) / n:.1f} ms to get the JPEG back")
    lossless, copies = ([x for r in results for x in r[i]] for i in (6, 7)); print(f"one tissue tile of each of {len(lossless)} slides as HTJ2K: {np.mean(lossless):.1f} times the size without loss, {np.mean(copies):.2f} times at a score of 90")
