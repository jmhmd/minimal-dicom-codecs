"""What the Python scripts in this folder share: the index of public slides, parts of remote files, coders, and a score for visible differences."""
import glob, io, os, struct, subprocess, tempfile, warnings
from concurrent.futures import ThreadPoolExecutor
from multiprocessing import Pool

import duckdb
import imagecodecs
import numpy as np
import pydicom
import urllib3
from PIL import Image
from ssimulacra2 import ssimulacra2

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, "../.."))
WORK = os.path.join(ROOT, "build/pathology")
OPENJPH = os.path.join(ROOT, ".tools/ojph-dump-src/b/src/apps")
OPENHTJ2K = os.path.join(WORK, "openhtj2k")
JPEGLI = os.path.join(WORK, "jpegli/build/tools/cjpegli")
JPEG, JPEG2000 = "1.2.840.10008.1.2.4.50", "1.2.840.10008.1.2.4.91"
TMP = tempfile.mkdtemp(prefix="pathology-")
warnings.filterwarnings("ignore", module="pydicom")


def index():
    """A database with the table `files`: one row for each file of each slide in the Imaging Data Commons. `full` marks the full-size level."""
    db, made = duckdb.connect(), f"{WORK}/index/files.parquet"
    if not os.path.exists(made):
        db.sql(f"""copy (select s.SeriesInstanceUID series, s.TransferSyntaxUID syntax, s.instance_size size, TotalPixelMatrixColumns width,
            TotalPixelMatrixRows height, x.collection_id collection, x.Manufacturer maker, split_part(x.ManufacturerModelName, ' conv', 1) model,
            x.PhotometricInterpretation colour, 'https://' || x.aws_bucket || '.s3.amazonaws.com/' || x.crdc_series_uuid || '/' || s.crdc_instance_uuid || '.dcm' url,
            row_number() over (partition by s.SeriesInstanceUID order by TotalPixelMatrixColumns desc, instance_size desc) = 1 "full"
            from '{WORK}/index/sm_instance_index.parquet' s join '{WORK}/index/idc_index.parquet' x using (SeriesInstanceUID)
            where list_contains(ImageType, 'VOLUME')) to '{made}'""")
    db.sql(f"create view files as select * from '{made}'")
    return db


def sample(where, count, seed=""):
    """Full-size levels of random slides, always the same ones: (collection, model, url, size, width, height)."""
    return index().sql(f"select collection, model, url, size, width, height from files where \"full\" and {where} order by hash(series || '{seed}') limit {count}").fetchall()


_pool = urllib3.PoolManager(maxsize=8, block=True, timeout=urllib3.Timeout(connect=10, read=25), headers={"User-Agent": "generic-cli/1.0"},
                            retries=urllib3.Retry(6, backoff_factor=0.3, status_forcelist=[500, 502, 503]))


def get(url, start, length):
    r = _pool.request("GET", url, headers={"User-Agent": "generic-cli/1.0", "Range": f"bytes={start}-{start + length - 1}"})
    if r.status != 206: raise OSError(f"status {r.status}: {url}")
    return r.data


def frames(part):
    """The complete JPEG or JPEG 2000 tiles in a piece of a DICOM file, without the zero byte that makes their length even."""
    out, p = [], 0
    while (p := part.find(b"\xfe\xff\x00\xe0", p)) >= 0 and p + 12 < len(part):
        n = struct.unpack("<I", part[p + 4:p + 8])[0]; tile = part[p + 8:p + 8 + n]
        if tile[:3] == b"\xff\xd8\xff" or tile[:4] == b"\xff\x4f\xff\x51":
            if len(tile) == n: out.append(tile[:-1] if tile[-1] == 0 else tile)
            p += 8 + n
        else: p += 4
    return out


def slide_file(url, size):
    """The header of a compressed slide file, where each tile starts, and its length. The last two are None if the file has no table of them."""
    for n in (1 << 20, 16 << 20, 64 << 20):
        part = get(url, 0, min(n, size)); f = io.BytesIO(part)
        try: header = pydicom.dcmread(f, stop_before_pixels=True, force=True); at = f.tell()
        except Exception: continue
        if part[at:at + 4] == b"\xe0\x7f\x10\x00": break
    else: raise ValueError(f"no pixels found: {url}")
    listed = struct.unpack("<I", part[at + 16:at + 20])[0]; first = at + 20 + listed
    if "ExtendedOffsetTable" in header: return header, np.frombuffer(header.ExtendedOffsetTable, "<u8").astype(np.int64) + first + 8, np.frombuffer(header.ExtendedOffsetTableLengths, "<u8").astype(np.int64)
    if not listed: return header, None, None
    if len(part) < first: part = get(url, 0, first)
    starts = np.frombuffer(part[at + 20:first], "<u4").astype(np.int64) + first; return header, starts[:-1] + 8, np.diff(starts) - 8


def fetch(jobs, work, lanes=8):
    with ThreadPoolExecutor(lanes) as pool: return list(pool.map(work, jobs))


