"""Collect the test results in one file for the dashboard.

usage: python analysis/dashboard_data.py [aceh.png]

With aceh.png, written by training/06_before_and_after.ipynb, the map layers of the Aceh page are renewed too.
"""
import csv
import json
import sys
from pathlib import Path
from statistics import mean

ROOT = Path(__file__).parent.parent
RESULTS, OUT = ROOT / "training/results/before_and_after", ROOT / "dashboard/data"
PLACES = {  # name in the table of results: name and day on the page
    "Banda Aceh, 8 May 2020": ("Banda Aceh", "8 May 2020"),
    "Makassar and Maros, 4 January 2023": ("Makassar, Maros", "4 Jan 2023"),
    "South Sulawesi, 17 November 2022": ("South Sulawesi", "17 Nov 2022"),
    "Johor, Malaysia, 15 December 2019": ("Johor, Malaysia", "15 Dec 2019"),
    "Capiz, Philippines, 1 November 2022": ("Capiz, Philippines", "1 Nov 2022"),
    "North-west Sri Lanka, 4 June 2024": ("Sri Lanka", "4 Jun 2024"),
}
HEAD = ["Overlap", "Correct", "Found"]


def rows(name):
    with open(RESULTS / name, newline="") as f:
        return list(csv.DictReader(f))


def average(name, scores):
    return [name, *(round(mean(float(s[k]) for s in scores), 3) for k in ("iou", "precision", "recall"))]


asia = [r for r in rows("test_asia.csv") if r["pixels"] == "all"]
score = {(r["place"], r["map"]): float(r["iou"]) for r in asia}
world = [r for r in rows("test_other_countries.csv") if r["pixel_m"] == "20" and r["water"] == "flood"]
for r in world:
    hit, extra, missed = (int(r[k]) for k in ("hit", "extra", "missed"))
    r.update(precision=hit / (hit + extra), recall=hit / (hit + missed))
found = {(r["country"], r["map"]): round(float(r["iou"]), 3) for r in world}
aceh = json.loads((RESULTS / "aceh.json").read_text())
model = ROOT / "dashboard/model/floodmask-indonesia.onnx"
settings = json.loads((RESULTS / "settings.json").read_text())

data = dict(
    speed=json.loads((ROOT / "benchmarks/speed.json").read_text()),
    live=dict(model=f"model/{model.name}", bytes=model.stat().st_size, runtime="https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/", cut=settings["cut"], limit=settings["vv_limit_db"]),
    v2=dict(
        indonesia=dict(
            title="Closer to the reference than Copernicus in five of six places",
            text="Six floods the model had never seen, tested once after every setting was fixed. Both maps are compared with flood maps by UNOSAT and EOS-RS. What Copernicus marks is almost always right, but it finds only a quarter of the flood. floodmask finds half, with more false alarms. In South Sulawesi and Sri Lanka neither map is good.",
            rows=[dict(name=n, when=day, us=score[p, "floodmask"], other=score[p, "Copernicus"]) for p, (n, day) in PLACES.items()],
            table=dict(head=HEAD, rows=[average(name, [r for r in asia if r["map"] == m]) for name, m in (("floodmask", "floodmask"), ("Copernicus", "Copernicus"), ("Both together", "together"))]),
        ),
        abroad=dict(
            title="Ten floods in ten countries",
            text="None of these floods was used for training. They come from Kuro Siwo, a collection of flood maps drawn by experts. The simple rule marks what is dark now and was brighter before, without any training. floodmask finds more of the flood with about the same share of false alarms.",
            rows=sorted((dict(name=c, us=v, other=found[c, "simple rule"]) for (c, m), v in found.items() if m == "floodmask"), key=lambda r: -r["us"]),
            table=dict(head=HEAD, rows=[average(name, [r for r in world if r["map"] == name.lower()]) for name in ("floodmask", "Simple rule")]),
        ),
        aceh=dict(
            bounds=[97.1, 4.900012634817442, 97.60000228714092, 5.28],
            cut=settings["cut"],
            title="The coast of Aceh after the flood of November 2025",
            text="Drag the divider to compare. The photo from space was taken a day after the radar image. Blue is new water, light blue was water before. This map was made by a network that was trained without Aceh. Copernicus leaves out towns and steep land.",
            bars=[[name, aceh[k]["new"]["iou"]] for name, k in (("floodmask", "floodmask"), ("Copernicus", "Copernicus"), ("Both together", "together"))],
        ),
    ),
)  # fmt: skip
(OUT / "model.json").write_text(json.dumps(data, indent=1))
for which in ("indonesia", "abroad"):
    print(which, *data["v2"][which]["table"]["rows"])

if len(sys.argv) > 1:
    import numpy as np
    from PIL import Image

    path = OUT / "aceh-layers.webp"
    new, old = (np.array(Image.open(p).convert("RGB")) for p in (sys.argv[1], path))
    new[..., 2] |= old[..., 2] & 31  # the first five flags are ground, cloud and the UNOSAT maps
    Image.fromarray(new).save(path, lossless=True, quality=100, method=6)
