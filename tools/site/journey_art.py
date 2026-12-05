"""Illustrations for journey steps 1 to 12 (design, simulation and hardware).

Usage: python3 journey_art.py preview.html   writes a sheet of all twelve drawings.

Each is a standalone inline SVG (viewBox 640 x 400) in the site's palette. They show what a
step achieved, not how: no sketches, CAD sheets, boards or simulation figures from the project.
"""
import math

INK = "#2d2a2e"
MUTED = "#8a838d"
ORCHID = "#c985b4"
ORCHID_DEEP = "#8a3b76"
SAGE = "#d5de90"
OLIVE = "#8d9a3c"
OLIVE_DEEP = "#5c6820"
PERI = "#b5c6e5"
PERI_DEEP = "#4d5f8f"

BG = {"design": "#eef2f9", "simulation": "#f5f7e3", "hardware": "#f8eff5"}


def svg(chapter, label, body):
    return (
        f'<svg class="art" viewBox="0 0 640 400" role="img" aria-label="{label}">'
        f'<rect class="art__bg" width="640" height="400" rx="14" fill="{BG[chapter]}"/>'
        f"{body}</svg>"
    )


def head_side(x, y, s=1.0, extra=""):
    """A stylised head in profile, facing left, about 230 x 290 at s = 1."""
    p = (
        "M205 290 C202 255 214 230 226 206 C248 160 246 78 180 40 C130 12 64 24 46 82 "
        "C40 102 43 118 38 132 L20 166 C18 171 22 174 30 175 L36 176 C34 184 38 189 33 196 "
        "C38 200 37 206 41 212 C44 230 60 242 84 240 C104 238 114 254 116 290"
    )
    return (
        f'<g transform="translate({x} {y}) scale({s})">'
        f'<path d="{p}" fill="#fff" stroke="{INK}" stroke-width="{2.4 / s:.2f}" stroke-linejoin="round" stroke-linecap="round"/>'
        f'<path d="M150 150 c10 -6 22 4 18 18 c-3 10 -14 12 -18 6" fill="none" stroke="{INK}" stroke-width="{1.8 / s:.2f}" stroke-linecap="round"/>'
        f"{extra}</g>"
    )


def text(x, y, t, anchor="middle", cls="art__t", fill=None):
    f = f' fill="{fill}"' if fill else ""
    return f'<text class="{cls}" x="{x}" y="{y}" text-anchor="{anchor}"{f}>{t}</text>'


def lobe_brain(x, y, s, fills):
    """A lateral brain outline split into four lobes; fills = dict lobe -> colour."""
    outline = "M30 110 C20 70 50 30 100 22 C150 12 200 20 228 46 C252 68 256 100 246 124 C238 144 214 152 196 150 C190 168 168 176 146 168 C120 178 86 176 70 160 C44 156 32 136 30 110 Z"
    frontal = "M30 110 C20 70 50 30 100 22 C112 20 124 19 132 20 C128 52 120 80 112 104 C90 104 60 112 30 110 Z"
    parietal = "M132 20 C170 16 206 26 228 46 C236 54 242 64 245 74 C214 80 186 92 168 108 C150 104 128 104 112 104 C120 80 128 52 132 20 Z"
    occipital = "M245 74 C254 96 254 112 246 124 C238 144 214 152 196 150 C190 136 178 120 168 108 C186 92 214 80 245 74 Z"
    temporal = "M30 110 C60 112 90 104 112 104 C128 104 150 104 168 108 C178 120 190 136 196 150 C190 168 168 176 146 168 C120 178 86 176 70 160 C44 156 32 136 30 110 Z"
    out = f'<g transform="translate({x} {y}) scale({s})">'
    for name, d in (("frontal", frontal), ("parietal", parietal), ("occipital", occipital), ("temporal", temporal)):
        out += f'<path d="{d}" fill="{fills.get(name, "#fff")}" stroke="{INK}" stroke-width="{1.4 / s:.2f}" stroke-linejoin="round"/>'
    out += f'<path d="{outline}" fill="none" stroke="{INK}" stroke-width="{2.2 / s:.2f}" stroke-linejoin="round"/>'
    out += f'<ellipse cx="150" cy="132" rx="16" ry="7" fill="{fills.get("hippocampus", "#fff")}" stroke="{INK}" stroke-width="{1.2 / s:.2f}" transform="rotate(-12 150 132)"/>'
    return out + "</g>"


