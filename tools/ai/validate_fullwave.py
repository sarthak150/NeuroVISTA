"""Stage 2 of the model build: full-wave (nonlinear) runs of the validation
cases defined in build_model.cases(), with the same solver settings as the
baseline. Writes tools/ai/build/fullwave_cases.npz: features (36, 3) per case.
These are the "truth" the linear AI model is tested against.
Run from the repository root (about 5 minutes per case on two cores):
    python tools/ai/validate_fullwave.py [case ...]
"""
import os, sys, time
import numpy as np
from scipy import ndimage

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import headmodel as hm   # noqa: E402
import forward as fw     # noqa: E402
import build_model as bm  # noqa: E402


def main(only=None):
    t0 = time.time()
    log = lambda *a: print(f"[{time.time() - t0:6.0f} s]", *a, flush=True)
    H = hm.Head(dx=1.5, patch_cells=6)
    for A in H.antennas:
        A["feed"] = (A["c"][A["u"]] + bm.FEED_OFFSET, A["c"][A["v"]])
    dsk = ndimage.distance_transform_edt(H.lab != hm.SKULL, sampling=H.dx)
    cs = bm.cases(H, dsk)
    path = os.path.join(bm.BUILD, "fullwave_cases.npz")
    done = dict(np.load(path)) if os.path.exists(path) else {}
    for name, (e, s, truth, shift) in cs.items():
        if only and name not in only:
            continue
        if name in done:
            log(f"{name}: already done")
            continue
        log(f"{name}: running")
        r = fw.simulate(H, eps=e, sig=s, antenna_shift=shift, log=log)
        done[name] = fw.features(r["S"])
        np.savez_compressed(path, **done)
        log(f"{name}: saved")
    return done


if __name__ == "__main__":
    main(sys.argv[1:] or None)
