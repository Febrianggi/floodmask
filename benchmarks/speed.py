"""Lee filter on one large image: SciPy, Numba and floodmask. pip install floodmask scipy numba"""
import json, os, platform, sys, time

import numba as nb
import numpy as np
from scipy.ndimage import uniform_filter

from floodmask import _core

N, SIZE, LOOKS = 8192, 7, 4.4


def scipy_lee(a):
    a = a.astype("f8")
    m = uniform_filter(a, SIZE)
    v = np.maximum(uniform_filter(a * a, SIZE) - m * m, 0)
    return (m + np.maximum(v - m * m / LOOKS, 0) / (1 + 1 / LOOKS) / np.maximum(v, 1e-20) * (a - m)).astype("f4")


@nb.njit(parallel=True, cache=False)
def numba_lee(a):
    h, w = a.shape
    r, k, B, out = SIZE // 2, SIZE * SIZE, 256, np.empty_like(a)
    for b in nb.prange((h + B - 1) // B):
        s, q, y0 = np.zeros(w), np.zeros(w), b * B
        for d in range(-r, r + 1):
            i = y0 + d
            i = -i - 1 if i < 0 else (2 * h - i - 1 if i >= h else i)
            for x in range(w):
                v = float(a[i, x]); s[x] += v; q[x] += v * v
        for y in range(y0, min(h, y0 + B)):
            if y > y0:
                i, j = y + r, y - r - 1
                i = 2 * h - i - 1 if i >= h else i
                j = -j - 1 if j < 0 else j
                for x in range(w):
                    p, m = float(a[i, x]), float(a[j, x]); s[x] += p - m; q[x] += p * p - m * m
            ss = qq = 0.0
            for d in range(-r, r + 1):
                i = -d - 1 if d < 0 else d
                ss += s[i]; qq += q[i]
            for x in range(w):
                if x > 0:
                    i, j = x + r, x - r - 1
                    i = 2 * w - i - 1 if i >= w else i
                    j = -j - 1 if j < 0 else j
                    ss += s[i] - s[j]; qq += q[i] - q[j]
                m = ss / k; v = max(qq / k - m * m, 0.0)
                out[y, x] = m + max(v - m * m / LOOKS, 0.0) / (1 + 1 / LOOKS) / max(v, 1e-20) * (a[y, x] - m)
    return out


def best_of(f, n=5):
    t = []
    for _ in range(n):
        s = time.perf_counter(); out = f(); t.append(time.perf_counter() - s)
    return min(t), out


a = np.random.default_rng(0).gamma(LOOKS, 0.02 / LOOKS, (N, N)).astype("f4")
s = time.perf_counter(); numba_lee(a[:300, :300]); warm = time.perf_counter() - s
rows = {}
for name, f in [("SciPy", lambda: scipy_lee(a)), ("Numba", lambda: numba_lee(a)), ("floodmask (Rust)", lambda: _core.lee_filter(a, SIZE, LOOKS))]:
    t, out = best_of(f, 3 if name == "SciPy" else 5)
    ref = out if name == "SciPy" else ref
    rows[name] = dict(seconds=round(t, 3), largest_difference=float(np.abs(out - ref).max()))
print(json.dumps(dict(image=f"{N} x {N} pixels, float32", cores=os.cpu_count(), machine=platform.machine(), python=sys.version.split()[0], numba_first_call_seconds=round(warm, 1), results=rows), indent=2))