def art_sketch():
    nodes = ""
    for i, a in enumerate(range(200, 341, 28)):
        r = math.radians(a)
        cx, cy = 300 + 132 * math.cos(r), 200 + 118 * math.sin(r)
        nodes += f'<circle cx="{cx:.1f}" cy="{cy:.1f}" r="7" fill="{ORCHID}" stroke="{INK}" stroke-width="1.6"/>'
    sensors = ""
    for a in (232, 270, 308):
        r = math.radians(a)
        cx, cy = 300 + 146 * math.cos(r), 200 + 130 * math.sin(r)
        sensors += f'<rect x="{cx - 15:.1f}" y="{cy - 15:.1f}" width="30" height="30" rx="3" fill="{SAGE}" stroke="{INK}" stroke-width="1.6" transform="rotate({a - 270} {cx:.1f} {cy:.1f})"/>'
    body = (
        # construction lines, as on a sketch page
        f'<g stroke="{PERI}" stroke-width="1.2" stroke-dasharray="5 6" fill="none">'
        f'<line x1="120" y1="200" x2="520" y2="200"/><line x1="300" y1="40" x2="300" y2="370"/>'
        f'<ellipse cx="300" cy="200" rx="150" ry="134"/></g>'
        + head_side(186, 62, 1.0)
        + f'<path d="M168 200 A132 118 0 0 1 432 200" fill="none" stroke="{PERI_DEEP}" stroke-width="3" stroke-dasharray="2 7" stroke-linecap="round"/>'
        + nodes + sensors
        # a pencil
        + f'<g transform="translate(470 286) rotate(-38)"><rect x="0" y="0" width="120" height="18" rx="3" fill="{SAGE}" stroke="{INK}" stroke-width="1.8"/>'
        f'<path d="M0 0 L-22 9 L0 18 Z" fill="#fff" stroke="{INK}" stroke-width="1.8" stroke-linejoin="round"/><path d="M-22 9 L-14 6 L-14 12 Z" fill="{INK}"/>'
        f'<line x1="100" y1="0" x2="100" y2="18" stroke="{INK}" stroke-width="1.8"/></g>'
        + text(78, 56, "Electrodes", "start") + f'<circle cx="64" cy="51" r="6" fill="{ORCHID}" stroke="{INK}" stroke-width="1.4"/>'
        + text(78, 82, "Sensors", "start") + f'<rect x="58" y="71" width="12" height="12" rx="2" fill="{SAGE}" stroke="{INK}" stroke-width="1.4"/>'
    )
    return svg("design", "Illustration: a head in profile with a frame over it, electrodes and sensors marked along it, and a pencil.", body)


