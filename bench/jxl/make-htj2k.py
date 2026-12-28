"""What bench/jxl/compare.mjs decodes: pictures of the corpus as HTJ2K, once lossy at the size of the JPEG XL file with steps, once lossless. Both are made
from the pixels that libjpeg-turbo gives for the JPEG file. Writes build/jxl/htj2k/NAME-{same,lossless}.j2c, and in sets.json what belongs together and how
far the lossy pictures are from the JPEG's, and how large the same pixels are without loss in other formats. Run with build/pathology/py/bin/python -I."""
import glob, io, json, math, os, subprocess, tempfile
from concurrent.futures import ThreadPoolExecutor
import numpy as np
from PIL import Image

CORPUS, OUT, OPENJPH = "build/jxl/corpus", "build/jxl/htj2k", ".tools/ojph-dump-src/b/src/apps"
names = lambda beginning, step=1: [os.path.basename(p)[:-4] for p in sorted(glob.glob(f"{CORPUS}/{beginning}*.jpg"))][::step]
SETS = {
    "slide tiles, 240 and 256 px": names("scan-", 4),
    "tissue tiles, 512 px": names("tile-", 2),
    "ultrasound, 320 x 240": names("cine-"),
    "ultrasound, 640 x 480": ["us-1x1", "us-2x1", "us-2x2"],
    "tissue, 2268 x 1512": ["area-444"],
}


def coded(source, target, *how):
    r = subprocess.run([f"{OPENJPH}/ojph_compress/ojph_compress", "-i", source, "-o", target, "-prog_order", "RPCL", "-num_decomps", "5", "-tileparts", "R", "-tlm_marker", "true", *how], capture_output=True, text=True)
    if r.returncode: raise RuntimeError(r.stderr or r.stdout)
    return os.path.getsize(target)


def without_loss(pixels):
    sizes = {}
    for name, how in {"webp": {"lossless": True, "quality": 100, "method": 6}, "jpeg2000": {"mct": 1}, "png": {"optimize": True}}.items():
        f = io.BytesIO()
        pixels.save(f, name, **how)
        assert Image.open(f).convert("RGB").tobytes() == pixels.tobytes(), name
        sizes[name] = f.tell()
    return sizes


def both(name):
    pixels, goal = Image.open(f"{CORPUS}/{name}.jpg").convert("RGB"), os.path.getsize(f"{CORPUS}/{name}-prog.jxl")
    with tempfile.TemporaryDirectory() as d:
        ppm, back, same = f"{d}/a.ppm", f"{d}/b.ppm", f"{OUT}/{name}-same.j2c"
        pixels.save(ppm)
        coded(ppm, f"{OUT}/{name}-lossless.j2c", "-reversible", "true")
        low, high = math.log(1e-4), math.log(0.4)
        for _ in range(12):
            middle = (low + high) / 2
            if coded(ppm, same, "-reversible", "false", "-qstep", "%.9f" % math.exp(middle)) > goal: low = middle
            else: high = middle
        size = coded(ppm, same, "-reversible", "false", "-qstep", "%.9f" % math.exp(high))
        subprocess.run([f"{OPENJPH}/ojph_expand/ojph_expand", "-i", same, "-o", back], capture_output=True, check=True)
        off = np.mean((np.array(Image.open(back)).astype(np.float64) - np.array(pixels)) ** 2)
    return name, {"size": size / goal, "off": off * pixels.width * pixels.height, "pixels": pixels.width * pixels.height, "others": without_loss(pixels)}


os.makedirs(OUT, exist_ok=True)
with ThreadPoolExecutor(6) as pool: made = dict(pool.map(both, [n for s in SETS.values() for n in s]))
sets = []
for title, s in SETS.items():
    psnr = 10 * math.log10(255 ** 2 * sum(made[n]["pixels"] for n in s) / sum(made[n]["off"] for n in s))
    others = {f: sum(made[n]["others"][f] for n in s) for f in made[s[0]]["others"]}
    sets.append({"title": title, "names": s, "megapixels": sum(made[n]["pixels"] for n in s) / 1e6, "psnr": psnr, "others": others})
    print(f"{title}: {len(s)} pictures, {psnr:.1f} dB at {np.mean([made[n]['size'] for n in s]):.3f} of the size")
json.dump(sets, open(f"{OUT}/sets.json", "w"), indent=1)
