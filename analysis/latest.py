"""Flooded area per regency over the last 12 days, as Copernicus reports it. Writes dashboard/data/latest.json.

Run by the dashboard workflow once a day. Needs only Pillow.
"""
import datetime as dt
import io
import json
import math
import sys
import time
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from PIL import Image, ImageChops, ImageDraw

DATA = Path(__file__).resolve().parents[1] / "dashboard" / "data"
WMS = "https://geoserver.gfm.eodc.eu/geoserver/gfm/wms"


def polygons(packed):
    """Borders are stored as steps of 0.0001 degree from point to point."""
    for rings in packed:
        out = []
        for r in rings:
            x = y = 0
            ring = []
            for i in range(0, len(r), 2):
                x += r[i]
                y += r[i + 1]
                ring.append((x / 1e4, y / 1e4))
            out.append(ring)
        yield out


def get(layer, when, box, w, h):
    query = dict(service="WMS", version="1.1.1", request="GetMap", layers=layer, styles="", srs="EPSG:4326", bbox=",".join(map(str, box)), width=w, height=h, format="image/png", transparent="true", time=when)
    for wait in (2, 5, 15, 30):
        try:
            with urllib.request.urlopen(f"{WMS}?{urllib.parse.urlencode(query)}", timeout=120) as r:
                if "image" in r.headers["content-type"]:
                    return Image.open(io.BytesIO(r.read())).convert("RGBA").getchannel("A").point(lambda v: 255 * (v > 127))
        except OSError as error:
            print(layer, box, error, file=sys.stderr)
        time.sleep(wait)
    raise RuntimeError(f"no answer for {box}")


def flooded(job):
    code, packed, when = job
    shape = list(polygons(packed))
    xs = [p[0] for q in shape for p in q[0]]
    ys = [p[1] for q in shape for p in q[0]]
    w0, s0, e0, n0 = min(xs), min(ys), max(xs), max(ys)
    w = round(min(1400, max(300, (e0 - w0) * 111320 / 20)))
    h = max(1, round(w * (n0 - s0) / (e0 - w0)))
    mask = Image.new("L", (w, h))
    draw = ImageDraw.Draw(mask)
    for rings in shape:
        for k, ring in enumerate(rings):
            draw.polygon([((x - w0) / (e0 - w0) * w, (n0 - y) / (n0 - s0) * h) for x, y in ring], fill=0 if k else 255)
    wet = ImageChops.multiply(mask, get("observed_flood_extent", when, (w0, s0, e0, n0), w, h)).histogram()[255]
    cell = (e0 - w0) * (n0 - s0) * 111.32 * 110.57 * math.cos(math.radians((s0 + n0) / 2)) / (w * h)
    return code, round(wet * cell, 2)


def main():
    end = dt.datetime.now(dt.timezone.utc).date()
    start = end - dt.timedelta(days=11)
    jobs = [(code, packed, f"{start}/{end}") for f in sorted((DATA / "places").glob("[0-9][0-9].json")) for code, packed in json.loads(f.read_text())["regencies"].items()]
    with ThreadPoolExecutor(4) as pool:
        areas = dict(pool.map(flooded, jobs))
    (DATA / "latest.json").write_text(json.dumps({"from": str(start), "to": str(end), "regencies": {c: [v] for c, v in areas.items()}}, separators=(",", ":")))
    top = sorted(areas.items(), key=lambda a: -a[1])[:10]
    print(len(areas), "regencies,", round(sum(areas.values())), "km2 in total; most:", top)


if __name__ == "__main__":
    main()
