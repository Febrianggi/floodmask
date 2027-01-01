import numpy as np
import pytest
from scipy.ndimage import label, uniform_filter
from skimage.filters import threshold_otsu

import floodmask as fm

rng = np.random.default_rng(0)


def scene(h=600, w=350, holes=True):
    """Bright land, dark water, speckle, some missing pixels."""
    y, x = np.mgrid[:h, :w]
    water = (y - h / 2) ** 2 + (x - w / 2) ** 2 < (min(h, w) / 3) ** 2
    db = np.where(water, -22.0, -12.0) + 10 * np.log10(rng.gamma(4.4, 1 / 4.4, (h, w)))
    if holes:
        db[:20, :30] = np.nan
        db[rng.random((h, w)) < 0.01] = np.nan
    return db.astype("f4"), water


def slow_lee(db, size, looks=fm.LOOKS):
    """The same filter written with SciPy, as used in training."""
    ok = np.isfinite(db)
    p = np.where(ok, 10 ** (np.where(ok, db, 0) / 10.0), 0.0)
    n = np.maximum(uniform_filter(ok.astype("f8"), size), 1e-9)
    mean = uniform_filter(p, size) / n
    var = np.maximum(uniform_filter(p * p, size) / n - mean**2, 0)
    out = mean + np.maximum(var - mean**2 / looks, 0) / (1 + 1 / looks) / np.maximum(var, 1e-20) * (p - mean)
    return np.where(ok, 10 * np.log10(np.maximum(out, 1e-10)), np.nan)


@pytest.mark.parametrize("size", [3, 5, 7])
@pytest.mark.parametrize("shape", [(600, 350), (257, 40), (5, 9)])
def test_lee_equals_scipy(size, shape):
    db, _ = scene(*shape, holes=min(shape) > 30)
    np.testing.assert_allclose(fm.lee_filter(db, size), slow_lee(db, size), atol=2e-3)


def test_lee_reduces_speckle_and_keeps_the_level():
    db, water = scene(holes=False)
    f = fm.lee_filter(db, 7)
    land = ~water
    assert f[land].std() < 0.5 * db[land].std()
    power = lambda v: (10 ** (v / 10)).mean()
    assert power(f[land]) == pytest.approx(power(db[land]), rel=0.03)


def test_otsu_close_to_scikit_image():
    db, _ = scene()
    v = db[np.isfinite(db)]
    ref = threshold_otsu(np.clip(v, *np.percentile(v, [0.5, 99.5])))
    assert fm.otsu_threshold(db) == pytest.approx(ref, abs=0.15)


def test_otsu_water_finds_the_lake():
    db, water = scene()
    m = fm.otsu_water(fm.lee_filter(db))
    ok = np.isfinite(db)
    assert (m & water & ok).sum() / ((m | water) & ok).sum() > 0.95
    assert not m[~ok].any()


def test_no_spread_and_no_data():
    assert not fm.otsu_water(np.full((9, 9), -10.0)).any()
    assert fm.otsu_threshold(np.full((9, 9), np.nan)) is None
    assert np.isnan(fm.lee_filter(np.full((9, 9), np.nan))).all()
    assert fm.lee_filter(np.empty((0, 4))).shape == (0, 4)


def test_remove_small_equals_scipy():
    m = rng.random((300, 280)) < 0.45
    lab, _ = label(m)
    keep = np.bincount(lab.ravel()) >= 12
    keep[0] = False
    np.testing.assert_array_equal(fm.remove_small(m, 12), keep[lab])


def test_input_is_not_changed_and_views_work():
    db, _ = scene(80, 60, holes=False)
    before = db.copy()
    a = fm.lee_filter(db.T[::2])
    np.testing.assert_array_equal(db, before)
    np.testing.assert_allclose(a, fm.lee_filter(db.T[::2].copy()))


def test_wrong_input():
    with pytest.raises(ValueError, match="odd"):
        fm.lee_filter(np.zeros((8, 8)), 4)
    with pytest.raises(ValueError, match="2-D"):
        fm.lee_filter(np.zeros(8))
    with pytest.raises(ValueError, match="2-D"):
        fm.remove_small(np.zeros((2, 2, 2), bool))


def test_area():
    assert fm.area_km2(np.ones((100, 100), bool)) == pytest.approx(1.0)