def art_mockup():
    skull = (
        f'<path d="M150 250 C120 180 150 92 250 72 C350 54 430 110 436 186 C440 226 424 250 404 262 L400 300 L300 306 C296 286 278 280 262 286 L230 296 C200 300 176 290 168 270 Z" '
        f'fill="#fff" stroke="{INK}" stroke-width="2.4" stroke-linejoin="round"/>'
        f'<circle cx="226" cy="214" r="22" fill="none" stroke="{INK}" stroke-width="2"/>'
        f'<path d="M190 262 l10 -14 l10 14" fill="none" stroke="{INK}" stroke-width="2" stroke-linejoin="round"/>'
    )
    panels = ""
    for x, y, rot in ((214, 96, -18), (292, 80, 2), (368, 104, 22), (404, 168, 64)):
        panels += f'<rect x="{x - 28}" y="{y - 20}" width="56" height="40" rx="3" fill="{SAGE}" fill-opacity=".9" stroke="{INK}" stroke-width="1.8" transform="rotate({rot} {x} {y})"/>'
    ruler = f'<rect x="150" y="332" width="300" height="26" rx="3" fill="#fff" stroke="{INK}" stroke-width="1.8"/>'
    for i in range(0, 31):
        h = 12 if i % 5 == 0 else 6
        ruler += f'<line x1="{150 + i * 10}" y1="332" x2="{150 + i * 10}" y2="{332 + h}" stroke="{INK}" stroke-width="1.2"/>'
    lens = (
        f'<circle cx="530" cy="150" r="64" fill="#fff" stroke="{INK}" stroke-width="2.4"/>'
        f'<line x1="483" y1="196" x2="436" y2="246" stroke="{INK}" stroke-width="5" stroke-linecap="round"/>'
        f'<rect x="508" y="126" width="44" height="34" rx="8" fill="{ORCHID}" stroke="{INK}" stroke-width="1.8"/>'
        f'<rect x="518" y="160" width="24" height="16" rx="3" fill="#fff" stroke="{INK}" stroke-width="1.8"/>'
    )
    body = skull + panels + ruler + lens + text(530, 248, "Electrode holder") + text(300, 386, "Size and comfort, checked on a model")
    return svg("design", "Illustration: paper panels laid on a skull model, a ruler below and a magnified electrode holder.", body)


def art_cad():
    # a dome of radius 150 seen slightly from the front: rim ellipse ry = 22
    cx, base, R, tilt = 300, 260, 150, 22
    def pt(theta, phi):
        # theta: around the rim (0 = right, 90 = front), phi: 0 at the apex, 90 at the rim
        t, f = math.radians(theta), math.radians(phi)
        return cx + R * math.cos(t) * math.sin(f), base - R * math.cos(f) + tilt * math.sin(t) * math.sin(f)
    grid = ""
    for theta in range(0, 181, 30):
        d = "M" + " L".join(f"{x:.1f} {y:.1f}" for x, y in (pt(theta, f) for f in range(0, 91, 5)))
        grid += f'<path d="{d}" fill="none" stroke="{PERI_DEEP}" stroke-width="1.2" stroke-opacity=".55"/>'
    for phi in (30, 50, 70):
        d = "M" + " L".join(f"{x:.1f} {y:.1f}" for x, y in (pt(t, phi) for t in range(0, 181, 6)))
        grid += f'<path d="{d}" fill="none" stroke="{PERI_DEEP}" stroke-width="1.2" stroke-opacity=".55"/>'
    rim = "M" + " L".join(f"{x:.1f} {y:.1f}" for x, y in (pt(t, 90) for t in range(0, 181, 4)))
    outline = "M" + " L".join(f"{x:.1f} {y:.1f}" for x, y in (pt(0, f) for f in range(90, -1, -5))) + " L" + " L".join(f"{x:.1f} {y:.1f}" for x, y in (pt(180, f) for f in range(0, 91, 5)))
    dome = f'<path d="{outline} Z" fill="#fff" stroke="none"/>' + grid + f'<path d="{outline}" fill="none" stroke="{INK}" stroke-width="2.4"/><path d="{rim}" fill="none" stroke="{INK}" stroke-width="2"/>'
    dots = ""
    for theta, phi in ((20, 80), (55, 80), (90, 80), (125, 80), (160, 80), (45, 50), (90, 45), (135, 50), (90, 15)):
        x, y = pt(theta, phi)
        dots += f'<circle cx="{x:.1f}" cy="{y:.1f}" r="7" fill="{ORCHID}" stroke="{INK}" stroke-width="1.6"/>'
    cursor = f'<path d="M500 120 L500 168 L512 156 L522 178 L530 174 L520 152 L536 152 Z" fill="#fff" stroke="{INK}" stroke-width="1.8" stroke-linejoin="round"/>'
    dim = (
        f'<path d="M156 312 L444 312" stroke="{INK}" stroke-width="1.4" marker-start="url(#art-arrow)" marker-end="url(#art-arrow)"/>'
        f'<line x1="150" y1="300" x2="150" y2="324" stroke="{INK}" stroke-width="1.2"/><line x1="450" y1="300" x2="450" y2="324" stroke="{INK}" stroke-width="1.2"/>'
    )
    body = (
        f'<defs><marker id="art-arrow" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 1 L9 5 L0 9 Z" fill="{INK}"/></marker></defs>'
        + dome + dots + cursor + dim + text(300, 346, "Electrode sites on the 10–20 layout")
    )
    return svg("design", "Illustration: a wireframe shell with electrode sites marked on the 10–20 layout and a pointer, as in CAD.", body)


