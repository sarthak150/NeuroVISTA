# NeuroVISTA

A multimodal Alzheimer's detection device.

This repository holds the project website for **Neuro-VISTA: Multimodal EEG–Microwave Imaging for Alzheimer's Disease**, Department of Electrical Engineering, IIT Bombay. With GitHub Pages on, the site is at **https://sarthak150.github.io/NeuroVISTA/**.

The website is in `docs/`, the folder GitHub Pages publishes. It is a static site with no build step: plain HTML, CSS and JavaScript, with self-hosted fonts and images. It loads nothing from other servers, so it also works offline. Opened straight from disk everything works, including the 3D view; only the web fonts need a server (Chrome blocks fonts on `file://` pages and falls back to system fonts).

## The page

After the opening, two picture-led sections lead into the live test:

- **NV 01, the headset:** a close-up of the NV 01 render with four numbered call-outs (EEG electrodes, microwave sensors, electronics enclosure, shell) that light up together with the list under the picture.
- **How a test works:** four drawn steps, from wearing the headset to seeing the results on the 3D brain, with buttons that open the live test, or start it on demo signals.

Any link with `data-open` opens a tab of the brain workspace when clicked: `data-open="live"` for the live test, `data-open="live demo"` to start the demo signals as well (only when no session is open). These links point at `#brain3d`, so without JavaScript they still lead to the workspace.

## The brain atlas in 3D

"The brain in 3D" is a brain-atlas workspace written without libraries (`docs/assets/js/brain3d.js`, with `docs/assets/js/live-signals.js` for the live test). It runs on WebGL 2 or WebGL 1 and makes no network requests: the geometry is in `docs/assets/js/brain-atlas-geometry.js` and the data in `docs/assets/js/neuro-vista-data.js`. Without WebGL it shows a still image and a flat electrode map, and the lists still work.

The layout follows open brain-atlas viewers such as Planum: a bar of pickers on top, a panel of tabs on the left, the 3D stage on the right and a status line below. Each tab has a searchable list and a detail view for the item selected on the list or on the brain. The stage has orientation letters, a view gizmo (click a letter to look from that side), a scale bar, a caption, the name and value under the pointer, and a dock with **Section** (sagittal, coronal or axial cuts with a position slider) and **Display** (hemisphere, cortex opacity, names, electrodes, antennas, head layers, slow turning). Cut faces are capped with the tissue inside. **Copy link** writes the tab, view, section and selection into the address; **Save image** saves a PNG with its caption, scale bar and key.

The four tabs:

- **Anatomy:** 22 named cortical regions in one colour family per lobe, the hippocampus, cerebellum and brainstem, the lobe and sulcus names and the 24 electrodes of the Neuro-VISTA cap. Hide regions with the eye, or isolate one.
- **EEG analysis:** relative band power per channel for healthy controls or Alzheimer's disease (delta, theta, alpha; beta as the 19-channel mean only), with the channels listed by area or ranked by value. On a cut, the cortical ribbon carries the same map.
- **RF analysis:** permittivity, conductivity or loss tangent at 3.5 GHz for each stage (normal, mild, moderate, severe), lobe by lobe in the order the disease spreads, with the eight antennas. It opens on a coronal section through the hippocampi, where the cut face shows skin, skull, CSF, grey and white matter and the hippocampi in the chosen property.
- **Live test:** one patient's own EEG and S-parameters, analysed in the browser (see below).

The model is an atlas-style brain built for this site in MNI-like millimetres: lobes, gyri and the main sulci follow standard anatomy, and the smaller folds grow from a Gray–Scott reaction–diffusion pattern anchored to the main sulci. It is not a scan of a real brain.

### The data

All values are published or simulated group data, not readings from the NV 01 prototype. The page explains them briefly under "The data behind the map" and cites the sources in the journey's References. The values themselves are kept, with their sources, in `docs/assets/data/`:

