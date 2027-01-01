# Flood Maps of Indonesia from the Newest Radar Image, Checked against Copernicus

[Open the map](https://febrianggi.github.io/floodmask/)

Clouds hide most floods from normal satellite photos. Radar sees through them, day and night. Choose any of the 38 provinces, 514 regencies and cities or 7,285 districts of Indonesia, and the map shows when the satellite last passed, where Copernicus reports flood, and where the model of this project finds it. The model runs in your own browser on the newest free image.

![The map of Indonesia with flooded area per regency](docs/map-indonesia.webp)

## Key findings

Scores are IoU: the overlap between two maps divided by everything marked in either one. 1 is the same map, 0 is no overlap. All scores are for **new** flood water, without rivers and lakes that are always there.

1. **Closer to the reference than Copernicus in five of six places.** The six floods were kept closed until every setting was fixed, and then scored once. The average is 0.39 for this model and 0.23 for Copernicus.

   | Place | This model | Copernicus | Both together |
   |---|---|---|---|
   | Banda Aceh, 8 May 2020 | 0.485 | 0.378 | 0.526 |
   | Makassar and Maros, 4 January 2023 | 0.382 | 0.154 | 0.394 |
   | South Sulawesi, 17 November 2022 | 0.179 | 0.123 | 0.182 |
   | Johor, Malaysia, 15 December 2019 | 0.679 | 0.290 | 0.682 |
   | Capiz, Philippines, 1 November 2022 | 0.411 | 0.429 | 0.429 |
   | North-west Sri Lanka, 4 June 2024 | 0.210 | 0.028 | 0.213 |
   | **Average** | **0.391** | **0.234** | **0.404** |

2. **The two maps fail in different ways.** 91% of what Copernicus marks is right, but it finds 24% of the flood. This model finds 53%, and 61% of its marks are right. So the dashboard shows both together and lets you see who found what.
3. **The result does not depend on luck in training.** Two more trainings with other random numbers score 0.379 on average.
4. **It also works abroad.** On ten floods in ten other countries it scores 0.65 at 20 m, against 0.57 for a simple rule that marks what became dark. The Copernicus team measured 0.56 for its own map on the same collection, but not on exactly these images.
5. **The first version lost to Copernicus in Indonesia.** In Demak and Jakarta it scored 0.29 to 0.54, Copernicus 0.31 to 0.67. Land looks about 2.2 dB brighter in the images that the browser reads than in the training images, and the model had learned the wrong darkness. Training with changed brightness and with 12 flood maps of tropical Asia fixed this. Those places were then used for development, so their new scores (0.50 to 0.70) are not a test.
6. **The level is still moderate.** In South Sulawesi and Sri Lanka neither map is good.

**What this means for decisions.** The maps can show where to look first. They cannot decide who receives aid or that a place is safe. Use both maps next to each other, and check on the ground.

## How to use the dashboard

Every page fits on one screen, on a laptop and on a phone.

| Page | What it shows | What to do |
|---|---|---|
| **Map** | All of Indonesia, coloured by the flooded area that Copernicus reported in the last 12 days | Click a place, search for it in **Find a place**, or press **My place**. In a regency or district, press **Map the flood in this image**. It takes about 10 to 40 seconds |
| **Aceh 2025** | One large flood, seen by both maps | Drag the divider, or use the arrow keys. **Check** colours a map: blue is right, orange is missed, yellow is not in the UNOSAT map |
| **Accuracy** | Both maps against reference flood maps | Switch between **Indonesia and Asia** and **10 other countries** |
| **How it works** | Radar, comparing, marking, and how Copernicus does it | Go through the four steps |
| **Package** | The Python package and its speed | **Copy code** copies the example |

On the map, **Images up to** looks back in time: choose a date and the map uses the newest image before it. **Show** switches between the flood found here, the flood reported by Copernicus, both maps compared, and the radar images. The address in the browser keeps the place and the date, so it can be shared.

![The flood in Demak on 19 March 2024: blue was found by both maps, light blue only by this model, orange only by Copernicus](docs/map-place.webp)

Demak is one of the places the final model was trained with, so this picture shows the page, not the accuracy.

## Method

**Where the images come from.** Sentinel-1 radar, corrected for terrain, from the [Microsoft Planetary Computer](https://planetarycomputer.microsoft.com/dataset/sentinel-1-rtc), free and without an account. Most places in Indonesia are seen every 6 to 12 days, usually available about a day later. So the map is as new as the last satellite pass, not live.

**How a map is made.** The browser takes the newest image and up to three images from the same satellite path that are at least 30 days older. The older ones are joined by their middle value, so one earlier flood does not count as normal. A network then gives every pixel a probability of flood and of any water. A pixel is marked as flood when the network gives more than 20% **and** the spot itself is dark: VV below -13 dB, averaged over about 60 m. The network knows the past and finds the place, the darkness draws the edge.

**How Copernicus does it.** The [Global Flood Monitoring](https://global-flood.emergency.copernicus.eu/technical-information/glofas-gfm/) service uses only the VV channel and three rules: one image with a threshold, change against the image before, and change against years of history. Flood is where at least two agree. Towns, dense forest, steep slopes and other places where radar is unreliable are left out.

**Training.**
- Data: [Kuro Siwo](https://github.com/Orion-AI-Lab/KuroSiwo), 43 floods in 31 countries, drawn by experts, each with one image during and two before the flood. 33 floods are for training and development, 10 for the test. None is in Indonesia. Added to that are 12 flood maps by UNOSAT from eight places in Indonesia, Vietnam, Thailand and Laos, with radar images from the same source as the dashboard.
- Model: a U-Net with a ResNet-18 encoder, 14 million weights. It sees three images in VV and VH and their change.
- Floods are never split. During development a model is always scored on floods and places it did not see. Every flood counts the same, so two very large floods cannot decide the result.
- Tuning: 20 Optuna trials on four groups of floods. The largest gains came from adding older images (0.49 to 0.60) and longer training, not from fine tuning. Averaging two networks gained at most 0.006, so the dashboard uses one.
- During training the images are made brighter, darker and noisier at random, so the model does not depend on how one provider prepares them.
- On the 12 Asian maps the network alone scores 0.49, darkness alone 0.54, both together 0.59. When the limits are chosen without the place that is scored, it is still 0.59, so the choice is not luck. In the closed test the darkness limit made no difference (0.391 with, 0.395 without). On the ten floods abroad it costs some (0.65 with, 0.69 without), because those images are prepared differently.
- One model reads pixels of 20, 40 and 80 metres, because a large regency is read with larger pixels.

**Rules fixed before the final test.** Settings, cut-offs, test places, and which of three trainings is published were written down before each closed test, and each was run once. The ten floods abroad were opened a second time for the final model. Nothing was chosen with them. Permanent water (at least 80% of the time, JRC) is left out.

The notebooks are in [`training`](training), in order, with their result tables in [`training/results`](training/results). Notebooks 01 to 05 are version 1, which looks at one image only.

## Python package

```python
import floodmask as fm

# dB, same grid: the newest image and up to three older ones, each as (VV, VH)
model = fm.ChangeModel("dashboard/model/floodmask-indonesia.onnx")
flood, normal_water = model.map((vv, vh), [(vv1, vh1), (vv2, vh2), (vv3, vh3)])
fm.area_km2(flood, pixel_m=20)

clean = fm.lee_filter(vv)           # less speckle
water = fm.otsu_water(vh)           # quick mask without a model
```

The pixel loops (speckle filter, Otsu threshold, removal of small patches) are written in Rust with [PyO3](https://pyo3.rs). The filter is 41 times faster than SciPy and as fast as Numba, without a compiler or warm-up. The networks run in ONNX Runtime.

## Run it locally

**Dashboard**, no installation needed, but an internet connection is:

```bash
python -m http.server 8000 --directory dashboard
```

Then open http://localhost:8000. To refresh the flooded area per regency: `pip install pillow`, then `python analysis/latest.py` (about 2 minutes). On GitHub this runs twice a day.

**Package**, needs [Rust](https://rustup.rs) and Python 3.10 or newer:

```bash
pip install ".[model,test]" onnx
python -m pytest
cargo test
python benchmarks/speed.py          # also needs: pip install numba scipy
```

**Training**: run `training/06_before_and_after.ipynb` on a GPU, for example an L4 in Google Colab. Reading the data takes about 20 minutes, everything about 6 hours.

## Limits

- The model misses about half of the flood and about four in ten of its marks are wrong, on average over the six test places. A number of square kilometres is an indication, not a measurement.
- Six places are few. Another flood can score better or worse than all of them.
- Part of the agreement comes from the method: UNOSAT maps are often made with a darkness limit too, and the EOS-RS maps are made automatically.
- The satellite passes every few days. A flood that comes and goes between two passes is not seen.
- Radar misses water between houses and under trees. No blue does not mean no water.
- New water is not always damage. Rice fields are also flooded on purpose for planting, and the map cannot tell the difference.
- The reference maps are also made from radar. The scores in Asia measure agreement between maps, not truth on the ground.
- The maps do not show depth, damage or what happens next.
- Borders are simplified and can be off by a few hundred metres.
- The dashboard depends on free services of Microsoft, Copernicus and OpenStreetMap. When one is down, the page says so.

## Sources and licences

- Code: [MIT](LICENSE). The model file is shared under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). It is trained on [Kuro Siwo](https://arxiv.org/abs/2311.12056) by Bountos et al., 2024 (CC BY 4.0), and on flood maps by UNOSAT (CC BY-SA).
- Radar and photos: contains modified Copernicus Sentinel data 2015 to 2027. Terrain correction: Microsoft Planetary Computer and Catalyst.
- Flood layer: Copernicus Emergency Management Service, Global Flood Monitoring.
- Reference maps: [UNOSAT](https://unosat.org), CC BY-SA, for Indonesia, Malaysia, the Philippines, Sri Lanka, Vietnam, Thailand and Laos, and [EOS-RS](https://data.humdata.org/dataset/e8d0c9c0-6b80-4a8b-aa34-1df39e9a1aab) flood proxy maps, CC BY, for Banda Aceh, Makassar and South Sulawesi. The Aceh layers in `dashboard/data` carry the UNOSAT licence. The notebook lists every file.
- Borders: [wilayah_boundaries](https://github.com/cahyadsn/wilayah_boundaries) by Cahya DSN, MIT, after Kepmendagri 300.2.2-2430 of 2025. Street map: [OpenStreetMap](https://www.openstreetmap.org/copyright).
- Permanent water: JRC Global Surface Water.
- Version 1 data: [Sen1Floods11](https://openaccess.thecvf.com/content_CVPRW_2020/html/w11/Bonafilia_Sen1Floods11_A_Georeferenced_Dataset_to_Train_and_Test_Deep_Learning_CVPRW_2020_paper.html). Those weights are not shared, because the images have no stated licence.
- Libraries: [Leaflet](https://leafletjs.com), [geotiff.js](https://geotiffjs.github.io), [ONNX Runtime Web](https://onnxruntime.ai). Typeface: Overpass, SIL Open Font License.