def art_print():
    layers = ""
    for k in range(14):
        y = 300 - k * 12
        w = math.sqrt(max(0, 1 - (k / 14) ** 2)) * 150
        layers += f'<line x1="{300 - w:.1f}" y1="{y}" x2="{300 + w:.1f}" y2="{y}" stroke="{PERI_DEEP if k % 2 else INK}" stroke-width="5" stroke-linecap="round"/>'
    nozzle = (
        f'<line x1="120" y1="64" x2="520" y2="64" stroke="{INK}" stroke-width="3"/>'
        f'<rect x="308" y="44" width="70" height="44" rx="6" fill="{SAGE}" stroke="{INK}" stroke-width="2"/>'
        f'<path d="M330 88 L356 88 L346 112 L340 112 Z" fill="{INK}"/>'
        f'<path d="M343 112 L343 128" stroke="{ORCHID_DEEP}" stroke-width="3" stroke-linecap="round" stroke-dasharray="2 5"/>'
    )
    bed = f'<rect x="110" y="312" width="380" height="16" rx="4" fill="#fff" stroke="{INK}" stroke-width="2"/>'
    check = (
        f'<circle cx="540" cy="250" r="34" fill="#fff" stroke="{INK}" stroke-width="2"/>'
        f'<path d="M524 251 L536 263 L558 239" fill="none" stroke="{OLIVE_DEEP}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>'
    )
    body = nozzle + layers + bed + check + text(540, 306, "Fit checked") + text(300, 364, "Printed layer by layer")
    return svg("design", "Illustration: a print head building a dome shell layer by layer, and a tick for the fit check.", body)


def art_disease():
    stages = [
        ("Normal", {}),
        ("Mild", {"hippocampus": OLIVE, "temporal": SAGE, "parietal": SAGE}),
        ("Moderate", {"hippocampus": OLIVE, "temporal": SAGE, "parietal": SAGE, "frontal": SAGE}),
        ("Severe", {"hippocampus": OLIVE, "temporal": SAGE, "parietal": SAGE, "frontal": SAGE, "occipital": SAGE}),
    ]
    body = ""
    for i, (name, fills) in enumerate(stages):
        x = 26 + i * 152
        body += lobe_brain(x, 120, 0.56, fills) + text(x + 72, 244, name, cls="art__t art__t--strong")
    for i in range(3):
        x = 26 + i * 152 + 140
        body += f'<path d="M{x} 180 l14 0" stroke="{INK}" stroke-width="2" marker-end="url(#art-arrow2)"/>'
    body = (
        f'<defs><marker id="art-arrow2" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0 1 L9 5 L0 9 Z" fill="{INK}"/></marker></defs>'
        + body
        + f'<rect x="150" y="300" width="18" height="18" rx="3" fill="{SAGE}" stroke="{INK}" stroke-width="1.4"/>' + text(176, 314, "Tissue changed", "start")
        + f'<rect x="330" y="300" width="18" height="18" rx="3" fill="{OLIVE}" stroke="{INK}" stroke-width="1.4"/>' + text(356, 314, "Hippocampus, first", "start")
    )
    return svg("simulation", "Illustration: four brains from normal to severe, with the changed tissue spreading from the hippocampus to the temporal, parietal, frontal and occipital lobes.", body)


