import sys, json, numpy as np
import os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from paths import BUILD, SITE
from scipy.spatial import cKDTree
from scipy import sparse
from scipy.sparse.csgraph import dijkstra
from atlas_geom import *
from atlas_sulci import SULCI, SEEDS

LEVEL = int(sys.argv[2]) if (__name__ == "__main__" and len(sys.argv) > 2) else 6

SIDE = {"sdf": hemi_sdf, "center": HEMI_CENTER, "mirror": False}

def set_side(right):
    if right:
        SIDE.update(sdf=lambda p: hemi_sdf(p * np.array([-1.0, 1.0, 1.0])), center=HEMI_CENTER * np.array([-1.0, 1, 1]), mirror=True)
    else:
        SIDE.update(sdf=hemi_sdf, center=HEMI_CENTER, mirror=False)

def mir(points):
    pts = np.asarray(points, float)
    return pts * np.array([-1.0, 1, 1]) if SIDE["mirror"] else pts

def project(points):
    pts = mir(points)
    C = SIDE["center"]
    d = pts - C
    d /= np.linalg.norm(d, axis=1, keepdims=True)
    r, _ = raycast(SIDE["sdf"], C, d)
    return C + d * r[:, None]

def resample(poly, step=0.8):
    poly = np.asarray(poly, float)
    out = [poly[0]]
    for a, b in zip(poly[:-1], poly[1:]):
        n = max(1, int(np.ceil(np.linalg.norm(b - a) / step)))
        for k in range(1, n + 1):
            out.append(a + (b - a) * k / n)
    return np.array(out)

def build():
    dirs, faces = icosphere(LEVEL)
    C = SIDE["center"]
    r0, _ = raycast(SIDE["sdf"], C, dirs)
    P0 = C + dirs * r0[:, None]
    N0 = vertex_normals(P0, faces)
    tree = cKDTree(P0)
    depth = np.zeros(len(P0))
    which = np.full(len(P0), -1)
    for si, (name, pts, d, w) in enumerate(SULCI):
        first = project(pts)
        curve = resample(first, 2.0)
        curve = project(curve * (np.array([-1.0, 1, 1]) if SIDE["mirror"] else 1))
        curve = resample(curve, 0.6)
        t = np.linspace(0, 1, len(curve))
        taper = np.clip(np.minimum(t, 1 - t) / 0.12, 0, 1) ** 0.6
        ct = cKDTree(curve)
        near = tree.query_ball_point(curve, r=w * 3.2)
        idx = np.unique(np.concatenate([np.asarray(n, int) for n in near if len(n)]))
        dist, j = ct.query(P0[idx])
        val = d * (0.35 + 0.65 * taper[j]) * np.exp(-(dist / w) ** 2)
        upd = val > depth[idx]
        depth[idx[upd]] = val[upd]
        which[idx[upd & (val > 0.25)]] = si
    return dirs, faces, r0, P0, N0, depth, which

def medial_wall(P):
    y, z = P[:, 1], P[:, 2]
    e = ((y + 4) / 37) ** 2 + ((z - 9) / 17) ** 2
    return (np.abs(P[:, 0]) < 6) & (e < 1)

def labels(P0, faces, depth, wall):
    E = edges_of(faces)
    L = np.linalg.norm(P0[E[:, 0]] - P0[E[:, 1]], axis=1)
    dd = np.maximum(depth[E[:, 0]], depth[E[:, 1]])
    cost = L * (1 + 80 * dd ** 2)
    n = len(P0)
    G = sparse.coo_matrix((np.r_[cost, cost], (np.r_[E[:, 0], E[:, 1]], np.r_[E[:, 1], E[:, 0]])), shape=(n, n)).tocsr()
    tree = cKDTree(P0)
    seed_idx, seed_lab = [], []
    keys = [k for k, _ in SEEDS]
    for li, (k, pts) in enumerate(SEEDS):
        for p in project(pts):
            seed_idx.append(int(tree.query(p)[1])); seed_lab.append(li)
    dist, pred, src = dijkstra(G, indices=seed_idx, min_only=True, return_predecessors=True)
    lut = dict(zip(seed_idx, seed_lab))
    lab = np.array([lut[s] for s in src])
    lab[wall] = len(keys)
    return lab, keys + ["medial_wall"]

if __name__ == "__main__":
    out = sys.argv[1]
    dirs, faces, r0, P0, N0, depth, which = build()
    wall = medial_wall(P0)
    lab, keys = labels(P0, faces, depth, wall)
    np.savez_compressed(out, dirs=dirs, faces=faces, r0=r0, P0=P0, N0=N0, depth=depth, which=which, lab=lab, keys=np.array(keys))
    print("vertices", len(P0), "depth>0.5:", int((depth > 0.5).sum()), "labels", np.bincount(lab).tolist())
