"""Run the model that compares a radar image with older ones, the same model that the dashboard runs in the browser."""
from __future__ import annotations

import json

import numpy as np

from . import _image
from ._model import _starts

LOW, STEP = -35.0, 0.17  # training images are stored in levels of 0.17 dB, 0 is missing


class ChangeModel:
    """Flood water and normal water, from one image and one to three older images of the same place and orbit.

    Made for pixels of 20 to 80 m, gamma nought (Sentinel-1 RTC).

    >>> model = ChangeModel("dashboard/model/floodmask-indonesia.onnx")     # doctest: +SKIP
    >>> flood, normal = model.map((vv, vh), [(vv1, vh1), (vv2, vh2)])       # doctest: +SKIP
    """

    def __init__(self, path, providers=("CPUExecutionProvider",)):
        try:
            import onnxruntime as ort
        except ImportError as e:
            raise ImportError("ChangeModel needs onnxruntime: pip install onnxruntime") from e
        self._run = ort.InferenceSession(str(path), providers=list(providers))
        meta = self._run.get_modelmeta().custom_metadata_map
        if "floodmask-change" not in meta:
            raise ValueError(f"{path} is not a floodmask change model: its settings are missing")
        self.settings = json.loads(meta["floodmask-change"])
        self._size = self._run.get_inputs()[0].shape[-1]

    def probability(self, now, before, overlap: int | None = None):
        """Probability of flood and of any water, as an array of shape (2, height, width). NaN where data are missing."""
        now = [_image(a, "now") for a in now]
        before = [[_image(a, "before") for a in pair] for pair in before]
        if not 1 <= len(before) <= 3:
            raise ValueError(f"before must hold one to three older images, got {len(before)}")
        if len({a.shape for a in now} | {a.shape for pair in before for a in pair}) != 1:
            raise ValueError("all images must have the same shape")
        if len(before) == 2:
            older = before
        else:  # the middle value, so that an earlier flood in one image does not count as normal
            stack = np.stack([np.stack(pair) for pair in before])
            with np.errstate(all="ignore"):
                older = [np.nanmedian(stack, 0) if len(before) == 3 else stack[0]] * 2
        x = np.stack([*now, *older[0], *older[1]])
        x = np.where(np.isfinite(x), np.clip(np.rint((x - LOW) / STEP) + 1, 1, 255), 0).astype("f4")

        n, (h, w) = self._size, now[0].shape
        overlap = min(48, n // 4) if overlap is None else overlap
        if not 0 <= overlap < n // 2:
            raise ValueError(f"overlap must be less than half of {n}")
        pad = overlap + n
        big = np.pad(x, ((0, 0), (overlap, pad), (overlap, pad)))
        ramp = np.minimum(np.arange(1, n + 1), np.arange(n, 0, -1)).clip(max=max(overlap, 1)).astype("f4")
        weight = ramp[:, None] * ramp[None, :]
        total, seen = np.zeros((2, *big.shape[1:]), "f4"), np.zeros(big.shape[1:], "f4")
        for i in _starts(h + 2 * overlap + n, n, n - 2 * overlap):
            for j in _starts(w + 2 * overlap + n, n, n - 2 * overlap):
                win = np.s_[i : i + n, j : j + n]
                total[(slice(None), *win)] += self._run.run(None, {"levels": big[(slice(None), *win)][None]})[0][0] * weight
                seen[win] += weight
        p = (total / seen)[:, overlap : overlap + h, overlap : overlap + w]
        p[:, x[0] == 0] = np.nan
        return p

    def map(self, now, before, pixel: float = 20.0):
        """Masks of flood water and of water that was there before, with the cut-offs fixed before the final test.

        Flood water must be likely for the network and dark in itself: VV below the limit, averaged over about 60 m.
        """
        flood, water = self.probability(now, before)
        a, b = self.settings["cut"]
        limit = self.settings.get("limit")
        if limit is not None:
            bright = ~(_mean(np.asarray(now[0], "f4"), 3 if pixel < 30 else 1) < limit)
            water = np.where(bright, water - flood, water)
            flood = np.where(bright, 0, flood)
        with np.errstate(invalid="ignore"):
            flood = flood > a
            return flood, (water > b) & ~flood


def _mean(db, size):
    """Mean backscatter of size by size pixels, averaged as power, in dB. Missing pixels are left out."""
    v = np.where(np.isfinite(db), 10 ** (db / 10), 0).astype("f8")
    n = np.isfinite(db).astype("f8")
    r = size // 2
    h, w = db.shape

    def add(x):
        x = np.pad(x, r)
        return sum(x[i : i + h, j : j + w] for i in range(size) for j in range(size))

    with np.errstate(all="ignore"):
        return 10 * np.log10(add(v) / add(n))