def art_head():
    layers = [("Skin", 150, 128, "#efd7cb"), ("Skull", 138, 116, "#f6f2e6"), ("CSF", 124, 102, "#d6e6f2"), ("Grey matter", 114, 92, SAGE), ("White matter", 88, 68, "#fbfbf3")]
    cx, cy = 270, 200
    body = ""
    for name, rx, ry, col in layers:
        body += f'<ellipse cx="{cx}" cy="{cy}" rx="{rx}" ry="{ry}" fill="{col}" stroke="{INK}" stroke-width="1.8"/>'
    # a dot in the middle of each layer, joined to its name on the right
    angles = (-60, -45, -30, -15, 10)
    for i, (name, rx, ry, _) in enumerate(layers):
        if i + 1 < len(layers):
            mrx, mry = (rx + layers[i + 1][1]) / 2, (ry + layers[i + 1][2]) / 2
        else:
            mrx, mry = rx / 2, ry / 2
        t = math.radians(angles[i])
        px, py = cx + mrx * math.cos(t), cy + mry * math.sin(t)
        y = 86 + i * 52
        body += f'<line x1="{px:.1f}" y1="{py:.1f}" x2="482" y2="{y}" stroke="{MUTED}" stroke-width="1.2"/>'
        body += f'<circle cx="{px:.1f}" cy="{py:.1f}" r="3" fill="{INK}"/>'
        body += text(490, y + 5, name, "start", "art__t art__t--strong")
    # an antenna on the left, sending waves in
    body += f'<rect x="44" y="182" width="26" height="36" rx="3" fill="{SAGE}" stroke="{INK}" stroke-width="1.8"/>'
    for k in range(3):
        body += f'<path d="M{80 + k * 11} {186 - k * 7} q14 {14 + k * 7} 0 {28 + k * 14}" fill="none" stroke="{OLIVE_DEEP}" stroke-width="2" stroke-linecap="round"/>'
    return svg("simulation", "Illustration: a head model in layers, skin, skull, CSF, grey and white matter, with an antenna sending waves in from the side.", body)


def art_solver():
    grid = ""
    for i in range(13):
        grid += f'<line x1="{60 + i * 24}" y1="60" x2="{60 + i * 24}" y2="340" stroke="{OLIVE}" stroke-opacity=".35" stroke-width="1"/>'
    for j in range(12):
        grid += f'<line x1="60" y1="{60 + j * 24 + 8}" x2="348" y2="{60 + j * 24 + 8}" stroke="{OLIVE}" stroke-opacity=".35" stroke-width="1"/>'
    waves = "".join(f'<circle cx="150" cy="200" r="{r}" fill="none" stroke="{OLIVE_DEEP}" stroke-width="{2.4 - r / 120:.2f}" stroke-opacity="{1 - r / 190:.2f}"/>' for r in range(24, 180, 26))
    clip = '<clipPath id="art-solver-clip"><rect x="60" y="60" width="288" height="280" rx="6"/></clipPath>'
    curve = lambda off: "M400 260 " + " ".join(f"L{400 + k * 4} {260 - 90 * math.exp(-((k - 25) / 9) ** 2) - 18 * math.sin(k / 5) + off:.1f}" for k in range(1, 51))
    body = (
        f'<defs>{clip}</defs><g clip-path="url(#art-solver-clip)"><rect x="60" y="60" width="288" height="280" fill="#fff"/>{grid}{waves}</g>'
        f'<rect x="60" y="60" width="288" height="280" rx="6" fill="none" stroke="{INK}" stroke-width="2"/>'
        f'<circle cx="150" cy="200" r="6" fill="{INK}"/>'
        f'<rect x="390" y="110" width="220" height="190" rx="8" fill="#fff" stroke="{INK}" stroke-width="2"/>'
        f'<path d="{curve(0)}" fill="none" stroke="{OLIVE_DEEP}" stroke-width="3"/>'
        f'<path d="{curve(4)}" fill="none" stroke="{ORCHID_DEEP}" stroke-width="2" stroke-dasharray="6 5"/>'
        f'<circle cx="582" cy="138" r="16" fill="{SAGE}" stroke="{INK}" stroke-width="1.6"/>'
        f'<path d="M574 138 l6 6 l11 -12" fill="none" stroke="{INK}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>'
        + f'<line x1="404" y1="326" x2="428" y2="326" stroke="{OLIVE_DEEP}" stroke-width="3"/>' + text(434, 331, "Own solver", "start")
        + f'<line x1="404" y1="350" x2="428" y2="350" stroke="{ORCHID_DEEP}" stroke-width="2" stroke-dasharray="6 5"/>' + text(434, 355, "Reference software", "start")
    )
    return svg("simulation", "Illustration: waves spreading from a source on a grid, and two matching curves with a tick: the team's solver against reference software.", body)


