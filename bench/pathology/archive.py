"""Takes whole slide files apart, as PATHOLOGY-RESEARCH.md suggests for an archive, and builds them again."""
import hashlib, lzma, pickle, zlib

from common import *


def apart(b):
    """The bytes before the tiles, the tiles as they are in the file, and the bytes after them."""
    f = io.BytesIO(b); pydicom.dcmread(f, stop_before_pixels=True, force=True); p = f.tell() + 12; p += 8 + struct.unpack("<I", b[p + 4:p + 8])[0]; before, tiles = b[:p], []
    while b[p:p + 4] == b"\xfe\xff\x00\xe0": n = struct.unpack("<I", b[p + 4:p + 8])[0]; tiles.append(b[p + 8:p + 8 + n]); p += 8 + n
    return before, tiles, b[p:]


def work(slide):
    _, _, url, size, *_ = slide; b = b"".join(get(url, at, min(1 << 24, size - at)) for at in range(0, size, 1 << 24)); before, padded, after = apart(b)
    tiles = [t[:-1] if t[-1] == 0 else t for t in padded]; packed = [pack(t) for t in tiles]
    # Only tiles that do not come back by themselves need their headers.
    needed = [(r, b"" if unpack(p, r) == t else split(t)[0]) for (p, r), t in zip(packed, tiles)]; shared = list(dict.fromkeys(needed)); assert len(shared) < 256
    # The files of the Imaging Data Commons can also be read as TIFF: behind the tiles they have a second directory, and the colour profile once more.
    rest = lzma.compress(pickle.dumps((before, shared, after)))
    index = zlib.compress(np.array([len(p) for p, _ in packed], "<u4").tobytes() + bytes(shared.index(k) for k in needed) + np.packbits([len(t) != len(q) for t, q in zip(tiles, padded)]).tobytes(), 9); pictures = b"".join(p for p, _ in packed)

    before, shared, after = pickle.loads(lzma.decompress(rest)); numbers = zlib.decompress(index); n = len(tiles); ends = np.cumsum(np.frombuffer(numbers[:4 * n], "<u4")); odd = np.unpackbits(np.frombuffer(numbers[5 * n:], np.uint8))[:n]
    again = [unpack(pictures[start:end], *shared[k]) + b"\0" * int(o) for start, end, k, o in zip([0, *ends], ends, numbers[4 * n:5 * n], odd)]; built = before + b"".join(b"\xfe\xff\x00\xe0" + struct.pack("<I", len(t)) + t for t in again) + after
    return size, hashlib.sha256(built).digest() == hashlib.sha256(b).digest(), n, len(rest), len(index), len(pictures), len(shared)


if __name__ == "__main__":
    slides = index().sql(f"select collection, model, url, size, width, height from files where syntax = '{JPEG}' and size between 4e6 and 2e7 order by hash(url || 'archive') limit 24").fetchall(); r = spread(work, slides, 2); total = sum(x[0] for x in r)
    print(f"{len(r)} whole files built again from their parts: {sum(x[1] for x in r)} with the same SHA-256, {sum(x[2] for x in r):,} tiles")
    print("of their bytes: " + ", ".join(f"{name} {100 * sum(x[i] for x in r) / total:.1f}%" for name, i in (("everything but the tiles", 3), ("index", 4), ("tiles", 5))) + f"; {sum(x[4] for x in r) / sum(x[2] for x in r):.1f} bytes of index per tile; at most {max(x[6] for x in r)} different sets of data to rebuild the tiles of a file")
