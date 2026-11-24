"""Tertiary folds: Gray-Scott reaction-diffusion on the hemisphere mesh,
anchored to the primary sulci so the extra folds run alongside them."""
import sys, numpy as np
import os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from paths import BUILD, SITE
from scipy import sparse
from atlas_geom import edges_of

def laplacian(P, faces):
    E = edges_of(faces)
    L = np.linalg.norm(P[E[:, 0]] - P[E[:, 1]], axis=1)
    w = 1.0 / np.maximum(L, 1e-6) ** 2
    n = len(P)
    W = sparse.coo_matrix((np.r_[w, w], (np.r_[E[:, 0], E[:, 1]], np.r_[E[:, 1], E[:, 0]])), shape=(n, n)).tocsr()
    deg = np.asarray(W.sum(axis=1)).ravel()
    Dinv = sparse.diags(1.0 / deg)
    return (Dinv @ W) - sparse.eye(n), np.median(L)

def run(P, faces, primary, wall, seed, iters=8000, F=0.055, k=0.062, Da=1.0, Db=0.5, scale=1.0, force_iters=1200):
    Lap, h = laplacian(P, faces)
    rng = np.random.RandomState(seed)
    n = len(P)
    a = np.ones(n); b = np.zeros(n)
    b[rng.rand(n) < 0.04] = 0.25
    # slowly varying feed and kill rates mix stripes with branching mazes
    ph = rng.rand(6) * 6.283
    x, y, z = P[:, 0] / 23.0, P[:, 1] / 29.0, P[:, 2] / 19.0
    wob = (np.sin(x + ph[0]) * np.sin(y * 1.3 + ph[1]) + np.sin(z * 1.1 + ph[2]) * np.cos(y + ph[3])) / 2
    Fv = F + 0.0035 * wob
    kv = k + 0.0012 * np.sin(x * 0.8 + y * 0.6 + ph[4])
    force = primary > 0.6
    dt = 1.0
    for it in range(iters):
        la = Lap @ a; lb = Lap @ b
        abb = a * b * b
        a += dt * (Da * scale * la - abb + Fv * (1 - a))
        b += dt * (Db * scale * lb + abb - (Fv + kv) * b)
        if it < force_iters:
            b[force] = 0.3; a[force] = 0.5
        b[wall] = 0.0; a[wall] = 1.0
    lo, hi = np.percentile(b, [5, 97])
    return np.clip((b - lo) / (hi - lo), 0, 1)

def tertiary_depth(v, primary, wall):
    s = np.clip((v - 0.5) / (0.95 - 0.5), 0, 1)
    s = s * s * (3 - 2 * s)
    t = 0.5 * s * (1 - 0.7 * np.clip(primary / 0.5, 0, 1))
    t[wall] = 0
    return t

if __name__ == "__main__":
    d = np.load(sys.argv[1])
    seed = int(sys.argv[3]) if len(sys.argv) > 3 else 1
    wall = d["lab"] == d["lab"].max()
    v = run(d["P0"], d["faces"], d["depth"], wall, seed)
    t = v ** 1.5
    # tertiary folds are shallower than the named sulci and fade on the medial wall
    tert = 0.62 * t * (1 - 0.6 * np.clip(d["depth"] / 0.6, 0, 1))
    tert[wall] = 0
    np.savez_compressed(sys.argv[2], tert=tert)
    print("tertiary mean", tert.mean().round(3), ">0.3", int((tert > 0.3).sum()))
