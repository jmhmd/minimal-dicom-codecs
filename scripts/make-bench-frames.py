# Makes the frames that bench/compare.mjs needs besides the test images of openjphjs. The same bytes every time.
#   build/lossy/   lossy versions of some of those images
#   build/frames/  4K.j2c and 4K_lossy.j2c: 3840x2160, RGB of 12 bits, soft shapes and noise, so that lossless coding takes about 6.5 bits per
#                  sample, and lossy 0.6
# Needs OpenJPH's command line programs, see APPS.
import array, math, os, random, subprocess, sys
APPS = ".tools/ojph-dump-src/b/src/apps"; IMAGES = ".tools/refs/openjphjs/test/fixtures/j2c"
os.chdir(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
for d in "build/frames", "build/lossy": os.makedirs(d, exist_ok=True)
def ojph(app, source, target, *options): subprocess.run([f"{APPS}/{app}/{app}", "-i", source, "-o", target, *options], check=True, stdout=subprocess.DEVNULL)

for name, kind, step in ("MR2", "pgm", "0.0002"), ("RG3", "pgm", "0.0002"), ("XA1", "pgm", "0.0002"), ("US1", "ppm", "0.004"), ("VL1", "ppm", "0.004"):
    ojph("ojph_expand", f"{IMAGES}/{name}.j2c", f"build/lossy/{name}.{kind}")
    ojph("ojph_compress", f"build/lossy/{name}.{kind}", f"build/lossy/{name}_lossy.j2c", "-qstep", step)

w, h = 3840, 2160; random.seed(5)
noise = [random.gauss(0, 16) for _ in range(1 << 20)]; out = array.array("H", bytes(w * h * 6))
cols = [[700 * math.sin(x / (170 + 40 * c)) for x in range(w)] for c in range(3)]
i = 0
for y in range(h):
    rows = [2000 + 600 * math.cos(y / (210 + 30 * c)) for c in range(3)]; k = random.randrange(1 << 20)
    for x in range(w):
        shared = noise[(k + x) & 0xfffff]
        for c in range(3):
            v = int(rows[c] + cols[c][x] + shared + 0.5 * noise[(k + 7 * x + 1311 * c) & 0xfffff]); out[i] = 0 if v < 0 else 4095 if v > 4095 else v; i += 1
if sys.byteorder == "little": out.byteswap()
with open("build/frames/4K.ppm", "wb") as f: f.write(b"P6\n3840 2160\n4095\n" + out.tobytes())
ojph("ojph_compress", "build/frames/4K.ppm", "build/frames/4K.j2c", "-reversible", "true")
ojph("ojph_compress", "build/frames/4K.ppm", "build/frames/4K_lossy.j2c", "-qstep", "0.004")
os.remove("build/frames/4K.ppm")