- `eeg-relative-band-power.csv`: per-channel group means for 29 healthy controls and 36 people with Alzheimer's disease (OpenNeuro ds004504; Miltiadous et al., *Data* 2023). The per-channel values were read from the topographic maps in Fig. 2 of Ghassemkhani et al., *npj Aging* 2025;11:50 ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)), to about 0.005; their channel means agree with the paper's Fig. 1 to within 0.004.
- `em-tissue-properties-3p5ghz.csv`: tissue properties at 3.5 GHz by stage. Healthy values are from the team's CST head (IT'IS database V4.2); stage changes follow Shehab et al., *Results in Engineering* 2025 (Table 5), read from the team's chart of that table.
- `neuro-vista-data.json`: everything above with sources, the atlas regions, and the electrode and antenna positions.

### Load a recording

In the EEG view, **Load your recording** accepts a JSON file and shows it as a third group. The file stays in the visitor's browser. Format (see `docs/assets/data/sample-session.json`, which holds the published Alzheimer's means):

```json
{
  "title": "Session name",
  "eeg": {
    "Fp1": { "delta": 0.31, "theta": 0.22, "alpha": 0.22, "beta": 0.16 }
  }
}
```

Channels follow the 10–20 names (Fp1, Fpz, Fp2, F7, F3, Fz, F4, F8, FCz, T7, C3, Cz, C4, T8, CPz, P7, P3, Pz, P4, P8, POz, O1, Oz, O2; T3/T4/T5/T6 are read as T7/T8/P7/P8). Values are fractions of total power; percentages are converted.

### Rebuild the atlas or the data

The Python scripts in `tools/atlas/` (NumPy, SciPy) regenerate the geometry and the data files. From that folder:

```
python3 make_reference_data.py build/reference-data.json
python3 atlas_export.py ../../docs/assets/js/brain-atlas-geometry.js build/meta.json
python3 atlas_sensors.py 0,-18,-34 80,92,112 build/sensors.json
python3 make_site_data.py ../../docs
```

`atlas_geom.py` holds the hemisphere shape, `atlas_sulci.py` the sulci and region seeds, `atlas_regions.py` the region names and colours, and `build/digitized-fig2.json` the values read from the published figure (`topo_digitize.py` did the reading).

## Live test

For research only: the results are not a diagnosis. Everything runs in the browser; signals, results and the patient label are never uploaded and never go into the address. **Stop and clear** forgets the session.

**Sources.** The NV 01 over USB (Web Serial, in Chrome or Edge on a computer), a local acquisition app over WebSocket (default `ws://localhost:8765`), recorded files, or synthetic demo signals.

**Files.** EEG as EDF/EDF+, CSV (one column per 10–20 channel, named like `Fp1` or `EEG Fp1-REF`, plus a time column or a line `# fs=256`), or JSON (`fs`, `channels`, `data`). Old names T3, T4, T5 and T6 are read as T7, T8, P7 and P8. S-parameters as Touchstone (`.s8p` and so on, in MA, DB or RI) or JSON (`f_ghz`, `mag_db`). With two S-parameter files, the first is the baseline.

**Live messages** are JSON, one per line (USB) or one per WebSocket message:

```
{"type":"meta","fs":256,"channels":["Fp1","Fp2", ...],"ports":8,"f0_ghz":3.5}
{"type":"eeg","data":[[v_Fp1, v_Fp2, ...], [...], ...]}        one row per sample, microvolts
{"type":"sparams","f_ghz":[3.30, 3.31, ...],"mag_db":[[...], ...]}   n×n rows (S11, S12, ... row by row), one value per frequency
```

**The analysis.** EEG: relative band power per channel over the last 8 s (Welch spectra, 2 s Hann segments, half overlap), each band as a share of 1–45 Hz power, the measure of the published data it is compared with; channel quality from amplitude and mains noise. S-parameters: |Sij| at the operating frequency, each reflection's resonance (the deepest dip, refined with a parabola) and their change since the baseline (the first sweep, or **Set RF baseline**). The RF maps spread those changes over the cortex near each antenna or along each antenna-to-antenna path; they show where the signals changed and are not calibrated to tissue properties. **Save results** downloads the numbers as JSON.

**Your own RF model.** To show the team's calibrated inversion, define a function before `brain3d.js` loads:

