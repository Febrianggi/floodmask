"""From radar images to the maps and numbers on the dashboard.

usage: python analysis/sumatra.py MODEL.onnx IMAGES_DIR OUT_DIR

IMAGES_DIR holds the files written by training/05_sumatra_images.ipynb and the unpacked UNOSAT
shapefiles. The model file carries the frozen settings; nothing is tuned here.
"""
import json
import sys
from pathlib import Path

import geopandas as gpd
import numpy as np
from PIL import Image
from rasterio.features import rasterize
from rasterio.transform import from_origin

import floodmask as fm

STEP = 8.983152841195215e-05  # degrees, 10 m
CUTS = [round(c, 2) for c in np.arange(0.05, 0.96, 0.05)]
LAND = {10: "Trees", 20: "Shrubs", 30: "Grass", 40: "Farmland", 50: "Buildings", 60: "Bare ground", 80: "Open water", 90: "Wetland", 95: "Mangrove"}


def read(path):
    a = np.load(path)["a"].astype("f4")
    a[a == -32768] = np.nan
    return a / 100


def probability(model, images, name):
    f = images / f"{name}_{model.settings['tag']}.npz"
    if f.exists():
        return np.load(f)["p"]
    p = model.probability(*read(images / f"{name}.npz"))
    np.savez_compressed(f, p=p.astype("f2"))
    return p


def water(p, cut, n):
    with np.errstate(invalid="ignore"):
        return fm.remove_small(p > cut, n) if n else p > cut


def compare(found, truth, ok, km2):
    """Areas in km2: found by both, only by the model, only in the reference."""
    both, extra, missed = (float((m & ok).sum(1) @ km2) for m in (found & truth, found & ~truth, truth & ~found))
    return dict(both=both, extra=extra, missed=missed, iou=both / (both + extra + missed), precision=both / max(both + extra, 1e-9), recall=both / max(both + missed, 1e-9))


def row_area(meta):
    """Area of one pixel per image row, in km2. Pixels get narrower away from the equator."""
    lat = np.radians(meta["y"] - (np.arange(meta["height"]) + 0.5) * STEP)
    return (STEP * 110.574) * (STEP * 111.320 * np.cos(lat))


