# NeuroVISTA

A multimodal Alzheimer's detection device.

This repository holds the project website for **Neuro-VISTA: Multimodal EEG–Microwave Imaging for Alzheimer's Disease**, Department of Electrical Engineering, IIT Bombay. The site is live at **https://sarthak150.github.io/NeuroVISTA/**.

The website is in `docs/`, the folder GitHub Pages publishes. It is a static site with no build step: plain HTML, CSS and JavaScript, with self-hosted fonts and images. It loads nothing from other servers, so it also works offline. Opened straight from disk everything works, including the 3D view; only the web fonts need a server (Chrome blocks fonts on `file://` pages and falls back to system fonts).

## The brain atlas in 3D

"The brain in 3D" is a WebGL viewer written without libraries (`docs/assets/js/brain3d.js`). It runs on WebGL 2 or WebGL 1 and makes no network requests: the geometry is in `docs/assets/js/brain-atlas-geometry.js` and the data in `docs/assets/js/neuro-vista-data.js`. Without WebGL it shows a still image and a flat electrode map instead.

It has three views:

- **Atlas:** both hemispheres with 22 named cortical regions (Desikan–Killiany style) in one colour family per lobe, the cerebellum and brainstem, labels for the lobes and main sulci, and the 24 electrodes of the Neuro-VISTA cap. Selecting a region names it and lists the electrodes above it; selecting an electrode names the cortex under it.
- **EEG:** relative band power per channel for healthy controls or Alzheimer's disease (delta, theta, alpha; beta as the 19-channel mean only).
- **Microwave:** grey-matter permittivity, conductivity or loss tangent at 3.5 GHz for each stage (normal, mild, moderate, severe), lobe by lobe in the order the disease spreads, with the eight antennas and an optional see-through view of the hippocampus.

The model is an atlas-style brain built for this site in MNI-like millimetres: lobes, gyri and the main sulci follow standard anatomy, and the smaller folds grow from a Gray–Scott reaction–diffusion pattern anchored to the main sulci. It is not a scan of a real brain.

### The data

All values are published or simulated group data, not readings from the NV 01 prototype. The page lists them under "The data behind the map", and they can be downloaded from `docs/assets/data/`:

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

`atlas_geom.py` holds the hemisphere shape, `atlas_sulci.py` the sulci and region seeds, `atlas_regions.py` the region names and colours, and `build/digitized-fig2.json` the values read from the published figure (`topo_digitize.py` did the reading). `make_site_data.py` also writes the HTML tables to `build/tables.html`; paste them into the "The data behind the map" block of `docs/index.html` if the values change.

## The journey

"The journey" walks through the project in 14 steps across four chapters:

- **Design:** sketches, detail sketches and mock-up, CAD shell with 10–20 placement, 3D printing and fit.
- **Simulation:** disease stages, head model, field solver, S-parameters and DBIM inversion, field maps.
- **Hardware:** the eight EM sensors and their interfacing circuit, the 7 cm mini VNA, and the EEG circuit.
- **Data and prototype:** band powers and EM features, then NV 01.

Visitors move with the numbered rail, Previous/Next or the arrow keys, and each step has its own link (for example https://sarthak150.github.io/NeuroVISTA/#step-vna). Several steps include small animations or interactive diagrams. Without JavaScript, all steps are shown one after another.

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
- **Interactions:** `docs/assets/js/site.js` (journey) and `docs/assets/js/brain3d.js` (brain atlas).
- **Images:** `docs/assets/img/` holds the Neuro Vista logo, the NV 01 render and mark, the IIT Bombay logo and the QR code. `docs/assets/img/journey/` holds the sketches, CAD, printing, fit-test and mini VNA images; `docs/assets/img/process/` the figures from the microwave imaging study and the lab, antenna, CAD and scalp-layer images.
- **QR code:** it encodes a ME-QR short link (`q.me-qr.com/7awn24xr`) that currently forwards to Prof. Sarkar's website. The page also links to that website directly.

## Files

```
docs/index.html                         the website
docs/assets/css/styles.css
docs/assets/js/site.js                  journey, figures and small interactions
docs/assets/js/brain3d.js               the 3D brain atlas viewer
docs/assets/js/brain-atlas-geometry.js  atlas geometry (generated)
docs/assets/js/neuro-vista-data.js      EEG and tissue data, regions, sensor positions (generated)
docs/assets/data/                       the same data as CSV and JSON, and the example recording
docs/assets/img/                        logos, NV 01 render and mark, atlas still, QR code, favicons
docs/assets/img/journey/                sketches, CAD, printing, fit test, mini VNA
docs/assets/img/process/                simulation figures and lab images
docs/assets/fonts/                      Archivo Black and DM Sans (SIL Open Font License 1.1, licence files included)
tools/atlas/                            Python scripts that build the atlas and the data files
index.html                              sends visitors to docs/ if Pages ever publishes the root
```

## Credits

- Figures in the Simulation chapter of the journey (steps 5–9): microwave imaging study supervised by Prof. Anirban Sarkar.
- EEG data: Ghassemkhani K, Saroka KS, Dotta BT, *npj Aging* 2025;11:50, doi:10.1038/s41514-025-00243-y ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)), from OpenNeuro ds004504 (Miltiadous et al., *Data* 2023;8(6):95, CC0).
- Tissue data: IT'IS Foundation Tissue Properties Database V4.2; Shehab JN, Farhan MJ, Al-Azawi S, *Results in Engineering* 2025;27:106350.
- Electrode-to-cortex correspondence: Okamoto et al., *NeuroImage* 2004; Koessler et al., *NeuroImage* 2009. Smaller folds: Gray–Scott reaction–diffusion (J. E. Pearson, *Science*, 1993).
- Scalp and meninges drawing: case courtesy of Assoc Prof Frank Gaillard, Radiopaedia.org, rID 8108. This is a third-party image. Keep the credit, and check its licence before any commercial use.

## Status

Neuro-VISTA remains investigational and is not yet a clinically validated diagnostic device.