```js
window.NV_LIVE_RF_MODEL = function (input) {
  // input: {f_ghz, ports, mag_db, baseline_db, regions}  (mag_db and baseline_db are n×n arrays of dB values)
  return { label: "Conductivity estimate", unit: "S/m", min: 0, max: 7,
           regions: { superior_frontal: 2.6, middle_temporal: 6.1 /* one value per atlas region */ } };
};
window.NV_LIVE_RF_MODEL.label = "Team inversion";
```

The Map menu then offers it, and the brain and cut faces are coloured by its output. A model defined this way takes the place of the built-in AI's map (below).

## AI engine

For research only: the results are not a diagnosis. The AI runs in the browser on the live test's data; nothing is uploaded.

**What it does.** Every new sweep is compared with the baseline (set it on the reference state: a healthy phantom, or the first visit) by a team of agents under a supervisor:

- *Signal checks*: each antenna's resonance and contact, reciprocity of every path (Sij against Sji), EEG contact, mains hum and muscle noise.
- *Lobe-by-lobe CSF scan*: change in extra-axial CSF thickness (mm, and mL over the lobe) for the left and right frontal, parietal, temporal and occipital lobes, with an uncertainty and how much the data determine it; tissue permittivity and conductivity changes; the site's microwave staging (normal to severe, CSF level 0–3).
- *Bleed and injury scan*: blood-like collections (inside the brain, or under the skull as in a subdural or epidural bleed), ischaemia-like (clot territory) and oedema-like changes, lobe by lobe, with location, size, score and probability.
- *Physics check*: whether the measured change fits the antenna physics at all, and which antenna looks moved.
- *EEG*: band shares, slowing ratio, alpha peak, focal slowing against the mirror channel, change since the baseline, position between the published healthy and Alzheimer's group means.
- *Task protocol*: eyes closed, eyes open, a cognitive and a motor task, with alpha reactivity; the operator picks the task in the panel or the app sends `{"type":"marker","task":"rest_eo"}` (tasks `rest_ec`, `rest_eo`, `cognitive`, `motor`).

An agent that fails is retried at once in a safe mode and restarted after a back-off; the engine rebuilds itself after an unexpected error, and the USB and WebSocket links reconnect by themselves. The panel says which agents ran and how many restarts there were.

**Where the results are.** In the live test's *AI analysis* panel, in the **Reports** section (print it, or open a saved report), and in **Save results** (the `ai` field). The 3D map offers *AI: CSF change*.

**EEG spectra.** If the board does the FFT: `{"type":"eeg_fft","f_hz":[0, 0.25, …],"channels":["Fp1", …],"psd":[[µV²/Hz …], …]}` (or `"mag"` for amplitude). A JSON file with the same fields opens too.

**The model.** `docs/assets/js/nv-ai-weights.js` is built by `tools/ai/` from full-wave simulations of the eight-antenna 3.5 GHz headset on a head made from this site's atlas; see [tools/ai/README.md](tools/ai/README.md) and the results in [docs/AI_VALIDATION_REPORT.md](docs/AI_VALIDATION_REPORT.md). Tests: `tests/ai/run-all.sh`.

## The journey

"The journey" tells the project in 14 steps, at the level of what each step achieved: design (sketch, mock-up, CAD, print and fit), simulation (disease model, head model, field solver, inversion, field maps), hardware (the eight EM sensors, the 7 cm mini VNA, the EEG circuits), then the data and the NV 01 prototype. Steps 1 to 12 are illustrated with simple drawings made for the site (`tools/site/journey_art.py`), not with the project's sketches, CAD sheets, boards or simulation figures, and their text stays at the surface: no methods, dimensions or circuit details.