def art_inversion():
    ants = ""
    for k in range(8):
        a = math.radians(k * 45 + 22.5)
        x, y = 170 + 120 * math.cos(a), 200 + 120 * math.sin(a)
        ants += f'<rect x="{x - 12:.1f}" y="{y - 12:.1f}" width="24" height="24" rx="3" fill="{SAGE}" stroke="{INK}" stroke-width="1.6"/>'
    lines = ""
    pts = [(170 + 120 * math.cos(math.radians(k * 45 + 22.5)), 200 + 120 * math.sin(math.radians(k * 45 + 22.5))) for k in range(8)]
    for i in range(8):
        for j in range(i + 1, 8):
            if (j - i) in (3, 4):
                lines += f'<line x1="{pts[i][0]:.1f}" y1="{pts[i][1]:.1f}" x2="{pts[j][0]:.1f}" y2="{pts[j][1]:.1f}" stroke="{OLIVE}" stroke-width="1.2" stroke-opacity=".7"/>'
    head = f'<ellipse cx="170" cy="200" rx="92" ry="98" fill="#fff" stroke="{INK}" stroke-width="2"/>'
    loop = (
        f'<path d="M430 120 A90 90 0 1 1 430 280" fill="none" stroke="{INK}" stroke-width="2.4" marker-end="url(#art-arrow3)"/>'
        f'<path d="M430 280 A90 90 0 0 1 430 120" fill="none" stroke="{OLIVE_DEEP}" stroke-width="2.4" stroke-dasharray="4 6" marker-end="url(#art-arrow3)"/>'
    )
    labels = text(566, 96, "Compare with", "middle", "art__t") + text(566, 114, "the signals", "middle", "art__t") + text(566, 296, "Improve the", "middle", "art__t") + text(566, 314, "estimate", "middle", "art__t")
    arrow = f'<path d="M296 200 L370 200" stroke="{INK}" stroke-width="2.4" marker-end="url(#art-arrow3)"/>'
    est = lobe_brain(392, 146, 0.38, {"temporal": SAGE, "hippocampus": OLIVE})
    body = (
        f'<defs><marker id="art-arrow3" viewBox="0 0 10 10" refX="6" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 1 L9 5 L0 9 Z" fill="{INK}"/></marker></defs>'
        + head + lines + ants + arrow + est + loop + labels + text(170, 352, "Signals between antennas") + text(440, 352, "Estimated tissue change")
    )
    return svg("simulation", "Illustration: eight antennas around a head with signal paths between them, an estimate of tissue change, and a loop that compares and improves it.", body)


def art_maps():
    rings = ""
    cols = ["#eef3bf", "#d5de90", "#b9c862", "#8a9a38", "#64722a"]
    for i, (rx, ry) in enumerate(((150, 132), (124, 108), (100, 86), (76, 64), (48, 40))):
        rings += f'<ellipse cx="300" cy="206" rx="{rx}" ry="{ry}" fill="{cols[i]}" stroke="{INK}" stroke-width="1.4"/>'
    grad = (
        '<defs><linearGradient id="art-field" x1="0" y1="0" x2="1" y2="0">'
        '<stop offset="0" stop-color="#b4572a" stop-opacity=".75"/><stop offset=".55" stop-color="#e6a978" stop-opacity=".25"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>'
        '<clipPath id="art-map-clip"><ellipse cx="300" cy="206" rx="150" ry="132"/></clipPath></defs>'
    )
    overlay = f'<rect x="150" y="70" width="300" height="272" fill="url(#art-field)" clip-path="url(#art-map-clip)"/>'
    ant = f'<rect x="120" y="190" width="24" height="34" rx="3" fill="{SAGE}" stroke="{INK}" stroke-width="1.8"/>'
    legend = ""
    for i, c in enumerate(["#b4572a", "#e6a978", "#f6ece4"]):
        legend += f'<rect x="{470 + i * 45}" y="300" width="45" height="14" fill="{c}" stroke="{INK}" stroke-width="1"/>'
    body = grad + rings + overlay + ant + legend + text(470, 290, "Field strength", "start") + text(470, 336, "Strong", "start") + text(605, 336, "Weak", "end") + text(300, 382, "Layer by layer, healthy and diseased")
    return svg("simulation", "Illustration: a head cross-section in tissue layers, with the field from an antenna fading from strong to weak as it goes in.", body)


