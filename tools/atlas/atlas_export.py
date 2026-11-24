"""Build the full atlas (both hemispheres, cerebellum, brainstem, hippocampi,
electrodes, antennas) and write assets/js/brain-atlas-data.js."""
import sys, json, base64, numpy as np
import os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from paths import BUILD, SITE
from scipy.spatial import cKDTree
import atlas_build as AB
from atlas_geom import icosphere, raycast, ell, smin, smax, vertex_normals, edges_of
from atlas_tertiary import run as gray_scott, tertiary_depth

FOLD_MM = 8.0

def smooth_field(f, faces, amount=0.3, iters=1):
    E = edges_of(faces)
    n = len(f)
    for _ in range(iters):
        s = np.zeros(n); c = np.zeros(n)
        np.add.at(s, E[:, 0], f[E[:, 1]]); np.add.at(c, E[:, 0], 1)
        np.add.at(s, E[:, 1], f[E[:, 0]]); np.add.at(c, E[:, 1], 1)
        f = (1 - amount) * f + amount * s / c
    return f

def hemisphere(right, seed):
    AB.set_side(right)
    dirs, faces, r0, P0, N0, depth, which = AB.build()
    wall = AB.medial_wall(P0)
    lab, keys = AB.labels(P0, faces, depth, wall)
    v = gray_scott(P0, faces, depth, wall, seed)
    tert = tertiary_depth(v, depth, wall)
    final = np.maximum(depth, tert)
    final[wall] = 0.15
    final = smooth_field(final, faces, 0.35, 1)
    return dict(dirs=dirs, faces=faces, r0=r0, P0=P0, N0=N0, depth=final, primary=depth, lab=lab, keys=keys, center=AB.SIDE["center"].copy())

def cerebellum_sdf(p):
    a = ell(p, (-23, -63, -40), (27, 25, 21))
    b = ell(p, (23, -63, -40), (27, 25, 21))
    d = smin(a, b, 12)
    d = smax(d, p[..., 2] + 23.0, 5)          # flat top under the tentorium
    return d

CB_CENTER = np.array([0.0, -60.0, -40.0])

def cerebellum(level=5):
    dirs, faces = icosphere(level)
    r0, _ = raycast(cerebellum_sdf, CB_CENTER, dirs)
    P0 = CB_CENTER + dirs * r0[:, None]
    q = P0 - np.array([0.0, -50.0, -32.0])
    ang = np.arctan2(q[:, 2], q[:, 1])           # angle in the sagittal plane
    rad = np.hypot(q[:, 1], q[:, 2])
    s = ang * rad
    folia = 0.5 + 0.5 * np.cos(2 * np.pi * s / 5.2 + 0.6 * np.sin(P0[:, 0] / 9.0))
    depth = 0.42 * folia ** 2
    fissure = np.exp(-((ang - (-0.55)) * rad / 2.2) ** 2)       # horizontal fissure
    depth = np.maximum(depth, 0.9 * fissure)
    vermis = np.exp(-(P0[:, 0] / 4.0) ** 2) * (P0[:, 1] < -66)
    depth = np.maximum(depth, 0.7 * vermis)
    top = P0[:, 2] > -24.5
    depth[top] *= 0.25
    return dict(dirs=dirs, faces=faces, r0=r0, depth=depth, center=CB_CENTER)

def tube(path, radii, segs=20):
    path = np.asarray(path, float); radii = np.asarray(radii, float)
    pts, faces = [], []
    n = len(path)
    for i in range(n):
        t = path[min(i + 1, n - 1)] - path[max(i - 1, 0)]
        t /= np.linalg.norm(t)
        a = np.array([1.0, 0, 0]) if abs(t[0]) < 0.9 else np.array([0, 1.0, 0])
        u = np.cross(t, a); u /= np.linalg.norm(u)
        v = np.cross(t, u)
        for k in range(segs):
            th = 2 * np.pi * k / segs
            pts.append(path[i] + radii[i] * (np.cos(th) * u + np.sin(th) * v))
    for i in range(n - 1):
        for k in range(segs):
            a, b = i * segs + k, i * segs + (k + 1) % segs
            c, d = a + segs, b + segs
            faces += [[a, c, b], [b, c, d]]
    # caps
    pts = np.array(pts)
    c0 = len(pts); pts = np.vstack([pts, path[0], path[-1]])
    for k in range(segs):
        faces.append([c0, k, (k + 1) % segs])
        base = (n - 1) * segs
        faces.append([c0 + 1, base + (k + 1) % segs, base + k])
    faces = np.array(faces)
    # make sure triangles face outwards
    cen = pts[:-2].mean(0)
    N = np.cross(pts[faces[:, 1]] - pts[faces[:, 0]], pts[faces[:, 2]] - pts[faces[:, 0]])
    return pts, faces

