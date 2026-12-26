"""What slide files contain: formats and levels of all slides in the index, and the headers and tiles of random ones."""
import hashlib
from collections import Counter

from common import *

NAMES = {JPEG: "JPEG", JPEG2000: "JPEG 2000, lossy", "1.2.840.10008.1.2.4.90": "JPEG 2000, lossless", "1.2.840.10008.1.2.1": "uncompressed"}


def whole_index():
    db = index(); ask = lambda q: db.sql(q).fetchall(); (slides, files), = ask("select count(distinct series), count(*) from files"); colour = "colour != 'MONOCHROME2'"
    print(f"{slides:,} slides in {files:,} files")
    for syntax, n, tb in ask("select syntax, count(distinct series) n, sum(size) / 1e12 from files group by 1 order by n desc"): print(f"  {NAMES.get(syntax, syntax):20} {n:6,} slides ({100 * n / slides:.1f}%), {tb:.1f} TB")
    for syntax, bits, gb in ask(f"select syntax, median(size * 8.0 / width / height), median(size / 1e9) from files where \"full\" and {colour} group by 1 having count(*) > 300 order by count(*) desc"): print(f"  {NAMES.get(syntax, syntax):20} full-size level: median {bits:.2f} bits per pixel, {gb:.2f} GB")
    steps = ask(f"select round(step) k, count(*) n from (select width / lead(width) over (partition by series order by width desc) step from (select distinct series, width from files where {colour})) where step is not null group by 1 order by 2 desc limit 3")
    print("  steps between levels:", ", ".join(f"{int(k)}x {n:,}" for k, n in steps)); size, = ask("select median(width), median(height), median(ceil(width / 256) * ceil(height / 256)), 100 * avg((width > 65535 or height > 65535)::int) from files where \"full\"")
    print("  full-size level: median %.0f x %.0f pixels, %d tiles of 256; wider or higher than 65,535 pixels: %.0f%%" % size)


def tile_format(b):
    if b[:2] == b"\xff\xd8":
        out, p = {"tables": []}, 2
        while b[p + 1] != 0xda:
            marker, n = b[p + 1], struct.unpack(">H", b[p + 2:p + 4])[0]; s = b[p + 4:p + 2 + n]
            if marker == 0xee: out["rgb"] = s[:5] == b"Adobe" and s[11] == 0
            if marker == 0xdb: out["tables"].append(s[1:65])
            if marker in (0xc0, 0xc1, 0xc2): out["size"] = struct.unpack(">H", s[3:5])[0]; out["half"] = s[7] >> 4 == 2
            p += 2 + n
        return out
    at = b.index(b"\xff\x52"); w, h, x, y, tw, th = struct.unpack(">6I", b[8:32])
    return {"size": w - x, "half": b[46] == 2, "tiles": -(-w // tw) * -(-h // th), "layers": struct.unpack(">H", b[at + 6:at + 8])[0]}


def look(slide):
    collection, model, url, size, width, height = slide; header, _, lengths = slide_file(url, size); tiles = frames(get(url, int(size * .5), 400000))
    try: profile = header.OpticalPathSequence[0].ICCProfile
    except Exception: profile = b""
    checksum = hashlib.sha256(profile).hexdigest()[:8]
    if len(profile) > 10000: save("profiles", f"{model.replace(' ', '-')}-{checksum}.icc", profile)
    return model, header.PhotometricInterpretation, lengths, (len(profile), checksum), tile_format(tiles[0]) if tiles else None


def kind(b):
    """How a JPEG tile stores colour. Files of the last kind hold a second table for quantisation that no colour uses."""
    f = tile_format(b); return "YCbCr" if not f.get("rgb") else "RGB" if len(f["tables"]) == 1 else "RGB, spare table"


def quality(b):
    """The setting from 1 to 100 of the usual JPEG encoder whose first table is as coarse as this one, on average."""
    percent = np.mean(list(tile_format(b)["tables"][0])) / 57.625 * 100; return round(100 - percent / 2 if percent <= 100 else 5000 / percent)


def darker(b):
    """How much darker, of 255, every pixel of a packed tile is shown. JPEG stores brightness minus 128. For RGB files libjxl adds that back in whole steps
    of the table, rounded down."""
    f = tile_format(b); return (1024 % f["tables"][0][0]) / 8 if f.get("rgb") else 0


def first_tile(slide): return next(iter(frames(get(slide[2], int(slide[3] * .5), 150000))), None)


if __name__ == "__main__":
    whole_index()
    firsts = [t for t in fetch(sample(f"syntax = '{JPEG}' and size > 3e6", 1000, "kinds"), first_tile) if t]; kinds = Counter(map(kind, firsts)); print(f"{len(firsts)} random JPEG slides:")
    for k, n in kinds.most_common(): print(f"  {k:16} {100 * n / len(firsts):.0f}%, quality", ", ".join(f"{q} in {100 * m / n:.0f}%" for q, m in Counter(quality(t) for t in firsts if kind(t) == k).most_common(3)))
    jpegs, others = ([r for r in fetch(sample(f"syntax = '{syntax}' and size > 3e6", n, "survey"), look) if r and r[4]] for syntax, n in ((JPEG, 170), (JPEG2000, 60)))
    share = lambda l, f: f"{100 * np.mean([bool(f(r)) for r in l]):.0f}%"
    print(f"{len(jpegs)} random JPEG slides: tile sizes {dict(Counter(r[4]['size'] for r in jpegs).most_common(3))}; stored as RGB {share(jpegs, lambda r: r[4].get('rgb'))}, colour at half width {share(jpegs, lambda r: r[4]['half'])}; without a table of tile positions {share(jpegs, lambda r: r[2] is None)}")
    print(f"{len(others)} random lossy JPEG 2000 slides: tile sizes {dict(Counter(r[4]['size'] for r in others).most_common(3))}; colour at half width {share(others, lambda r: r[4]['half'])}, labels {dict(Counter((r[1], 'half' if r[4]['half'] else 'full') for r in others))}; layers {set(r[4]['layers'] for r in others)}, tiles inside a tile {set(r[4]['tiles'] for r in others)}; without a table {share(others, lambda r: r[2] is None)}")
    print("colour profiles (bytes, checksum):"); [print(f"  {n:3} slides  {k[0]:>10,} {k[1]}  {', '.join(sorted({r[0] for r in jpegs + others if r[3] == k}))}") for k, n in Counter(r[3] for r in jpegs + others).most_common(8)]
    empty = []
    for r in jpegs:
        if r[2] is not None and len(r[2]) > 500: l = r[2]; blank = l < 2 * np.quantile(l, .005); empty.append((blank.mean(), l[blank].sum() / l.sum()))
    e = np.array(empty); print(f"nearly empty tiles (less than twice the size of the smallest) in {len(e)} slides with a table: {100 * e[:, 0].mean():.0f}% of the tiles (10% to 90%: {100 * np.quantile(e[:, 0], .1):.0f} to {100 * np.quantile(e[:, 0], .9):.0f}%), {100 * e[:, 1].mean():.0f}% of the bytes")
