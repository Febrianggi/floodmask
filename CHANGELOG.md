# Changelog

What changed in each commit, newest first.

Status: `A` Added · `M` Modified · `D` Deleted · `R` Renamed

## Contents

- [2027-01-01: Check the site before it is published](#2027-01-01-check-the-site-before-it-is-published)
- [`953d742` (2027-01-01): Dashboard fits small and sideways windows](#953d742-2027-01-01-dashboard-fits-small-and-sideways-windows)
- [`6f7197e` (2027-01-01): Package, notebooks, results and dashboard](#6f7197e-2027-01-01-package-notebooks-results-and-dashboard)

## 2027-01-01: Check the site before it is published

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
