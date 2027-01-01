"""Collect the test results in one file for the dashboard: python analysis/dashboard_data.py"""
import csv
import json
from pathlib import Path

ROOT = Path(__file__).parent.parent
TUNING, FINAL = ROOT / "training/results/tuning", ROOT / "training/results/final"
METHODS = {"U-Net": "U-Net", "Logistic regression": "Logistic regression", "Authors' Otsu": "Otsu, by the data authors"}


def rows(path):
    with open(path, newline="") as f:
        return [{k: _number(v) for k, v in r.items()} for r in csv.DictReader(f)]


def _number(v):
    try:
        return float(v)
    except ValueError:
        return v


def scores(r):
    return [r[k] for k in ("chip_iou", "pixel_iou", "precision", "recall")]


settings, final = json.loads((TUNING / "final_settings.json").read_text()), json.loads((FINAL / "final.json").read_text())
floods, unseen, test = rows(TUNING / "per_flood.csv"), rows(TUNING / "unseen.csv"), rows(FINAL / "test_results.csv")
part = {p: {r["method"]: r for r in test if r["part"] == p} for p in ("test", "bolivia")}
data = dict(
    seeds=len(final["frozen"]["seeds"]),
    trials=settings["trials"],
    train_chips=251,
    train_floods=len(floods),
    difference=dict(unseen=[settings["diff"], *settings["ci"]], **final["difference"]),
    unseen=dict(per_flood=[dict(event=r["event"], chips=int(r["chips"]), logistic=r["logistic"], unet=r["unet"]) for r in floods], table=[[METHODS[r["method"]], *scores(r)] for r in unseen]),
    test=dict(
        groups=[dict(name=n, chips=int(p["U-Net"]["chips"]), logistic=p["Logistic regression"]["chip_iou"], unet=p["U-Net"]["chip_iou"], low=p["U-Net"]["low"], high=p["U-Net"]["high"]) for n, p in (("Test, same floods", part["test"]), ("Bolivia, new flood", part["bolivia"]))],
        table=[[METHODS[m], *scores(part["test"][m])] for m in METHODS],
        bolivia=[[METHODS[m], *scores(part["bolivia"][m])] for m in METHODS],
    ),
    speed=json.loads((ROOT / "benchmarks/speed.json").read_text()),
)  # fmt: skip
(ROOT / "dashboard/data/model.json").write_text(json.dumps(data, indent=1))
print("floods:", len(floods), "| test:", {k: round(v["U-Net"]["chip_iou"], 3) for k, v in part.items()})