def small(a, k=2):
    h, w = a.shape[0] // k * k, a.shape[1] // k * k
    return a[:h, :w].reshape(h // k, k, w // k, k, *a.shape[2:])


def grey(vh, path):
    p = 10 ** (np.nan_to_num(vh, nan=-60) / 10)
    db = 10 * np.log10(small(p).mean((1, 3)) + 1e-9)
    g = np.clip((db + 26) / 15, 0, 1) ** 0.9 * 235 + 10
    g[small(np.isnan(vh)).mean((1, 3)) > 0.5] = 0
    Image.fromarray(g.astype("u1")).save(path, quality=62, method=6)


def layers(path, **planes):
    """Pack maps into one lossless image: red and green are probabilities, blue is a set of flags."""
    Image.fromarray(np.stack([planes["red"], planes["green"], planes["blue"]], -1).astype("u1")).save(path, lossless=True, quality=100, method=6)


def half(m):
    return small(m.astype("u1")).mean((1, 3)) >= 0.5


def percent(p):
    """Probability in steps of 5%, 1 to 21; 0 is missing. Few levels keep the file small."""
    q = small(np.nan_to_num(p, nan=0).astype("f4")).mean((1, 3))
    return np.where(small(np.isnan(p)).mean((1, 3)) > 0.5, 0, np.floor(q * 20 + 1e-6) + 1).clip(0, 20)


def aceh(model, images, out):
    meta = json.loads((images / "aceh_after.json").read_text())
    shape, km2 = (meta["height"], meta["width"]), row_area(meta)
    grid = from_origin(meta["x"], meta["y"], STEP, STEP)
    box = (meta["x"], meta["y"] - shape[0] * STEP, meta["x"] + shape[1] * STEP, meta["y"])

    def unosat(name):
        d = gpd.read_file(next(images.rglob(f"{name}.shp")), bbox=box)
        return rasterize(d.geometry, out_shape=shape, transform=grid, dtype="u1").astype(bool)

    photo, radar = unosat("ST2_20251129_FloodExtent_AcehProvince"), unosat("S1_20251128_FloodExtent_AcehProvince_SumateraProvince")
    area = unosat("S1_20251128_AnalysisExtent_AcehProvince_SumateraProvince")
    often, slope, cover = np.load(images / "aceh_ground.npz")["a"]
    s2 = np.load(images / "aceh_s2.npz")["a"]
    cloud = np.isin(s2[5], [0, 1, 3, 8, 9, 10])
    before, after = probability(model, images, "aceh_before"), probability(model, images, "aceh_after")
    seen = np.isfinite(after) & np.isfinite(before)
    land = seen & area & (often < 80)
    clear = land & ~cloud
    s = model.settings
    vh0, vh1 = read(images / "aceh_before.npz")[1], read(images / "aceh_after.npz")[1]
    dark0, dark1 = fm.otsu_water(fm.lee_filter(vh0)), fm.otsu_water(fm.lee_filter(vh1))

    rows = []
    for c in CUTS:
        a, b = water(after, c, s["min_pixels"]), water(before, c, s["min_pixels"])
        rows.append(dict(cut=c, photo=compare(a, photo, clear, km2), radar=compare(a & ~b, radar, land, km2), water=float((a & land).sum(1) @ km2), new=float((a & ~b & land).sum(1) @ km2)))
    a, b = water(after, s["cut"], s["min_pixels"]), water(before, s["cut"], s["min_pixels"])
    new = a & ~b
    result = dict(
        site="aceh", before="2025-11-04", after=meta["day"], photo="2025-11-29", bounds=box, cut=s["cut"], cuts=rows,
        frozen=dict(photo=compare(a, photo, clear, km2), radar=compare(new, radar, land, km2), water=float((a & land).sum(1) @ km2), before=float((b & land).sum(1) @ km2), new=float((new & land).sum(1) @ km2)),
        otsu=dict(photo=compare(dark1, photo, clear, km2), radar=compare(dark1 & ~dark0, radar, land, km2)),
        yardstick=compare(radar, photo, clear, km2), land_km2=float(land.sum(1) @ km2), clear_km2=float(clear.sum(1) @ km2),
        cover=[dict(name=n, new=float((new & land & (cover == k)).sum(1) @ km2), photo=float((photo & clear & (cover == k)).sum(1) @ km2), recall=compare(a, photo, clear & (cover == k), km2)["recall"], extra=compare(a, photo, clear & (cover == k), km2)["extra"]) for k, n in LAND.items() if (photo & clear & (cover == k)).sum() > 1e4],
        steep_share=float((new & land & (slope >= 10)).sum() / max((new & land).sum(), 1)),
    )  # fmt: skip
    grey(vh0, out / "aceh-before.webp")
    grey(vh1, out / "aceh-flood.webp")
    rgb = np.clip((s2[[2, 1, 0]].astype("f4") - 250) / 2700, 0, 1) ** 0.8
    Image.fromarray((small(rgb.transpose(1, 2, 0)).mean((1, 3)) * 255).astype("u1")).save(out / "aceh-photo.webp", quality=66, method=6)
    flags = 1 * half(often >= 80) + 2 * half(photo) + 4 * half(radar) + 8 * half(cloud) + 16 * half(land)
    layers(out / "aceh-layers.webp", red=percent(after), green=percent(before), blue=flags)
    return result


def batanghari(model, images, out):
    result = dict(site="batanghari", images={})
    often, _, cover = np.load(images / "batanghari_ground.npz")["a"]
    s, prob = model.settings, {}
    for tag in ("dry", "early", "newest"):
        meta = json.loads((images / f"batanghari_{tag}.json").read_text())
        km2 = row_area(meta)
        prob[tag] = probability(model, images, f"batanghari_{tag}")
        m = water(prob[tag], s["cut"], s["min_pixels"])
        result["images"][tag] = dict(day=meta["day"], water=float(m.sum(1) @ km2), beyond_river=float((m & (often < 80)).sum(1) @ km2), orbit=meta["orbit"])
        grey(read(images / f"batanghari_{tag}.npz")[1], out / f"batanghari-{tag}.webp")
    result["bounds"] = [meta["x"], meta["y"] - meta["height"] * STEP, meta["x"] + meta["width"] * STEP, meta["y"]]
    layers(out / "batanghari-layers.webp", red=percent(prob["newest"]), green=percent(prob["dry"]), blue=1 * half(often >= 80) + 16 * half(np.isfinite(prob["newest"])))
    return result


if __name__ == "__main__":
    model_file, images, out = (Path(a) for a in sys.argv[1:4])
    out.mkdir(parents=True, exist_ok=True)
    model = fm.Model(model_file)
    model.settings["tag"] = model_file.stem
    results = dict(aceh=aceh(model, images, out), batanghari=batanghari(model, images, out), settings={k: v for k, v in model.settings.items() if k != "tag"})
    (out / "sumatra.json").write_text(json.dumps(results, indent=1))
    f = results["aceh"]["frozen"]
    print(json.dumps(dict(photo=f["photo"], radar=f["radar"], otsu=results["aceh"]["otsu"], yardstick=results["aceh"]["yardstick"]["iou"], new=f["new"], batanghari=results["batanghari"]["images"]), indent=1))
