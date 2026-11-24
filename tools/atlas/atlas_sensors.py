"""Electrode (10-20 / 10-10, 24 channels) and antenna positions on the atlas."""
import sys, json, numpy as np
import os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from paths import BUILD, SITE
from atlas_geom import icosphere, vertex_normals, hemi_sdf, raycast, HEMI_CENTER

FOLD_MM = 8.0
m = np.load(os.path.join(BUILD, "model.npz"))
dirs, faces = icosphere(6)
keys = json.load(open(os.path.join(BUILD, "meta.json")))["meta"]["keys"]
H = {}
for side, c in (("L", HEMI_CENTER), ("R", HEMI_CENTER * np.array([-1.0, 1, 1]))):
    r0 = m[side + "r0"]; dep = m[side + "depth"]; lab = m[side + "lab"]
    P0 = c + dirs * r0[:, None]
    N0 = vertex_normals(P0, faces)
    P1 = P0 - (dep * FOLD_MM)[:, None] * N0
    H[side] = dict(P0=P0, P1=P1, lab=lab)

def brain_sdf(p):
    return np.minimum(hemi_sdf(p), hemi_sdf(p * np.array([-1.0, 1, 1])))

def sph(az, el):
    a, e = np.radians(az), np.radians(el)
    return np.array([np.sin(a) * np.cos(e), np.cos(a) * np.cos(e), np.sin(e)])

def midpoint(a, b):
    v = sph(*a) + sph(*b)
    v /= np.linalg.norm(v)
    return v

E = {
 "Fp1": (-18, 18), "Fpz": (0, 18), "Fp2": (18, 18), "F7": (-54, 18), "F8": (54, 18),
 "Fz": (0, 54), "FCz": (0, 72), "Cz": (0, 90), "CPz": (180, 72), "Pz": (180, 54), "POz": (180, 36), "Oz": (180, 18),
 "T7": (-90, 18), "T8": (90, 18), "C3": (-90, 54), "C4": (90, 54),
 "P7": (-126, 18), "P8": (126, 18), "O1": (-162, 18), "O2": (162, 18),
}
dirsE = {k: sph(*v) for k, v in E.items()}
dirsE["F3"] = midpoint(E["F7"], E["Fz"]); dirsE["F4"] = midpoint(E["F8"], E["Fz"])
dirsE["P3"] = midpoint(E["P7"], E["Pz"]); dirsE["P4"] = midpoint(E["P8"], E["Pz"])
ORDER = ["Fp1", "Fpz", "Fp2", "F7", "F3", "Fz", "F4", "F8", "FCz", "T7", "C3", "Cz", "C4", "T8", "CPz", "P7", "P3", "Pz", "P4", "P8", "POz", "O1", "Oz", "O2"]
ANT = {"1": ("F", 0, 24), "2": ("R1", 90, 24), "3": ("B", 180, 24), "4": ("L1", -90, 24),
       "5": ("crown, front right", 45, 62), "6": ("crown, back right", 135, 62), "7": ("crown, back left", -135, 62), "8": ("crown, front left", -45, 62)}

def cast(u, head_c, radii):
    d = u * np.array(radii, float)
    d /= np.linalg.norm(d)
    r, ok = raycast(brain_sdf, np.array(head_c, float), d[None, :], rmax=220)
    assert ok[0], "ray missed the brain"
    return d, np.array(head_c, float) + d * r[0]

def place(u, head_c, radii, offset):
    if abs(u[0]) < 1e-9:
        # midline: rays 5 degrees either side; cortex from the left one, scalp centred
        for off in (0.2, 0.28, 0.36):
            try:
                ul = u + np.array([-off, 0, 0]); ul /= np.linalg.norm(ul)
                ur = u + np.array([off, 0, 0]); ur /= np.linalg.norm(ur)
                dl, hl = cast(ul, head_c, radii)
                dr, hr = cast(ur, head_c, radii)
                break
            except AssertionError:
                continue
        d = (dl + dr) / np.linalg.norm(dl + dr)
        hit = hl
        scalp = 0.5 * (hl + dl * offset + hr + dr * offset)
        scalp[0] = 0.0
        surface = 0.5 * (hl + hr)
        surface[0] = 0.0
        side = "L"
    else:
        d, hit = cast(u, head_c, radii)
        side = "L" if hit[0] < 0 else "R"
        scalp = hit + d * offset
        surface = hit
    h = H[side]
    i = int(np.argmin(np.linalg.norm(h["P0"] - hit, axis=1)))
    return dict(dir=d, base=hit, cortex=h["P1"][i], region=keys[int(h["lab"][i])], side=side, scalp=scalp, surface=surface + d * 2.5)

def solve(head_c, radii, verbose=True):
    out = {}
    for k in ORDER:
        out[k] = place(dirsE[k], head_c, radii, 14.0)
    if verbose:
        for k in ORDER:
            o = out[k]
            print(f"{k:4s} {o['side']} {o['region']:20s} hit {np.round(o['base'], 1)} cortex {np.round(o['cortex'], 1)} scalp {np.round(o['scalp'], 1)}")
    return out

if __name__ == "__main__":
    head_c = np.array([float(x) for x in sys.argv[1].split(",")])
    radii = [float(x) for x in sys.argv[2].split(",")]
    res = solve(head_c, radii)
    ants = {}
    for k, (name, az, el) in ANT.items():
        o = place(sph(az, el), head_c, radii, 20.0)
        ants[k] = dict(name=name, scalp=np.round(o["scalp"], 1).tolist(), surface=np.round(o["surface"] + o["dir"] * 4.0, 1).tolist(), cortex=np.round(o["cortex"], 1).tolist(), region=o["region"], side=o["side"])
        print("antenna", k, name, o["region"], np.round(o["scalp"], 1))
    if len(sys.argv) > 3:
        json.dump({"electrodes": {k: dict(scalp=np.round(v["scalp"], 1).tolist(), surface=np.round(v["surface"], 1).tolist(), cortex=np.round(v["cortex"], 1).tolist(), region=v["region"], side=v["side"]) for k, v in res.items()},
                   "antennas": ants, "head": {"center": head_c.tolist(), "radii": radii}}, open(sys.argv[3], "w"), indent=1)
