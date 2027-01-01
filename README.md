# Flood Maps from Sentinel-1 Radar, Tested on Floods the Model Had Never Seen

[Open the dashboard](https://febrianggi.github.io/floodmask/)

Clouds hide most floods from normal satellite photos. Radar sees through them, day and night, but smooth sand, wet fields and roads can look like water too. This project trains a model to tell them apart, tests it on floods that were kept out of training, and then uses it on the flood of November 2025 in Aceh, Indonesia.

![Dashboard with a photo of the Aceh coast on the left and the water found by the model on the right](docs/dashboard-aceh.webp)

## Key findings

Scores are IoU: the overlap between two maps divided by everything marked in either one. 1 is perfect, 0 is no overlap.

1. **Better than a simple model on all 10 floods.** Each flood was left out of training once. The U-Net scores 0.40 per image on average, logistic regression 0.33. The gain is +0.070 (95% interval +0.057 to +0.085).
2. **The final test confirms it.** 88 images were opened once, after every setting was fixed: U-Net 0.415, logistic regression 0.352, the Otsu maps by the data authors 0.355. The score on the training images is 0.39 to 0.45, so there is no sign of overfitting.
3. **It does not win everywhere.** On Bolivia, a flood that no model here had seen, Otsu scores 0.474 and the U-Net 0.463. With 15 images this is too close to call.
4. **In Aceh it found 88% of the flood.** Compared with the map that UNOSAT drew from a photo one day later, the agreement is 0.73, against 0.58 for Otsu. Two UNOSAT maps of this flood agree with each other at 0.61.
5. **It misses water under trees and between houses.** In Aceh it found 93% of the flooded farmland, 52% of the water under trees and 30% in built-up areas.
6. **New water is harder than all water.** Comparing 28 November with 4 November and checking only the new water against the UNOSAT radar map, the agreement is 0.43. Otsu does better here, with 0.52.
7. **The Rust filter is 41 times faster than SciPy, and as fast as Numba.** An image of 8192 × 8192 pixels takes 0.23 seconds on two processor cores. The gain over Numba is not speed but a ready-built package without a compiler or warm-up.

**What this means for decisions.** The maps can show where to look first. They cannot decide who receives aid or that a place is safe. Before they guide policy, they need checks on the ground and tests on more Indonesian floods.

## How to read the dashboard

Every page fits on one screen.

| Page | What it shows | What to do |
|---|---|---|
| **Aceh flood** | Two views of the same coast | Drag the divider, or use the arrow keys. **Left side** and **Right side** choose the views. **Check** colours the map: blue is found, orange is missed, yellow is not in the photo map |
| **Accuracy** | Scores of the U-Net and of logistic regression | **Unseen floods** shows every flood that was left out of training. **Final test** shows the images that were opened once, with 95% intervals as bars |
| **Cut-off** | What happens when the model must be more or less sure | Move **Call it water from**. A low value finds more flood and gives more false alarms. **Back to the tested cut-off** returns to 35% |
| **Batang Hari** | The river in Jambi before the flood of December 2026 | The newest image was taken one day before the river was reported to rise. It is an example, not a tested result |
| **Package** | Python code and the speed test | **Copy code** copies the example |
| **Limits** | What the maps can and cannot support | Read this before using a number |

In the table on the Accuracy page, *Per image* is the average IoU per image, *All pixels* is the IoU over all pixels together, *Correct marks* is the share of marked water that is right, and *Flood found* is the share of the water that was marked.

![The cut-off page, with found, missed and extra water in Aceh](docs/dashboard-cutoff.webp)

## Method

- **Data.** [Sen1Floods11](https://openaccess.thecvf.com/content_CVPRW_2020/html/w11/Bonafilia_Sen1Floods11_A_Georeferenced_Dataset_to_Train_and_Test_Deep_Learning_CVPRW_2020_paper.html): 446 radar images of 512 × 512 pixels from 11 floods, with water drawn by hand. After removing images without usable data, 251 are for training, 86 for validation, 88 for the test and 15 for Bolivia.
- **Model.** A U-Net with a ResNet-18 encoder on VV, VH and their difference. The final model is the average of five trainings.
- **Tuning.** 60 Optuna trials. A trial is scored only on floods that were left out of its training. The best trial reached 0.401, but only 0.372 when trained again with other random seeds. The choice was therefore made on the average of three seeds: 0.378, against 0.362 without tuning.
- **One cut-off for every flood.** Water is a probability above 35%. Chosen without the flood itself, the cut-off is always 30% or 35%, so it does not depend on one place.
- **Calibration.** Where the model says 75%, 75% of the pixels are water.
- **Rules fixed in advance.** Missing pixels are left out. A dry image with a dry prediction scores 1. Water patches under 100 pixels (1 hectare) are removed. The rules for Aceh were also written before the model saw the images.
- **Aceh.** Radar images of 4 and 28 November 2025 from the same satellite path. Pixels that are under water at least 80% of the time are left out, so the sea does not raise the score.

The notebooks are in [`training`](training), in order, with their result tables in [`training/results`](training/results).

## Python package

```python
import floodmask as fm

clean = fm.lee_filter(vv)           # less speckle, input in dB
water = fm.otsu_water(vh)           # quick mask without a model
fm.area_km2(water)                  # area of 10 m pixels

model = fm.Model("floodmask.onnx")  # a model exported by notebook 04
water = model.water(vv, vh)         # images of any size
```

The pixel loops (speckle filter, Otsu threshold, removal of small patches) are written in Rust with [PyO3](https://pyo3.rs). The network runs in ONNX Runtime.

The trained model is not included, because the training images have no stated licence. Notebook 04 trains and exports it in about ten minutes on an L4 GPU.

## Run it locally

**Dashboard**, no installation needed:

```bash
python -m http.server 8000 --directory dashboard
```

Then open http://localhost:8000.

**Package**, needs [Rust](https://rustup.rs) and Python 3.10 or newer:

```bash
pip install ".[model,test]" onnx
python -m pytest
cargo test
python benchmarks/speed.py          # also needs: pip install numba scipy
```

**Everything from the start:**

1. Run `training/01` to `training/04` on a GPU, for example in Google Colab.
2. Run `training/05_sumatra_images.ipynb` with your own Google Earth Engine project, and unpack the result and the UNOSAT shapefiles in one folder.
3. Build the maps and the numbers of the dashboard:

```bash
pip install geopandas rasterio pillow
python analysis/sumatra.py floodmask.onnx IMAGES_FOLDER dashboard/data
python analysis/dashboard_data.py
```

## Limits

- The training data hold 10 floods, none in Indonesia. Intervals over so few floods are only a rough guide.
- The scores differ a lot between floods: 0.70 on the Mekong, 0.10 in Somalia, where most images hold very little water.
- UNOSAT maps are also made from satellites. The Aceh scores measure agreement between maps, not truth on the ground. The photo was taken a day after the radar image, so part of the difference is real change.
- Aceh is one flood. A good score there does not promise the same elsewhere in Indonesia.
- New water is not always damage. Rice fields are also flooded on purpose for planting.

## Sources and licences

- Code: [MIT](LICENSE).
- Radar and photos: contains modified Copernicus Sentinel data 2025 and 2026, processed in Google Earth Engine.
- Reference maps for Aceh: [UNOSAT](https://unosat.org), product FL20251126IDN, CC BY-SA. The derived map layers in `dashboard/data` carry the same licence.
- Permanent water: JRC Global Surface Water. Land cover: ESA WorldCover 2021, CC BY 4.0.
- Map library: [Leaflet](https://leafletjs.com). Typeface: Overpass, SIL Open Font License.