def curve(points, n):
    points = np.asarray(points, float)
    t = np.linspace(0, 1, len(points))
    tt = np.linspace(0, 1, n)
    return np.stack([np.interp(tt, t, points[:, k]) for k in range(3)], 1)

def b64(a):
    return base64.b64encode(np.ascontiguousarray(a).tobytes()).decode()

if __name__ == "__main__":
    out_js, out_json = sys.argv[1], sys.argv[2]
    L = hemisphere(False, 1)
    R = hemisphere(True, 2)
    CB = cerebellum()
    print("hemispheres", len(L["P0"]), len(R["P0"]), "cerebellum", len(CB["r0"]))
    np.savez_compressed(os.path.join(BUILD, "model.npz"),
        Lr0=L["r0"], Ldepth=L["depth"], Llab=L["lab"], Rr0=R["r0"], Rdepth=R["depth"], Rlab=R["lab"],
        CBr0=CB["r0"], CBdepth=CB["depth"])
    keys = L["keys"]
    assert keys == R["keys"]
    # brainstem and hippocampi
    bs_path = curve([(0, -14, -6), (0, -20, -18), (0, -24, -30), (0, -30, -44), (0, -36, -58), (0, -40, -70)], 14)
    bs_r = np.interp(np.linspace(0, 1, 14), [0, 0.25, 0.45, 0.7, 1], [11, 12, 15, 10, 8.5])
    hp_path = curve([(-21, -6, -22), (-26, -16, -17), (-29, -28, -10), (-27, -38, -2), (-20, -42, 4)], 12)
    hp_r = np.interp(np.linspace(0, 1, 12), [0, 0.2, 0.7, 1], [6.5, 6.0, 4.2, 2.8])
    bsP, bsF = tube(bs_path, bs_r, 22)
    hlP, hlF = tube(hp_path, hp_r, 14)
    hrP = hlP * np.array([-1.0, 1, 1]); hrF = hlF[:, [0, 2, 1]]
    meta = {"keys": keys, "foldMM": FOLD_MM, "level": 6, "cbLevel": 5,
            "left": {"center": L["center"].tolist()}, "right": {"center": R["center"].tolist()}, "cerebellum": {"center": CB["center"].tolist()}}
    js = {
        "meta": meta,
        "left": {"r0": b64(np.round(L["r0"] * 400).astype(np.uint16)), "depth": b64(np.round(np.clip(L["depth"], 0, 1) * 255).astype(np.uint8)), "label": b64(L["lab"].astype(np.uint8))},
        "right": {"r0": b64(np.round(R["r0"] * 400).astype(np.uint16)), "depth": b64(np.round(np.clip(R["depth"], 0, 1) * 255).astype(np.uint8)), "label": b64(R["lab"].astype(np.uint8))},
        "cerebellum": {"r0": b64(np.round(CB["r0"] * 400).astype(np.uint16)), "depth": b64(np.round(np.clip(CB["depth"], 0, 1) * 255).astype(np.uint8))},
        "brainstem": {"pos": np.round(bsP, 2).ravel().tolist(), "idx": bsF.ravel().tolist()},
        "hippocampusL": {"pos": np.round(hlP, 2).ravel().tolist(), "idx": hlF.ravel().tolist()},
        "hippocampusR": {"pos": np.round(hrP, 2).ravel().tolist(), "idx": hrF.ravel().tolist()},
    }
    json.dump({"meta": meta}, open(out_json, "w"))
    with open(out_js, "w") as f:
        f.write("/* Neuro-VISTA brain atlas geometry (generated by tools/atlas_export.py).\n"
                "   Radii are uint16 in 1/400 mm, fold depth uint8 (0-255 = 0-" + str(FOLD_MM) + " mm), labels uint8 index into meta.keys. */\n")
        f.write("window.NV_ATLAS_GEOMETRY = " + json.dumps(js, separators=(",", ":")) + ";\n")
    import os
    print("js size", os.path.getsize(out_js) // 1024, "KB")