def art_sensors():
    head = (
        f'<ellipse cx="300" cy="206" rx="118" ry="140" fill="#fff" stroke="{INK}" stroke-width="2.4"/>'
        f'<path d="M286 68 L300 46 L314 68" fill="#fff" stroke="{INK}" stroke-width="2.2" stroke-linejoin="round"/>'
        f'<path d="M181 196 c-14 -2 -16 26 0 26" fill="none" stroke="{INK}" stroke-width="2"/><path d="M419 196 c14 -2 16 26 0 26" fill="none" stroke="{INK}" stroke-width="2"/>'
    )
    patches = ""
    ring = [(300, 72), (430, 206), (300, 342), (170, 206)]
    crown = [(358, 150), (358, 262), (242, 262), (242, 150)]
    for x, y in ring + crown:
        patches += (
            f'<rect x="{x - 20}" y="{y - 20}" width="40" height="40" rx="4" fill="{SAGE}" stroke="{INK}" stroke-width="1.8"/>'
            f'<rect x="{x - 10}" y="{y - 10}" width="20" height="20" rx="2" fill="{OLIVE}" stroke="{INK}" stroke-width="1.2"/>'
        )
    waves = "".join(f'<path d="M{448 + k * 14} {178 - k * 6} q16 28 0 56" fill="none" stroke="{OLIVE_DEEP}" stroke-width="2" stroke-linecap="round"/>' for k in range(3))
    body = head + patches + waves + text(520, 128, "8 sensors", "start", "art__t art__t--strong") + text(520, 148, "3.5 GHz", "start")
    return svg("hardware", "Illustration: a head seen from above with eight square patch sensors, four around the side and four over the crown, sending waves.", body)


def art_vna():
    board = (
        f'<circle cx="220" cy="200" r="120" fill="{SAGE}" stroke="{INK}" stroke-width="2.4"/>'
        f'<circle cx="220" cy="200" r="104" fill="none" stroke="{OLIVE_DEEP}" stroke-width="1.2" stroke-dasharray="3 6"/>'
        f'<rect x="186" y="166" width="68" height="68" rx="6" fill="{INK}"/>'
        + "".join(f'<line x1="{194 + k * 13}" y1="160" x2="{194 + k * 13}" y2="166" stroke="{INK}" stroke-width="3"/><line x1="{194 + k * 13}" y1="234" x2="{194 + k * 13}" y2="240" stroke="{INK}" stroke-width="3"/>' for k in range(5))
    )
    dim = (
        f'<defs><marker id="art-arrow4" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 1 L9 5 L0 9 Z" fill="{INK}"/></marker></defs>'
        f'<line x1="104" y1="350" x2="336" y2="350" stroke="{INK}" stroke-width="1.6" marker-start="url(#art-arrow4)" marker-end="url(#art-arrow4)"/>'
        f'<line x1="100" y1="200" x2="100" y2="362" stroke="{MUTED}" stroke-width="1" stroke-dasharray="3 4"/><line x1="340" y1="200" x2="340" y2="362" stroke="{MUTED}" stroke-width="1" stroke-dasharray="3 4"/>'
        + text(220, 340, "About 7 cm", cls="art__t art__t--strong")
    )
    sweep = "M400 140 " + " ".join(f"L{400 + k * 4} {140 + 150 / (1 + ((k - 26) / 6) ** 2):.1f}" for k in range(1, 51))
    plot = (
        f'<rect x="384" y="110" width="232" height="200" rx="8" fill="#fff" stroke="{INK}" stroke-width="2"/>'
        f'<path d="{sweep}" fill="none" stroke="{OLIVE_DEEP}" stroke-width="3"/>'
        + text(500, 334, "A sweep around 3.5 GHz")
    )
    return svg("hardware", "Illustration: a round circuit board about 7 cm across, and the frequency sweep it measures around 3.5 GHz.", board + dim + plot)