def spread(work, jobs, chunk=1):
    """Three processes: more would overload a machine with 8 GB."""
    with Pool(3) as pool: return pool.map(work, jobs, chunksize=chunk)


def _ppm(a): return b"P6\n%d %d\n255\n" % (a.shape[1], a.shape[0]) + a.tobytes()


def _run(command):
    r = subprocess.run(command, capture_output=True, text=True)
    if r.returncode: raise RuntimeError(r.stderr or r.stdout)


def score(a, b):
    """SSIMULACRA2: 100 is identical, 90 visually lossless according to its authors, 70 high quality."""
    return ssimulacra2.compute_ssimulacra2(io.BytesIO(_ppm(a)), io.BytesIO(_ppm(np.ascontiguousarray(b))))


LOSSLESS = ("-reversible", "true")


def htj2k(a, quality=None, levels=5):
    """Coded by OpenJPH as this repo wants it: RPCL order, a tile-part for each size, and their lengths in the header. Without `quality`: lossless."""
    grey = a.ndim == 2; source, target = f"{TMP}/{os.getpid()}.{'pgm' if grey else 'ppm'}", f"{TMP}/{os.getpid()}.j2c"
    with open(source, "wb") as f: f.write(b"P5\n%d %d\n%d\n" % (a.shape[1], a.shape[0], 65535 if a.dtype != np.uint8 else 255) + (a.astype(">u2") if a.dtype != np.uint8 else a).tobytes() if grey else _ppm(a))
    how = LOSSLESS if quality is None else ("-reversible", "false", "-qfactor", str(quality))
    _run([f"{OPENJPH}/ojph_compress/ojph_compress", "-i", source, "-o", target, "-prog_order", "RPCL", "-num_decomps", str(levels), "-tileparts", "R", "-tlm_marker", "true", *how])
    with open(target, "rb") as f: return f.read()


def from_htj2k(b):
    source, target = f"{TMP}/{os.getpid()}-in.j2c", f"{TMP}/{os.getpid()}-out.ppm"
    with open(source, "wb") as f: f.write(b)
    _run([f"{OPENJPH}/ojph_expand/ojph_expand", "-i", source, "-o", target]); return np.array(Image.open(target).convert("RGB"))


def convert(b):
    """JPEG 2000 as HTJ2K, or the other way round. OpenHTJ2K swaps the last coding step only, so the numbers behind the pixels stay as they are."""
    source, target = (f"{TMP}/{os.getpid()}-{n}.j2c" for n in ("from", "to"))
    with open(source, "wb") as f: f.write(b)
    _run([f"{OPENHTJ2K}/transcode", "-i", source, "-o", target, "-num_threads", "1"])
    with open(target, "rb") as f: return f.read()


def planes(b):
    """The components of a JPEG 2000 or HTJ2K file, each at its own size, as OpenHTJ2K decodes them."""
    source, out = f"{TMP}/{os.getpid()}-planes.j2c", []
    with open(source, "wb") as f: f.write(b)
    _run([f"{OPENHTJ2K}/decode", "-i", source, "-o", source[:-3] + "pgx", "-num_threads", "1"])
    for name in sorted(glob.glob(f"{TMP}/{os.getpid()}-planes*.pgx")):
        with open(name, "rb") as f: head, data = f.read().split(b"\n", 1)
        os.remove(name); w, h = map(int, head.split()[-2:]); out.append(np.frombuffer(data, np.uint8).reshape(h, w))
    return out


def jpeg(a, quality): return imagecodecs.jpeg8_encode(a, level=quality, subsampling="444", optimize=True)
def from_jpeg(b): return imagecodecs.jpeg8_decode(b)


def jpegli(a, distance):
    """An ordinary JPEG file, made by Google's newer encoder. Not progressive: browsers need twice as long for that, and packed it is no smaller."""
    source, target = f"{TMP}/{os.getpid()}-li.ppm", f"{TMP}/{os.getpid()}-li.jpg"
    with open(source, "wb") as f: f.write(_ppm(a))
    _run([JPEGLI, source, target, "-d", str(distance), "--chroma_subsampling=444", "-p", "0"])
    with open(target, "rb") as f: return f.read()


def jxl(a, distance=None, speed=0):
    if distance is None: return imagecodecs.jpegxl_encode(a, lossless=True, effort=5)
    return imagecodecs.jpegxl_encode(a, distance=distance, effort=7, lossless=False, decodingspeed=speed)


def from_jxl(b): return imagecodecs.jpegxl_decode(b)


def split(b):
    """The headers of a JPEG file, and the coded data behind them."""
    p = 2
    while True:
        marker, p = b[p + 1], p + 2 + struct.unpack(">H", b[p + 2:p + 4])[0]
        if marker == 0xda: return b[:p], b[p:]


