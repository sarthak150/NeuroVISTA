"""Assemble the actual data shown on the site, with sources, into one JSON file."""
import json, math, sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from paths import BUILD
dig = json.load(open(os.path.join(BUILD, "digitized-fig2.json")))
rename = {"T3": "T7", "T4": "T8", "T5": "P7", "T6": "P8"}
order = ["Fp1", "Fp2", "F7", "F3", "Fz", "F4", "F8", "T3", "C3", "Cz", "C4", "T4", "T5", "P3", "Pz", "P4", "T6", "O1", "O2"]
channels = {}
for ch in order:
    name = rename.get(ch, ch)
    channels[name] = {}
    for grp, key in (("healthy", "Control"), ("ad", "AD")):
        channels[name][grp] = {b: round(dig[b][key][ch][0], 3) for b in ("delta", "theta", "alpha")}

# 19-channel averages (mean, SEM) read from Fig. 1
avg = {
  "healthy": {"delta": [0.165, 0.019], "theta": [0.114, 0.011], "alpha": [0.457, 0.032], "beta": [0.204, 0.015], "gamma": [0.053, 0.009]},
  "ad":      {"delta": [0.299, 0.025], "theta": [0.231, 0.017], "alpha": [0.244, 0.028], "beta": [0.159, 0.013], "gamma": [0.058, 0.007]},
  "ftd":     {"delta": [0.264, 0.026], "theta": [0.189, 0.021], "alpha": [0.262, 0.030], "beta": [0.192, 0.020], "gamma": [0.085, 0.012]},
}
# check: digitised channel means vs the bar chart
for grp in ("healthy", "ad"):
    for b in ("delta", "theta", "alpha"):
        m = sum(channels[c][grp][b] for c in channels) / len(channels)
        assert abs(m - avg[grp][b][0]) < 0.006, (grp, b, m, avg[grp][b])
        print(grp, b, "channel mean", round(m, 4), "bar", avg[grp][b][0])

w = 2 * math.pi * 3.5e9 * 8.8541878128e-12
healthy = {"skin": [37.01, 2.025], "skull": [10.79, 0.615], "csf": [64.58, 4.571], "grey_matter": [47.31, 2.636], "white_matter": [35.00, 1.810]}
# stage ratios (stage / normal) read from the deck chart of Shehab et al. 2025, Table 5
ratio = {
  "grey_matter":  {"mild": [0.843, 2.156], "moderate": [0.821, 2.352], "severe": [0.805, 2.450]},
  "hippocampus":  {"mild": [0.821, 2.352], "moderate": [0.805, 2.450], "severe": [0.780, 2.655]},
  "white_matter": {"mild": [0.898, 1.463], "moderate": [0.880, 1.665], "severe": [0.859, 1.770]},
  "csf":          {"mild": [0.849, 1.149], "moderate": [0.749, 1.246], "severe": [0.500, 1.501]},
}
base = {"grey_matter": healthy["grey_matter"], "hippocampus": healthy["grey_matter"], "white_matter": healthy["white_matter"], "csf": healthy["csf"]}
tissues = {}
for t, (er0, s0) in base.items():
    tissues[t] = {"normal": {"eps_r": er0, "sigma": s0, "tan_delta": round(s0 / (w * er0), 3)}}
    for st, (re, rs) in ratio[t].items():
        er, s = er0 * re, s0 * rs
        tissues[t][st] = {"eps_r": round(er, 1), "sigma": round(s, 2), "tan_delta": round(s / (w * er), 3),
                          "change_pct": [round((re - 1) * 100), round((rs - 1) * 100)]}
# deck check: Moderate hippocampus a = sigma*dt/(2*eps) = 0.021, Ca = 0.958
er, s = 47.31 * 0.805, 2.636 * 2.450
a = s * 2.223e-12 / (2 * 8.8541878128e-12 * er)
print("hippocampus moderate a", round(a, 4), "Ca", round((1 - a) / (1 + a), 4))
assert abs(a - 0.021) < 0.0006 and abs((1 - a) / (1 + a) - 0.958) < 0.001