def art_eeg():
    def block(x, w, label, inner):
        return f'<rect x="{x}" y="160" width="{w}" height="80" rx="8" fill="#fff" stroke="{INK}" stroke-width="2"/>{inner}' + text(x + w / 2, 270, label, cls="art__t art__t--strong")
    arrow = lambda x: f'<path d="M{x} 200 l22 0" stroke="{INK}" stroke-width="2.2" marker-end="url(#art-arrow5)"/>'
    wave = lambda x0, amp: "M" + " ".join(f"{x0 + k * 2.4:.1f} {200 + amp * math.sin(k / 2.2) * math.sin(k / 9.0):.1f}" for k in range(24))
    body = (
        f'<defs><marker id="art-arrow5" viewBox="0 0 10 10" refX="6" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 1 L9 5 L0 9 Z" fill="{INK}"/></marker></defs>'
        f'<circle cx="60" cy="200" r="26" fill="{ORCHID}" stroke="{INK}" stroke-width="2"/>' + text(60, 270, "Electrode", cls="art__t art__t--strong")
        + arrow(92)
        + block(122, 90, "Amplify", f'<path d="M140 176 L140 224 L192 200 Z" fill="{ORCHID}" stroke="{INK}" stroke-width="1.8" stroke-linejoin="round"/>')
        + arrow(218)
        + block(248, 90, "Filter", f'<path d="{wave(264, 14)}" fill="none" stroke="{ORCHID_DEEP}" stroke-width="2.2"/>')
        + arrow(344)
        + block(374, 90, "Digitise", f'<path d="M390 222 h12 v-10 h12 v-12 h12 v-8 h12 v10 h12" fill="none" stroke="{ORCHID_DEEP}" stroke-width="2.4"/>')
        + arrow(470)
        + f'<rect x="500" y="166" width="68" height="68" rx="6" fill="{INK}"/>'
        + "".join(f'<line x1="{508 + k * 13}" y1="158" x2="{508 + k * 13}" y2="166" stroke="{INK}" stroke-width="3"/><line x1="{508 + k * 13}" y1="234" x2="{508 + k * 13}" y2="242" stroke="{INK}" stroke-width="3"/>' for k in range(5))
        + text(534, 270, "Process", cls="art__t art__t--strong")
        + text(320, 96, "Tens of microvolts at the scalp, for each of 24 channels")
    )
    return svg("hardware", "Illustration: an EEG signal chain, electrode, amplify, filter, digitise and process, for each of 24 channels.", body)


ART = {
    "sketch": art_sketch, "mockup": art_mockup, "cad": art_cad, "print": art_print,
    "disease": art_disease, "head": art_head, "solver": art_solver, "inversion": art_inversion, "maps": art_maps,
    "sensors": art_sensors, "vna": art_vna, "eeg-circuit": art_eeg,
}

if __name__ == "__main__":
    import sys
    out = sys.argv[1]
    cells = "".join(f'<figure><figcaption>{k}</figcaption>{f()}</figure>' for k, f in ART.items())
    page = f"""<!doctype html><meta charset="utf-8">
<style>body{{margin:20px;font-family:'DM Sans',Arial,sans-serif;background:#fff}} .grid{{display:grid;grid-template-columns:repeat(3,1fr);gap:18px}}
figure{{margin:0}} figcaption{{font:600 12px Arial;margin-bottom:4px}} svg.art{{width:100%;height:auto;display:block}}
.art__t{{font:500 13px 'DM Sans',Arial,sans-serif;fill:#5f5862}} .art__t--strong{{font-weight:700;fill:#2d2a2e}}</style>
<div class="grid">{cells}</div>"""
    open(out, "w").write(page)
    print("wrote", out)