def without_unused_tables(b):
    head, data = split(b); p, parts = 2, []
    while p < len(head): n = 2 + struct.unpack(">H", head[p + 2:p + 4])[0]; parts.append(head[p:p + n]); p += n
    frame, scan = next(x for x in parts if x[1] in (0xc0, 0xc1, 0xc2)), parts[-1]
    used = {(0xdb, frame[12 + 3 * i]) for i in range(frame[9])} | {(0xc4, t) for i in range(scan[4]) for t in (scan[6 + 2 * i] >> 4, 16 + (scan[6 + 2 * i] & 15))}
    return head[:2] + b"".join(x for x in parts if x[1] not in (0xdb, 0xc4) or (x[1], x[4]) in used) + data


def pack(b):
    """A JPEG file as JPEG XL, in two parts: the picture, and what it takes to get the same file back. The second part is alike in nearly all tiles of a
    slide, so an archive needs it only once. libjxl refuses files with a table for quantisation that no colour uses, as in every eighth JPEG slide. Such
    tables are left out."""
    try: file = imagecodecs.jpegxl_encode_jpeg(b, numthreads=1)
    except imagecodecs.JpegxlError: file = imagecodecs.jpegxl_encode_jpeg(without_unused_tables(b), numthreads=1)
    p, picture, rebuild = 0, b"", b""
    while p < len(file):
        n = struct.unpack(">I", file[p:p + 4])[0] or len(file) - p; name, data = file[p + 4:p + 8], file[p + 8:p + n]; p += n
        if name in (b"jxlc", b"jxlp"): picture += data[4 * (name == b"jxlp"):]
        if name == b"jbrd": rebuild = data
    return picture, rebuild


def unpack(picture, rebuild, headers=None):
    """The JPEG file, byte for byte. If tables were left out, it takes the original headers, which all tiles of a slide share."""
    box = lambda name, data: struct.pack(">I", 8 + len(data)) + name + data
    b = imagecodecs.jpegxl_decode_jpeg(box(b"JXL ", b"\r\n\x87\n") + box(b"ftyp", b"jxl \0\0\0\0jxl ") + box(b"jbrd", rebuild) + box(b"jxlc", picture), numthreads=1)
    return headers + split(b)[1] if headers else b


def join(tiles, side, size):
    """side x side JPEG tiles, given in rows, as one JPEG. The coefficients stay as they are, so nothing is lost."""
    whole, new, tile = (f"{TMP}/{os.getpid()}-{n}.jpg" for n in ("whole", "new", "tile"))
    with open(tile, "wb") as f: f.write(tiles[0])
    _run(["jpegtran", "-copy", "none", "-crop", f"{side * size}x{side * size}+0+0", "-outfile", whole, tile])
    for i, t in enumerate(tiles):
        with open(tile, "wb") as f: f.write(t)
        last = ["-optimize"] if i == len(tiles) - 1 else []
        _run(["jpegtran", "-copy", "none", *last, "-drop", f"+{i % side * size}+{i // side * size}", tile, "-outfile", new, whole]); os.replace(new, whole)
    with open(whole, "rb") as f: return f.read()


def at_score(points, target):
    """The size at a score, between the measured (score, size) points. None outside of them."""
    points = sorted(points)
    if not points[0][0] <= target <= points[-1][0]: return None
    return float(np.exp(np.interp(target, [s for s, _ in points], [np.log(v) for _, v in points])))


# Uncompressed scans of the collection rms_mutation_prediction (CC BY 4.0), made of tiles of 240 pixels: tiles across, the first tile (row, column) of an
# area full of tissue, and where the pixels start in the file.
_RAW = "https://idc-open-data.s3.amazonaws.com/"
AREAS = {
    "A": (_RAW + "2e7d77c3-93ad-4d8b-8728-1ae1f58834af/57c77768-7b44-4316-b49f-72cf5d851773.dcm", 125, 30, 69, 148554),
    "B": (_RAW + "dc06803f-9571-4137-9238-916d9f693cf8/e246a5ee-8056-4adc-8fc9-9c57ef332443.dcm", 108, 18, 63, 148542),
    "C": (_RAW + "b712e2a4-9ed6-423e-80bb-a5cbdba7f6fa/a6c9e285-b09c-4b6b-af0e-547454b0706d.dcm", 125, 33, 33, 148478),
}


def area(name, size=4096):
    file = f"{WORK}/raw/{name}.rgb"
    if not os.path.exists(file):
        os.makedirs(f"{WORK}/raw", exist_ok=True); url, across, row, column, start = AREAS[name]; tile, across_area = 240, -(-size // 240); n = tile * tile * 3
        def line(r): return np.frombuffer(get(url, start + (r * across + column) * n, across_area * n), np.uint8).reshape(across_area, tile, tile, 3)
        rows = fetch(range(row, row + across_area), line)
        np.concatenate([r.transpose(1, 0, 2, 3).reshape(tile, -1, 3) for r in rows])[:size, :size].tofile(file)
    return np.memmap(file, np.uint8, "r", shape=(size, size, 3))


def save(folder, name, data):
    os.makedirs(f"{WORK}/{folder}", exist_ok=True)
    with open(f"{WORK}/{folder}/{name}", "wb") as f: f.write(data)
