"""Checks of the FDTD solver: passivity, reciprocity, and the Born sensitivity
(the formula the AI model's Jacobians use) against a direct re-simulation.
Run: python tools/ai/tests/test_fdtd.py   (about a minute on two cores)."""
import os, sys
import numpy as np
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import fdtd

DX = 1.5e-3
FREQS = np.array([3.3e9, 3.5e9, 3.7e9])


def scene(extra=None):
    n = 44
    eps = np.ones((n, n, n), np.float32)
    sig = np.zeros((n, n, n), np.float32)
    eps[:, :, :20] = 40.0          # lossy half-space below z = 20 cells
    sig[:, :, :20] = 2.0
    eps[18:26, 18:26, 10:16] = 55.0  # a buried inclusion
    sig[18:26, 18:26, 10:16] = 3.0
    if extra is not None:
        extra(eps, sig)
    pec = [np.zeros((n + 1,) * 3, bool) for _ in range(3)]
    # two horizontal dipoles (along x) at z = 23, 3 mm above the surface
    for (cj) in (16, 28):
        for di in (-3, -2, -1, 1, 2, 3):
            pec[0][22 + di, cj, 23] = True
    sim = fdtd.Sim(eps, sig, DX, pec=pec, n_abs=8)
    sim.add_port(0, 22, 16, 23)
    sim.add_port(0, 22, 28, 23)
    return sim, eps, sig


def smatrix(sim, fields=False, box=None):
    S = np.zeros((len(FREQS), 2, 2), complex)
    F = []
    for s in range(2):
        rec = sim.run(s, 4.0e-9, field_freqs=FREQS if fields else (), box=box)
        a, b = fdtd.port_waves(rec, sim.ports, FREQS)
        S[:, :, s] = b / a[:, None]
        if fields:
            F.append(fdtd.normalised_fields(rec, FREQS))
        assert rec["tail"] < 2e-3, rec["tail"]
    return S, F


def main():
    box = (0, 44, 0, 44, 0, 44)
    sim, eps, sig = scene()
    S, F = smatrix(sim, fields=True, box=box)
    print("|S11| dB", np.round(20 * np.log10(abs(S[:, 0, 0])), 2), " |S21| dB", np.round(20 * np.log10(abs(S[:, 1, 0])), 2))
    recip = np.max(abs(S[:, 0, 1] - S[:, 1, 0]) / abs(S[:, 1, 0]))
    power = np.max(np.sum(abs(S) ** 2, axis=1))
    print("reciprocity rel. error", recip, " max column power", power)
    assert recip < 0.02 and power < 1.0
    # Born check: raise eps by 1.5 and sigma by 0.08 S/m in a 3x3x3 block inside the half-space
    blk = (slice(20, 23), slice(20, 23), slice(16, 19))
    de, ds = 1.5, 0.08

    def bump(e, s):
        e[blk] += de
        s[blk] += ds
    sim2, _, _ = scene(bump)
    S2, _ = smatrix(sim2)
    dS = S2 - S
    w = np.zeros(len(FREQS), complex)
    for (pi, pj) in ((0, 0), (1, 0)):
        prod = fdtd.cell_products(F[pi], F[pj])  # (nf, 44, 44, 44)
        for fi, f in enumerate(FREQS):
            om = 2 * np.pi * f
            dec = de - 1j * ds / (om * fdtd.EPS0)
            w[fi] = -1j * om * fdtd.EPS0 / 2 * dec * prod[fi][blk].sum() * DX ** 3
        rel = abs(w - dS[:, pj, pi]) / abs(dS[:, pj, pi])
        print(f"S{pj+1}{pi+1}: FD", np.round(dS[:, pj, pi], 6), " Born", np.round(w, 6), " rel.err", np.round(rel, 3))
        assert np.all(rel < 0.08), rel
    print("FDTD checks passed")


if __name__ == "__main__":
    main()
