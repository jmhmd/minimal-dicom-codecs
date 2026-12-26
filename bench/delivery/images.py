# Fetches three public series from the NCI Imaging Data Commons, 230 MB, and writes what the tests need into DIR. setup.sh runs it.
#   python -I bench/delivery/images.py DIR
#   DIR/NAME/000.raw       the pixels of each slice, in order, 16 bits
#   DIR/NAME.json          number and size of the slices, rescale slope and intercept
#   DIR/NAME.dicom.json    the metadata that a DICOMweb server returns for the series
# The DICOM files themselves stay in memory. A hash tells whether these are the images that DELIVERY-RESEARCH.md is about.
import concurrent.futures, hashlib, io, json, os, re, sys, urllib.request
import pydicom

BUCKET = "https://idc-open-data.s3.amazonaws.com/"
SERIES = [  # name, series, SHA-256 of all pixels
    ("ct1mm", "7f031cc8-5959-433b-b6ef-c1baebe1839f", "a50c0cfdd21cf5e8efe9a0ea90da37cdfe604d6fecbfe2bfdc1fe210c0767478"),
    ("ctbody", "3c011607-023f-41af-80c0-82abd975b6fd", "010bcf16c5351de7a91d3f955bd2ca23f1c954617b543afb07003d8e19a773fb"),
    ("mr", "7f032768-6d05-4879-b963-e22e4e932005", "5cd443e01978865570ca650a215fee87b1cd1ba71aa5fec1330df0ab331d08b3"),
]
out = sys.argv[1]


def get(url):
    return urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "generic-cli/1.0"}), timeout=60).read()


def position(d):  # along the normal of the slices
    (a, b, c, x, y, z), p = map(float, d.ImageOrientationPatient), d.ImagePositionPatient
    return (b * z - c * y) * p[0] + (c * x - a * z) * p[1] + (a * y - b * x) * p[2]


for name, series, expected in SERIES:
    if os.path.exists(f"{out}/{name}.json"):
        print(name, "is there"); continue
    keys = re.findall(r"<Key>([^<]+)</Key>", get(f"{BUCKET}?list-type=2&prefix={series}/&max-keys=1000").decode())
    with concurrent.futures.ThreadPoolExecutor(10) as pool:
        slices = [pydicom.dcmread(io.BytesIO(b)) for b in pool.map(lambda k: get(BUCKET + k), keys)]
    slices.sort(key=position)
    d = slices[0]; size = d.Rows * d.Columns * 2; pixels = [bytes(x.PixelData[:size]) for x in slices]
    if hashlib.sha256(b"".join(pixels)).hexdigest() != expected:
        sys.exit(f"{name}: these are not the images of the research")
    os.makedirs(f"{out}/{name}", exist_ok=True)
    for i, p in enumerate(pixels):
        with open(f"{out}/{name}/{i:03d}.raw", "wb") as f: f.write(p)
    metadata = []
    for x in slices:
        del x.PixelData
        metadata.append(x.to_json_dict(bulk_data_threshold=1024, bulk_data_element_handler=lambda e: f"https://example.org/dicomweb/bulk/{e.tag:08x}"))
    with open(f"{out}/{name}.dicom.json", "w") as f: json.dump(metadata, f, separators=(",", ":"))
    about = {"n": len(slices), "cols": d.Columns, "rows": d.Rows, "modality": d.Modality, "signed": bool(d.PixelRepresentation), "stored": d.BitsStored,
             "slope": float(d.get("RescaleSlope", 1)), "intercept": float(d.get("RescaleIntercept", 0))}
    with open(f"{out}/{name}.json", "w") as f: json.dump(about, f)  # last: it says that all is there
    print(name, about)
