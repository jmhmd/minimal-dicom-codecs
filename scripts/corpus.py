"""Read and write the code-block corpus. Record layout: see bench/ref/dump_hook.py."""
import sys, numpy as np

def read(path):
    d = np.fromfile(path, dtype=np.uint8); i = 0; out = []
    while i + 32 <= len(d):
        h = d[i:i+32].view('<u4').copy(); i += 32
        w, ht, mm, np_, l1, l2, sc, ok = map(int, h)
        n = l1 + l2; code = d[i:i+n]; i += (n + 3) & ~3
        px = d[i:i+4*w*ht].view('<u4').reshape(ht, w); i += 4*w*ht
        out.append((w, ht, mm, np_, l1, l2, sc, ok, code, px))
    return out

if __name__ == "__main__":
    print(f"{'file':14} {'blocks':>6} {'w x h max':>10} {'passes':>14} {'mmsb':>7} {'>=14':>5} {'wide':>5} {'bpp':>5} bad")
    for p in sys.argv[1:]:
        r = read(p); n = sum(b[0]*b[1] for b in r)
        ps = [sum(b[3] == k for b in r) for k in (1, 2, 3)]
        mm = [b[2] for b in r]
        # "wide" = blocks whose real magnitudes need the 32-bit path (> 14 magnitude bits)
        wide = sum(int(((b[9] & 0x7fffffff) >> (30 - b[2])).max()) >= 1 << 14 for b in r)
        print(f"{p.split('/')[-1][:-3]:14} {len(r):6} {max(b[0] for b in r):>4}x{max(b[1] for b in r):<5} {str(ps):>14} "
              f"{min(mm):>3}-{max(mm):<3} {sum(m >= 14 for m in mm):5} {wide:5} {8*sum(len(b[8]) for b in r)/n:5.2f} {sum(not b[7] for b in r)}")
