"""Write the site's data files: assets/js/neuro-vista-data.js (for the page,
works from file:// too), assets/data/*.json|csv (downloads), and HTML tables."""
import sys, json, csv, io, html
import os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from paths import BUILD, SITE
from atlas_regions import REGIONS, LOBE_COLORS, LOBE_NAMES

site = sys.argv[1]
ref = json.load(open(os.path.join(BUILD, "reference-data.json")))
sensors = json.load(open(os.path.join(BUILD, "sensors.json")))
meta = json.load(open(os.path.join(BUILD, "meta.json")))["meta"]

regions = {k: {"name": v[0], "lobe": v[1], "color": v[2], "note": v[3]} for k, v in REGIONS.items()}
atlas = {"keys": meta["keys"] + ["cerebellum", "brainstem", "hippocampus"], "regions": regions,
         "lobes": {k: {"name": LOBE_NAMES[k], "color": LOBE_COLORS[k]} for k in LOBE_COLORS},
         "electrodes": sensors["electrodes"], "antennas": sensors["antennas"],
         "note": "Atlas-style model drawn for this site in MNI-like millimetres: the lobes, gyri and main sulci follow the standard anatomy (Desikan-Killiany-style regions), but the surface is not a scan of a real brain. Electrodes follow the 10-20 system; the region under each one comes from this model and broadly agrees with published cranio-cerebral correlations (Okamoto et al. 2004; Koessler et al. 2009)."}
data = dict(ref)
data["atlas"] = atlas
order24 = ["Fp1", "Fpz", "Fp2", "F7", "F3", "Fz", "F4", "F8", "FCz", "T7", "C3", "Cz", "C4", "T8", "CPz", "P7", "P3", "Pz", "P4", "P8", "POz", "O1", "Oz", "O2"]
data["eeg"]["montage24"] = order24

with open(f"{site}/assets/js/neuro-vista-data.js", "w") as f:
    f.write("/* Neuro-VISTA reference data: published EEG group averages, tissue properties at 3.5 GHz,\n"
            "   and the atlas regions and sensor positions. The same data is in assets/data/neuro-vista-data.json. */\n")
    f.write("window.NV_DATA = " + json.dumps(data, ensure_ascii=False, separators=(",", ":")) + ";\n")
json.dump(data, open(f"{site}/assets/data/neuro-vista-data.json", "w"), ensure_ascii=False, indent=1)

# CSV downloads
ch = data["eeg"]["channels"]
buf = io.StringIO(); w = csv.writer(buf)
w.writerow(["channel", "group", "delta_1_4Hz", "theta_4_8Hz", "alpha_8_13Hz", "cortex_below_on_atlas"])
for c in order24:
    reg = atlas["regions"][atlas["electrodes"][c]["region"]]["name"]
    if c in ch:
        for g in ("healthy", "ad"):
            v = ch[c][g]
            w.writerow([c, "healthy controls (n=29)" if g == "healthy" else "Alzheimer's disease (n=36)", v["delta"], v["theta"], v["alpha"], reg])
    else:
        w.writerow([c, "not in the published dataset", "", "", "", reg])
open(f"{site}/assets/data/eeg-relative-band-power.csv", "w").write(buf.getvalue())

buf = io.StringIO(); w = csv.writer(buf)
w.writerow(["tissue", "stage", "relative_permittivity", "conductivity_S_per_m", "loss_tangent", "change_eps_r_pct", "change_sigma_pct"])
for t, stages in data["em"]["stages"].items():
    for s in ("normal", "mild", "moderate", "severe"):
        v = stages[s]
        cp = v.get("change_pct", [0, 0])
        w.writerow([t.replace("_", " "), s, v["eps_r"], v["sigma"], v["tan_delta"], cp[0], cp[1]])
for t in ("skin", "skull"):
    v = data["em"]["healthy_3p5ghz"][t]
    w.writerow([t, "all stages", v["eps_r"], v["sigma"], v["tan_delta"], 0, 0])
open(f"{site}/assets/data/em-tissue-properties-3p5ghz.csv", "w").write(buf.getvalue())

# HTML tables (inserted into index.html so the numbers are readable without JavaScript)
def fmt(x): return f"{x:.3f}"
rows = []
for c in order24:
    reg = html.escape(atlas["regions"][atlas["electrodes"][c]["region"]]["name"])
    if c in ch:
        h, a = ch[c]["healthy"], ch[c]["ad"]
        cells = "".join(f"<td>{fmt(h[b])}</td><td>{fmt(a[b])}</td>" for b in ("delta", "theta", "alpha"))
    else:
        cells = '<td colspan="6" class="is-empty">Not in the published 19-channel dataset</td>'
    rows.append(f'<tr><th scope="row">{c}</th>{cells}<td>{reg}</td></tr>')
avg = data["eeg"]["average_19ch"]
avg_cells = "".join(f"<td>{fmt(avg['healthy'][b][0])}</td><td>{fmt(avg['ad'][b][0])}</td>" for b in ("delta", "theta", "alpha"))
eeg_table = ('<table class="datatable datatable--eeg">\n<caption>Relative band power per channel, group means (fraction of 1–45&nbsp;Hz power)</caption>\n'
  '<thead><tr><th scope="col" rowspan="2">Channel</th><th scope="colgroup" colspan="2">Delta 1–4&nbsp;Hz</th><th scope="colgroup" colspan="2">Theta 4–8&nbsp;Hz</th><th scope="colgroup" colspan="2">Alpha 8–13&nbsp;Hz</th><th scope="col" rowspan="2">Cortex below (atlas)</th></tr>\n'
  '<tr>' + '<th scope="col">Healthy</th><th scope="col">AD</th>' * 3 + '</tr></thead>\n<tbody>\n' + "\n".join(rows) +
  f'\n</tbody>\n<tfoot><tr><th scope="row">19-channel mean</th>{avg_cells}<td></td></tr></tfoot>\n</table>')
em = data["em"]["stages"]
names = {"grey_matter": "Grey matter (affected lobes)", "hippocampus": "Hippocampus and amygdala", "white_matter": "White matter", "csf": "CSF"}
em_rows = []
for t in ("grey_matter", "hippocampus", "white_matter", "csf"):
    cells = "".join(f"<td>{em[t][s]['eps_r']:.1f}</td><td>{em[t][s]['sigma']:.2f}</td>" for s in ("normal", "mild", "moderate", "severe"))
    em_rows.append(f'<tr><th scope="row">{names[t]}</th>{cells}</tr>')
em_table = ('<table class="datatable datatable--em">\n<caption>Tissue properties at 3.5&nbsp;GHz by stage: relative permittivity ε<sub>r</sub> and conductivity σ (S/m)</caption>\n'
  '<thead><tr><th scope="col" rowspan="2">Tissue</th><th scope="colgroup" colspan="2">Normal</th><th scope="colgroup" colspan="2">Mild</th><th scope="colgroup" colspan="2">Moderate</th><th scope="colgroup" colspan="2">Severe</th></tr>\n'
  '<tr>' + '<th scope="col">ε<sub>r</sub></th><th scope="col">σ</th>' * 4 + '</tr></thead>\n<tbody>\n' + "\n".join(em_rows) + '\n</tbody>\n</table>')
open(os.path.join(BUILD, "tables.html"), "w").write(eeg_table + "\n\n" + em_table + "\n")
print("ok", len(json.dumps(data)) // 1024, "KB data")