Visitors move with the numbered rail, Previous/Next or the arrow keys, and each step has its own link (for example https://sarthak150.github.io/NeuroVISTA/#step-sensors). Without JavaScript, all 14 steps are shown one after the other.

## Team

The Team section has profiles of Sarthak Sarkar (lead researcher and founder), Saikat Samajdar (industrial designer) and Dr. Amiya Kumar Mondal (Institute Post-Doctoral Fellow). The work is supervised by Prof. Anirban Sarkar, Department of Electrical Engineering, IIT Bombay.

## Preview locally

Open `docs/index.html` in a browser, or serve the folder:

```
cd docs
python3 -m http.server 8000
```

then visit http://localhost:8000.

## Publishing

GitHub Pages publishes the `docs` folder of the `main` branch (**Settings → Pages → Build and deployment → Deploy from a branch → `main`, `/docs`**). Each push to `main` updates the site within a minute or two; the **Actions** tab shows each "pages build and deployment" run.

If the folder is ever switched to `/ (root)`, the small `index.html` at the top of the repository sends visitors on to `docs/`.

## Editing

- **Text:** everything is in `docs/index.html`. Each journey step is an `<article class="step">`; its title, text and key facts sit in `.step__text`. The three profiles are the `<article class="person">` blocks in the Team section.
- **Colours, fonts, spacing:** `docs/assets/css/styles.css`; the colour variables are at the top.
- **Interactions:** `docs/assets/js/site.js` (journey, headset call-outs) and `docs/assets/js/brain3d.js` (brain atlas, live test, `data-open` links).
- **Journey drawings:** `tools/site/journey_art.py` draws the twelve illustrations; `python3 tools/site/journey_art.py preview.html` writes a sheet of all of them. They sit inline in `docs/index.html`, inside each step's `<figure class="step__art">`.
- **Images:** `docs/assets/img/` holds the Neuro Vista logo, the NV 01 render and mark, the IIT Bombay logo and the QR code; `docs/assets/img/process/` holds the lab photo used in the Data step.
- **QR code:** it encodes a ME-QR short link (`q.me-qr.com/7awn24xr`) that currently forwards to Prof. Sarkar's website. The page also links to that website directly.

## Files

```
docs/index.html                         the website
docs/assets/css/styles.css
docs/assets/js/site.js                  journey, figures and small interactions
docs/assets/js/brain3d.js               the 3D brain atlas viewer
docs/assets/js/brain-atlas-geometry.js  atlas geometry (generated)
docs/assets/js/neuro-vista-data.js      EEG and tissue data, regions, sensor positions (generated)
docs/assets/js/live-signals.js          live test: readers, spectra, sessions, USB and WebSocket links, demo
docs/assets/js/nv-ai-engine.js          the AI engine: agents, supervisor, inference, reports
docs/assets/js/nv-ai-weights.js         the AI model (generated by tools/ai/)
docs/AI_VALIDATION_REPORT.md            how the AI was checked, with all results
docs/assets/data/                       the same data as CSV and JSON, and the example recording
docs/assets/img/                        logos, NV 01 render and mark, atlas still, QR code, favicons
docs/assets/img/process/                lab photo for the Data step
docs/assets/fonts/                      Archivo Black and DM Sans (SIL Open Font License 1.1, licence files included)
tools/atlas/                            Python scripts that build the atlas and the data files
tools/site/journey_art.py               the drawings for journey steps 1 to 12
tools/ai/                               Python: head model, FDTD solver, Jacobians, training and export of the AI model
tests/ai/                               Node and headless-browser tests of the AI engine and the live test
index.html                              sends visitors to docs/ if Pages ever publishes the root
```

## Credits

- EEG data: Ghassemkhani K, Saroka KS, Dotta BT, *npj Aging* 2025;11:50, doi:10.1038/s41514-025-00243-y ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)), from OpenNeuro ds004504 (Miltiadous et al., *Data* 2023;8(6):95, CC0).
- Tissue data: IT'IS Foundation Tissue Properties Database V4.2; Shehab JN, Farhan MJ, Al-Azawi S, *Results in Engineering* 2025;27:106350.
- Blood at 3.5 GHz for the AI model: Gabriel S, Lau RW, Gabriel C, *Phys. Med. Biol.* 1996;41:2271 (four-term Cole-Cole model, as in the IT'IS database). FDTD lumped ports: Taflove A, Hagness SC, *Computational Electrodynamics*, 3rd ed.
- Electrode-to-cortex correspondence: Okamoto et al., *NeuroImage* 2004; Koessler et al., *NeuroImage* 2009. Smaller folds: Gray–Scott reaction–diffusion (J. E. Pearson, *Science*, 1993).

## Status

Neuro-VISTA remains investigational and is not yet a clinically validated diagnostic device.