data = {
  "about": "Actual published and simulated values shown on the Neuro-VISTA site. Group averages from public datasets and the team's CST model, not readings from the NV 01 prototype.",
  "eeg": {
    "dataset": "OpenNeuro ds004504 (Miltiadous et al., Data 2023, 8(6):95, doi:10.3390/data8060095), CC0: resting eyes-closed EEG, 19 channels (10-20), 500 Hz, re-referenced to A1-A2.",
    "groups": {"healthy": {"label": "Healthy controls", "n": 29, "mmse": "30"}, "ad": {"label": "Alzheimer's disease", "n": 36, "mmse": "17.75 (SD 4.5)"}},
    "measure": "Relative band power (fraction of 1-45 Hz power), group mean per channel",
    "bands_hz": {"delta": [1, 4], "theta": [4, 8], "alpha": [8, 13], "beta": [13, 30], "gamma": [30, 45]},
    "source": "Ghassemkhani K, Saroka KS, Dotta BT. npj Aging 2025;11:50, doi:10.1038/s41514-025-00243-y (CC BY 4.0). Per-channel delta, theta and alpha values read from the topographic maps in Fig. 2; 19-channel means and SEM read from Fig. 1. Reading precision about 0.005.",
    "channels": channels,
    "average_19ch": avg,
    "stats_ad_vs_healthy": {
      "delta": "higher in Alzheimer's disease: t(63) = 4.156, p = 0.0002, Cohen's d = 1.06",
      "theta": "higher in Alzheimer's disease: t(63) = 5.577, p < 0.0001, Cohen's d = 1.43",
      "alpha": "lower in Alzheimer's disease: t(63) = 5.080, p < 0.0001, Cohen's d = 1.26",
      "beta": "no significant difference after correction",
      "note": "Largest differences over posterior and temporal channels (Fig. 3, FDR-corrected)."
    },
    "not_in_dataset": ["Fpz", "FCz", "CPz", "POz", "Oz"]
  },
  "em": {
    "frequency_ghz": 3.5,
    "healthy_3p5ghz": {k: {"eps_r": v[0], "sigma": v[1], "tan_delta": round(v[1] / (w * v[0]), 3)} for k, v in healthy.items()},
    "healthy_source": "CST voxel head, IT'IS Foundation Tissue Properties Database V4.2 (2024), as listed in the team's appendix (slide A4).",
    "stages": tissues,
    "stage_source": "Stage changes from Shehab JN, Farhan MJ, Al-Azawi S. Results in Engineering 2025;27:106350 (Table 5), applied as ratios to the 3.5 GHz healthy values, as in the team's CST model. Ratios read from the team's chart of that table (about 0.5% precision).",
    "affected_regions": {
      "normal": [],
      "mild": ["hippocampus", "temporal", "parietal"],
      "moderate": ["hippocampus", "temporal", "parietal", "frontal"],
      "severe": ["hippocampus", "temporal", "parietal", "frontal", "occipital"],
      "whole_head": ["white_matter", "csf"],
      "source": "Order of spread as used by Saied et al. in their CST head models and listed by Shehab et al. (Table 7)."
    },
    "results_moderate": {
      "field_change_antenna_F_dB": {"skin_and_skull": "about 0", "csf": "under 1", "grey_matter": "about -7", "white_matter": "about -13", "deep_grey_matter": "about -22"},
      "solver_vs_cst_healthy": "median difference below 0.7 dB for each of the eight antennas",
      "dbim_estimate": "CSF level 2.4 on the 0-3 scale for the case built at 2 (Moderate), from the S-parameters alone",
      "composite_map_error": "median error under 2 dB in every tissue layer",
      "source": "Team's CST and FDTD study (appendix deck), 3.5 GHz, 8 antennas, 0.5 W per port."
    }
  }
}
json.dump(data, open(sys.argv[1], "w"), indent=1, ensure_ascii=False)
print("wrote", sys.argv[1])
for t in tissues: print(t, tissues[t])
