"""Run a trained water model that was exported to ONNX."""
from __future__ import annotations

import json

import numpy as np

from . import _image, lee_filter, remove_small


class Model:
    """A water model. Its settings (scaling, filter, cut-off) are stored inside the ONNX file.

    >>> model = Model("floodmask.onnx")          # doctest: +SKIP
    >>> water = model.water(vv_db, vh_db)        # doctest: +SKIP
    """

    def __init__(self, path, providers=("CPUExecutionProvider",)):
        try:
            import onnxruntime as ort
        except ImportError as e:
            raise ImportError("Model needs onnxruntime: pip install onnxruntime") from e
        self._run = ort.InferenceSession(str(path), providers=list(providers))
        meta = self._run.get_modelmeta().custom_metadata_map
        if "floodmask" not in meta:
            raise ValueError(f"{path} is not a floodmask model: its settings are missing")
        self.settings = json.loads(meta["floodmask"])

    def probability(self, vv, vh, tile: int = 512, overlap: int = 64):
        """Probability of water per pixel. NaN where the image has no data."""
        vv, vh = _image(vv, "vv"), _image(vh, "vh")
        if vv.shape != vh.shape:
            raise ValueError(f"vv {vv.shape} and vh {vh.shape} differ in shape")
        if tile % 32 or not 0 <= overlap < tile // 2:
            raise ValueError("tile must be a multiple of 32, and overlap less than half of it")
        s = self.settings
        missing = ~(np.isfinite(vv) & np.isfinite(vh))
        if s["filter"]:
            vv, vh = lee_filter(vv, s["filter"]), lee_filter(vh, s["filter"])
        x = np.stack([vv, vh, vv - vh])
        x = (x - np.array(s["mean"], "f4")[:, None, None]) / np.array(s["std"], "f4")[:, None, None]
        x = np.where(missing, 0, np.clip(x, -6, 6)).astype("f4")

        h, w = vv.shape
        ph, pw = max(tile - h, 0), max(tile - w, 0)
        x = np.pad(x, ((0, 0), (0, ph), (0, pw)))  # zero is the mean of the training images
        ramp = np.minimum(np.arange(1, tile + 1), np.arange(tile, 0, -1)).clip(max=max(overlap, 1)).astype("f4")
        weight = ramp[:, None] * ramp[None, :]
        total, seen = np.zeros(x.shape[1:], "f4"), np.zeros(x.shape[1:], "f4")
        for i in _starts(x.shape[1], tile, tile - overlap):
            for j in _starts(x.shape[2], tile, tile - overlap):
                win = np.s_[i : i + tile, j : j + tile]
                p = self._run.run(None, {"image": x[(slice(None), *win)][None]})[0][0]
                total[win] += p * weight
                seen[win] += weight
        p = (total / seen)[:h, :w]
        p[missing] = np.nan
        return p

    def water(self, vv, vh, cut: float | None = None, min_pixels: int | None = None):
        """Water mask with the cut-off and patch size that were chosen on floods left out of training."""
        p = self.probability(vv, vh)
        with np.errstate(invalid="ignore"):
            mask = p > (self.settings["cut"] if cut is None else cut)
        n = self.settings.get("min_pixels", 0) if min_pixels is None else min_pixels
        return remove_small(mask, n) if n else mask


def _starts(n, tile, step):
    s = list(range(0, n - tile + 1, step))
    return s if s[-1] == n - tile else [*s, n - tile]
