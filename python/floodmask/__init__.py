"""Water maps from Sentinel-1 radar images.

Images are 2-D arrays of backscatter in dB (Sentinel-1 GRD, sigma nought). Missing pixels are NaN.
"""
from __future__ import annotations

import numpy as np

from . import _core

__version__ = "0.2.0"
__all__ = ["lee_filter", "otsu_threshold", "otsu_water", "remove_small", "area_km2", "Model", "ChangeModel"]

LOOKS = 4.4  # equivalent number of looks, Sentinel-1 IW GRD high resolution


def _image(a, name="image"):
    a = np.ascontiguousarray(a, dtype=np.float32)
    if a.ndim != 2:
        raise ValueError(f"{name} must be a 2-D array, got shape {a.shape}")
    return a


def lee_filter(db, size: int = 7, looks: float = LOOKS):
    """Reduce radar speckle. Works on linear power, takes and returns dB."""
    power = np.power(10.0, _image(db) / 10.0, dtype=np.float32)
    return 10.0 * np.log10(np.maximum(_core.lee_filter(power, size, looks), 1e-10))


def otsu_threshold(db):
    """Value that best splits the image in a dark and a bright group. None if it has no spread."""
    return _core.otsu_threshold(_image(db))


def otsu_water(db):
    """Dark pixels below the Otsu threshold.

    Otsu always finds two groups, also in an image without water. Use it as a baseline only.
    """
    db = _image(db)
    t = _core.otsu_threshold(db)
    return np.zeros(db.shape, bool) if t is None else db < t


def remove_small(mask, min_pixels: int = 50):
    """Drop patches of water with fewer than min_pixels connected pixels (up, down, left, right)."""
    mask = np.ascontiguousarray(mask, dtype=bool)
    if mask.ndim != 2:
        raise ValueError(f"mask must be a 2-D array, got shape {mask.shape}")
    return _core.remove_small(mask, min_pixels)


def area_km2(mask, pixel_m: float = 10.0) -> float:
    """Area of the water pixels, for square pixels with a side of pixel_m metres."""
    return float(np.count_nonzero(mask)) * pixel_m**2 / 1e6


def __getattr__(name):
    if name == "Model":  # needs onnxruntime, so load it only when asked for
        from ._model import Model

        return Model
    if name == "ChangeModel":
        from ._change import ChangeModel

        return ChangeModel
    raise AttributeError(f"module 'floodmask' has no attribute {name!r}")
