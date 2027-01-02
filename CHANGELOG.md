# Changelog

What changed in each commit, newest first.

Status: `A` Added · `M` Modified · `D` Deleted · `R` Renamed

## Contents

- [2027-01-02: Hide the grey scrollbar](#2027-01-02-hide-the-grey-scrollbar)
- [`b171b0f` (2027-01-01): Flood map for every district of Indonesia](#b171b0f-2027-01-01-flood-map-for-every-district-of-indonesia)
- [`0466c36` (2027-01-01): Check the site before it is published](#0466c36-2027-01-01-check-the-site-before-it-is-published)
- [`953d742` (2027-01-01): Dashboard fits small and sideways windows](#953d742-2027-01-01-dashboard-fits-small-and-sideways-windows)
- [`6f7197e` (2027-01-01): Package, notebooks, results and dashboard](#6f7197e-2027-01-01-package-notebooks-results-and-dashboard)

## 2027-01-02: Hide the grey scrollbar

The grey scrollbar at the right edge of the page is gone. Pages still scroll with the mouse wheel, touch and the keyboard.

### What changed

- **Page and panels (`dashboard/assets/app.css`):** the scrollbar of the page and of every panel that scrolls up and down is hidden.
- **Wide tables (`dashboard/assets/app.css`):** areas that scroll sideways keep a thin bar without arrows, so a mouse user can see that there is more.

### Changed files (2)

- `M` `CHANGELOG.md` — this entry, and the hash of the previous one
- `M` `dashboard/assets/app.css` — hides the scrollbars

## `b171b0f` (2027-01-01): Flood map for every district of Indonesia

The dashboard now covers the whole country. Choose a province, a regency or a district, and the browser maps the flood in the newest radar image with a new model. The flood map by Copernicus is shown next to it.

### What changed

- **Model (`training/06_before_and_after.ipynb`, `dashboard/model`):** a network that compares the newest image with up to three older ones. Trained on 33 floods from Kuro Siwo and 12 UNOSAT maps of tropical Asia. In a closed test on six places it scores 0.39 on average, Copernicus 0.23.
- **Map page (`dashboard/assets/map.js`, `engine.js`, `worker.js`):** search, own location, dates in the past, flooded area per regency, and the result of both methods. All computing happens in the browser.
- **Other pages (`dashboard/assets/app.js`):** Aceh, accuracy and how it works are rebuilt for the new model. The pages Cut-off, Batang Hari and Limits are gone. The limits are in the README.
- **Daily numbers (`analysis/latest.py`, `.github/workflows/pages.yml`):** the flooded area per regency is renewed twice a day on GitHub.
- **Package (`python/floodmask/_change.py`):** `ChangeModel` runs the same network in Python. Version 0.2.0.
- **Results (`training/results/before_and_after`):** both closed tests, including the first attempt that lost to Copernicus in Indonesia.

<details><summary>Changed files (86)</summary>

- `M` `.github/workflows/pages.yml` — renews the flooded area per regency twice a day
- `M` `.gitignore` — lets the published model file into the repository
- `M` `CHANGELOG.md` — this entry and the hash of the previous one
- `M` `Cargo.lock` — version 0.2.0
- `M` `Cargo.toml` — version 0.2.0
- `M` `README.md` — rewritten for the map of Indonesia
- `M` `analysis/dashboard_data.py` — collects the new test results and the layers of the Aceh page
- `A` `analysis/latest.py` — flooded area per regency, as Copernicus reports it
- `M` `analysis/sumatra.py` — only the Aceh part is left
- `M` `dashboard/assets/app.css` — layout of the map page
- `M` `dashboard/assets/app.js` — tabs, Aceh, accuracy, how it works and package
- `A` `dashboard/assets/engine.js` — finds and reads radar images and runs the network
- `A` `dashboard/assets/geo.js` — map projections
- `A` `dashboard/assets/map.js` — the map of Indonesia with search, dates and results
- `A` `dashboard/assets/shared.js` — helpers and the map with a divider
- `A` `dashboard/assets/vendor/geotiff-LICENSE` — its licence
- `A` `dashboard/assets/vendor/geotiff.js` — library that reads radar files
- `A` `dashboard/assets/worker.js` — keeps the heavy work away from the page
- `M` `dashboard/data/aceh-layers.webp` — flood by the new model and by Copernicus
- `D` `dashboard/data/batanghari-dry.webp` — no longer used
- `D` `dashboard/data/batanghari-early.webp` — no longer used
- `D` `dashboard/data/batanghari-layers.webp` — no longer used
- `D` `dashboard/data/batanghari-newest.webp` — no longer used
- `A` `dashboard/data/latest.json` — flooded area per regency
- `M` `dashboard/data/model.json` — test results and model settings
- `A` `dashboard/data/places/*.json` (40 files) — borders and names of 38 provinces, 514 regencies and 7,285 districts
- `D` `dashboard/data/sumatra.json` — no longer used
- `M` `dashboard/index.html` — five pages
- `A` `dashboard/model/README.md` — licence and training data of the network
- `A` `dashboard/model/floodmask-indonesia.onnx` — the trained network
- `D` `docs/dashboard-aceh.webp` — no longer used
- `D` `docs/dashboard-cutoff.webp` — no longer used
- `A` `docs/map-indonesia.webp` — picture for the README
- `A` `docs/map-place.webp` — picture for the README
- `M` `pyproject.toml` — version 0.2.0
- `M` `python/floodmask/__init__.py` — version and the new class
- `A` `python/floodmask/_change.py` — runs the new network
- `A` `tests/test_change.py` — tests of the new class
- `A` `training/06_before_and_after.ipynb` — training, tuning and tests of version 2
- `A` `training/results/before_and_after/aceh.json` — scores for Aceh
- `A` `training/results/before_and_after/development_asia.csv` — 12 maps used for development
- `A` `training/results/before_and_after/first_attempt_indonesia.csv` — closed test of the first attempt
- `A` `training/results/before_and_after/first_attempt_other_countries.csv` — the same floods with the first attempt
- `A` `training/results/before_and_after/settings.json` — chosen settings
- `A` `training/results/before_and_after/test_asia.csv` — closed test, six places
- `A` `training/results/before_and_after/test_other_countries.csv` — ten floods abroad
- `A` `training/results/before_and_after/tuning.jsonl` — every tuning run

</details>

## `0466c36` (2027-01-01): Check the site before it is published

GitHub now opens the site before publishing it. When something is broken, the publish step does not run and the live site stays as it was.

### What changed

- **Site check (`tests/check_site.py`):** opens the pages at desktop and phone width and clicks every tab. It stops on script errors, missing files, dead links inside the site, empty pages and sideways scrolling.
- **Workflow (`.github/workflows/pages.yml`):** publishing waits for the checks. Pull requests are checked and not published.

### Changed files (3)

- `M` `.github/workflows/pages.yml` — run the checks, then publish
- `M` `CHANGELOG.md` — this entry, and the hash of the previous one
- `A` `tests/check_site.py` — open pages and tabs in Chrome and report what is broken

## `953d742` (2027-01-01): Dashboard fits small and sideways windows

In small windows that are wider than tall, such as a phone held sideways, the map shrank to a thin strip. The text now stays beside the map there.

### What changed

- **Layout (`dashboard/assets/app.css`):** map and text side by side from 600 pixels wide when the window is wider than tall, with smaller text and one header row when it is also low. Short phones get smaller text, so the map stays large enough.
- **Charts (`dashboard/assets/app.js`):** drawn at once when a page opens, not only after the browser reports a size. Some background windows never did, and the page stayed empty.

### Changed files (3)

- `M` `CHANGELOG.md` — this entry and the hash of the first commit
- `M` `dashboard/assets/app.css` — layout for small and sideways windows
- `M` `dashboard/assets/app.js` — first drawing of the charts

## `6f7197e` (2027-01-01): Package, notebooks, results and dashboard

First version. It holds the Python package with a Rust core, the notebooks that train and test the model, the result tables, and a dashboard with maps of Aceh and the Batang Hari river.

### What changed

- **Package (`src/lib.rs`, `python/floodmask`):** speckle filter, Otsu threshold and removal of small patches in Rust, and a wrapper that runs an exported model on images of any size.
- **Notebooks (`training`):** data checks and simple baselines, first U-Net, tuning on floods left out of training, final model with the closed test, and the images of Sumatra.
- **Results (`training/results`):** trials, seeds, scores per flood, calibration and the final test.
- **Maps (`analysis`):** scripts that turn radar images and a model into the map layers and numbers of the dashboard.
- **Dashboard (`dashboard`):** six pages that each fit on one screen, on phones and laptops, in a light and a dark theme.
- **Checks (`.github/workflows`):** tests for Rust and Python on three systems, ready-built packages, and publication of the dashboard.

<details><summary>Changed files (58)</summary>

- `A` `.github/workflows/pages.yml` — publishes the dashboard on GitHub Pages
- `A` `.github/workflows/test.yml` — runs the Rust and Python tests
- `A` `.github/workflows/wheels.yml` — builds packages for Windows, macOS and Linux
- `A` `.gitignore` — keeps builds, weights and images out of the repository
- `A` `CHANGELOG.md` — this file
- `A` `Cargo.lock` — exact versions of the Rust libraries
- `A` `Cargo.toml` — Rust package settings
- `A` `LICENSE` — MIT licence
- `A` `README.md` — findings, dashboard guide, method and limits
- `A` `analysis/dashboard_data.py` — collects the test results for the dashboard
- `A` `analysis/sumatra.py` — maps and scores for Aceh and the Batang Hari
- `A` `benchmarks/speed.json` — result of the speed test
- `A` `benchmarks/speed.py` — compares SciPy, Numba and Rust
- `A` `dashboard/assets/app.css` — layout, themes and phone version
- `A` `dashboard/assets/app.js` — maps, charts and page logic
- `A` `dashboard/assets/vendor/leaflet-LICENSE` — Leaflet map library
- `A` `dashboard/assets/vendor/leaflet.css` — Leaflet map library
- `A` `dashboard/assets/vendor/leaflet.js` — Leaflet map library
- `A` `dashboard/assets/vendor/overpass-LICENSE` — Overpass typeface
- `A` `dashboard/assets/vendor/overpass.woff2` — Overpass typeface
- `A` `dashboard/data/aceh-before.webp` — map image
- `A` `dashboard/data/aceh-flood.webp` — map image
- `A` `dashboard/data/aceh-layers.webp` — probabilities and reference maps, packed in one image
- `A` `dashboard/data/aceh-photo.webp` — map image
- `A` `dashboard/data/batanghari-dry.webp` — map image
- `A` `dashboard/data/batanghari-early.webp` — map image
- `A` `dashboard/data/batanghari-layers.webp` — probabilities and reference maps, packed in one image
- `A` `dashboard/data/batanghari-newest.webp` — map image
- `A` `dashboard/data/model.json` — test scores and speed
- `A` `dashboard/data/sumatra.json` — areas and scores for Sumatra
- `A` `dashboard/index.html` — the six pages
- `A` `docs/dashboard-aceh.webp` — picture for the README
- `A` `docs/dashboard-cutoff.webp` — picture for the README
- `A` `pyproject.toml` — Python package settings
- `A` `python/floodmask/__init__.py` — public functions
- `A` `python/floodmask/_model.py` — runs an exported model
- `A` `python/floodmask/py.typed` — tells type checkers that the package has type hints
- `A` `rustfmt.toml` — code style
- `A` `src/lib.rs` — filter, threshold and patch removal
- `A` `tests/test_core.py` — checks the Rust functions against SciPy and scikit-image
- `A` `tests/test_model.py` — checks the model wrapper
- `A` `training/01_data_and_baselines.ipynb` — data checks and simple baselines
- `A` `training/02_first_unet.ipynb` — first U-Net
- `A` `training/03_tuning.ipynb` — tuning on unseen floods
- `A` `training/04_final_model_and_test.ipynb` — final model and closed test
- `A` `training/05_sumatra_images.ipynb` — images and reference maps of Sumatra
- `A` `training/results/final/final.json` — frozen settings and differences
- `A` `training/results/final/test_chips.csv` — score per test image
- `A` `training/results/final/test_results.csv` — scores with intervals
- `A` `training/results/tuning/calibration.csv` — said and real share of water
- `A` `training/results/tuning/chips.csv` — score per image
- `A` `training/results/tuning/final_settings.json` — chosen settings and intervals
- `A` `training/results/tuning/importance.json` — which setting mattered most
- `A` `training/results/tuning/per_flood.csv` — score per flood
- `A` `training/results/tuning/seeds.csv` — best settings trained again with new seeds
- `A` `training/results/tuning/small_patches.csv` — effect of removing small patches
- `A` `training/results/tuning/trials.json` — all complete trials
- `A` `training/results/tuning/unseen.csv` — scores on floods left out of training

</details>
