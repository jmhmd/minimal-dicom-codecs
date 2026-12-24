"""Makes the held-out set: images no decoder here was tuned on, chosen to reach rarely used paths.
Run by scripts/heldout.sh. Each image is written as a 16- or 8-bit PGM, or PPM for colour, with its encoder options."""
import sys, numpy as np
out = sys.argv[1]; rng = np.random.default_rng(20261224)
def pgm(name, a, depth, opts):
    a = np.clip(a, 0, 2**depth - 1)
    rgb = a.ndim == 3
    with open(f"{out}/{name}.{'ppm' if rgb else 'pgm'}", "wb") as f:
        f.write(f"P{6 if rgb else 5} {a.shape[1]} {a.shape[0]} {2**depth - 1}\n".encode())
        f.write(a.astype(">u2" if depth > 8 else "u1").tobytes())
    print(name, opts)
y, x = np.mgrid[0:301, 0:419]
noise = lambda d, s=(301, 419): rng.integers(0, 2**d, s)
smooth = (np.sin(x / 37) + np.cos(y / 23) + 2) / 4
R = "-reversible true"
pgm("noise16", noise(16), 16, f"{R} -num_decomps 0")                       # every sample uses the 32-bit path
pgm("noise16w", noise(16), 16, f"{R} -num_decomps 5")
pgm("extreme16", noise(1) * 65535, 16, f"{R} -num_decomps 3")              # largest possible coefficients
pgm("mixed16", np.where((x // 40 + y // 40) % 2, noise(16), smooth * 900), 16, f"{R} -num_decomps 2")  # path switches mid-block
pgm("spikes16", np.where(rng.random(x.shape) < 0.004, 65535, 0), 16, f"{R} -num_decomps 1")           # long zero runs
pgm("ct12", smooth * 3000 + rng.normal(0, 12, x.shape), 16, f"{R} -num_decomps 5")
pgm("smooth8", smooth * 255, 8, f"{R} -num_decomps 5 -block_size {{32,32}}")
pgm("noise8", noise(8), 8, f"{R} -num_decomps 1 -block_size {{16,64}}")
pgm("wide", smooth * 4000 + noise(5), 16, f"{R} -num_decomps 1 -block_size {{4,1024}}")
pgm("tall", smooth * 4000 + noise(5), 16, f"{R} -num_decomps 1 -block_size {{256,4}}")
pgm("tiny", noise(12, (37, 29)), 16, f"{R} -num_decomps 4 -block_size {{4,4}}")
pgm("lossy16", smooth * 60000 + noise(9), 16, "-reversible false -qstep 0.0005 -num_decomps 5")
# Later additions go below, so that the images above keep their random numbers.
pgm("lossy8", smooth * 255 + rng.normal(0, 3, x.shape), 8, "-reversible false -qstep 0.004 -num_decomps 5")
pgm("lossy0", smooth * 4000 + noise(5), 16, "-reversible false -qstep 0.0005 -num_decomps 0")
pgm("lossycoarse", smooth * 4000 + noise(9), 16, "-reversible false -qstep 0.01 -num_decomps 3 -block_size {32,32}")
pgm("lossytiny", noise(12, (5, 3)), 16, "-reversible false -qstep 0.0005 -num_decomps 4 -block_size {4,4}")
pgm("lossyrow", noise(12, (1, 77)), 16, "-reversible false -qstep 0.0005 -num_decomps 3")
pgm("lossycolumn", noise(12, (77, 1)), 16, "-reversible false -qstep 0.0005 -num_decomps 3")
colour = np.stack([smooth * 255, smooth[::-1] * 200 + 30, smooth[:, ::-1] * 255], -1) + rng.normal(0, 4, (301, 419, 3))
pgm("lossycolour", colour, 8, "-reversible false -qstep 0.004 -num_decomps 5 -colour_trans true")
pgm("colour8", colour, 8, f"{R} -num_decomps 5 -colour_trans true")
pgm("colour16", colour * 250, 16, f"{R} -num_decomps 5 -colour_trans true")
# Small ones, which scripts/make-frames.mjs also turns into fixtures for Blood's own tests.
small, tint = noise(6, (47, 61)) + smooth[:47, :61] * 900, colour[:47, :61]
pgm("small_plain", small, 16, f"{R} -num_decomps 5")
pgm("small_levels0", small, 16, f"{R} -num_decomps 0")
pgm("small_narrow", small, 16, f"{R} -num_decomps 3 -block_size {{4,8}}")
pgm("small_precincts", small, 16, f"{R} -num_decomps 3 -block_size {{8,8}} -precincts {{16,16}},{{32,8}}")
pgm("small_parts", small, 16, f"{R} -num_decomps 4 -tileparts R -tlm_marker true")
pgm("small_lrcp", tint, 8, f"{R} -num_decomps 3 -colour_trans true -prog_order LRCP")
pgm("small_cprl", tint, 8, f"{R} -num_decomps 2 -colour_trans true -prog_order CPRL")
pgm("small_colour", tint, 8, f"{R} -num_decomps 5 -colour_trans true")
pgm("small_lossy", small, 16, "-reversible false -qstep 0.0005 -num_decomps 5")
pgm("small_lossycolour", tint, 8, "-reversible false -qstep 0.004 -num_decomps 3 -colour_trans true")
pgm("small_lrcpprecincts", tint, 8, f"{R} -num_decomps 2 -colour_trans true -prog_order LRCP -block_size {{8,8}} -precincts {{16,16}}")
