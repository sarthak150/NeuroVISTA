# NV-AI model build

These scripts build `docs/assets/js/nv-ai-weights.js`, the model the in-browser AI engine
(`docs/assets/js/nv-ai-engine.js`) runs on. They need Python 3.10+ with numpy, scipy and numba.
Run them from the repository root, in order:

```
python tools/ai/tests/test_fdtd.py      # solver checks: reciprocity, passivity, Born vs re-simulation (~10 s)
python tools/ai/build_model.py          # stage 1: full-wave baseline and Born Jacobians (~5 min on 2 cores)
python tools/ai/validate_fullwave.py    # stage 2: 11 nonlinear full-wave validation cases (~5 min each)
python tools/ai/train_export.py         # stage 3: priors, Monte Carlo calibration, export (~5 min)
node tests/ai/run-tests.js              # browser engine against the exported model (thousands of checks)
node tests/ai/browser-test.js           # the real page in headless Chromium (needs Playwright)
```

Intermediate files go to `tools/ai/build/` (not committed).

## What each part is

| File | What it does |
|---|---|
| `headmodel.py` | Voxel head (1.5 mm) from the site's own atlas: hemisphere hulls and fold depth, cerebellum, brainstem, hippocampus, ventricles; CSF, skull and skin shells fitted to the atlas scalp points; tissue values at 3.5 GHz from `neuro-vista-data.json` (blood from Gabriel et al. 1996). Eight probe-fed patch antennas (18 mm, FR4, 30 mm ground) at the atlas antenna sites. |
| `fdtd.py` | 3D FDTD (Yee) solver with lumped 50 Ω ports and a graded absorbing boundary, compiled with numba. |
| `forward.py` | Runs the eight sources, gives the S-parameters and the discrete Born sensitivity of every voxel: dS_ji = −(jωε₀/2) Σ Δε_c E_i·E_j ΔV (checked against direct re-simulation to 2–3 %). |
| `build_model.py` | Parameters (extra-axial CSF thickness for 8 lobe-sides; CSF, white-matter and per-lobe grey-matter permittivity and conductivity), the anomaly dictionary (blood-filled spheres of 6, 10 and 14 mm radius and extra-axial lenses near the antennas), the validation cases, and their Jacobians. |
| `validate_fullwave.py` | Full nonlinear runs of the validation cases: the "truth" the linear model is scored against. |
| `train_export.py` | Learned prior (simulated cohort following the site's staging model), the two setup priors (headset not moved / re-seated), Monte Carlo thresholds and detection statistics, analytic detectability per candidate, and the export. Its `infer()` is the same algorithm as the browser's. |

## Replacing the physics with your own

The engine only needs, per model feature (|Sij| in dB at 3.3, 3.5 and 3.7 GHz for the 36 distinct
pairs), the derivative with respect to each parameter (`J`) and the anomaly signatures (`Hb`, `Hr`).
To use the team's CST model instead of this FDTD model, export the E-fields of each antenna on a
voxel grid (or the S-parameters of perturbed models), compute `J`, `Hb` and `Hr` the same way, and
run `train_export.py`. Phantom measurements with known changes (a CSF-layer step, an inclusion of
blood-mimicking liquid) can rescale `J` per feature before export.
