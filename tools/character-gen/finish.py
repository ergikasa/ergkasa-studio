"""finish.py DIR ID NAME man|woman FACES.png   from the measured sheet to everything the package builder needs: the shared hands in the
character's own size and colour, and the lengths of its body for the motion engine. Arms too short for an approved movement are
made longer, by at most 12%."""

import json
import os
import sys

import drawing as e
import numpy as np
from common import HERE, load, motion, save

d, cid, name, build, faces = sys.argv[1:6]
c, r = load(d + "/side.json"), load(d + "/report.json")
ref = load(os.path.join(HERE, "hands", "hands.json"))["long_sleeve" if r["long_sleeve"] else "bare_arm"]
A, H = c["arm"], ref["hands"]
k = (r["hand_tip"] - A["wrist"][1]) / (ref["tip"] - ref["wrist"][1])
own = [r["colours"]["skin"]] + ([r["colours"]["sleeve"]] if r["long_sleeve"] else [])


def pairs(col):
    col = col if isinstance(col[0][0], list) else [col]
    return [[a, own[min(i, len(own) - 1)]] for i, (a, _) in enumerate(col)]


for n, h in H["shapes"].items():
    h["scale"] = round(h.get("scale", H.get("scale")) * k, 4)
    h["cut_y"] = round(A["wrist"][1] + (h.get("cut_y", H.get("cut_y")) - ref["wrist"][1]) * k, 1)
    h["colour"] = pairs(h.get("colour", H.get("colour")))
    h["coords_width"] = h.get("coords_width", H.get("coords_width"))
    h["sheet"] = os.path.join(HERE, "hands", h.get("sheet", H.get("sheet")))
    if h.get("join"):
        h["join"] = round(h["join"] * k, 1)
    if r["long_sleeve"]:  # its own cuff stays, not the one of the shared drawing
        h["cut_y"] = max(h["cut_y"], A["wrist"][1] - 1 + (4 * k if n == "grip" else 0))
    if r["line"] > 6:  # a drawing with a strong line: the shared hands get it too
        h["ink"] = round(r["line"] / 2, 2)
xs = [(v - h["wrist"][0]) * h["scale"] + A["wrist"][0] for h in H["shapes"].values() for v in h["x"]]
A["box"] = [  # room for the widest hand
    round(max(min(A["box"][0], min(xs) - 10), r["free"][0])),
    A["box"][1],
    round(min(max(A["box"][2], max(xs) + 10), r["free"][1])),
    max(A["box"][3] + 25, round(A["wrist"][1] + 440 * H["shapes"]["point"]["scale"] + 16)),
]
A["grip"] = r["grip"]
A["hands"] = {q: v for q, v in dict(mask=H.get("mask"), shapes=H["shapes"]).items() if v}


def hx(b):
    return "#%02X%02X%02X" % tuple(int(np.clip(v, 0, 255)) for v in b[::-1])


C = r["colours"]
c.update(id=cid, name=name, faces=dict(sheet=faces))
c["identity"] = dict(
    build=build,
    palette=dict(skin=hx(C["skin"]), skinShadow=hx([v * 0.86 for v in C["skin"]]), eyes="#3A2A22", hair=hx(C["hair"])),
    hairStyle="long" if r["long_hair"] else "short",
    facialHair="none",
    marks=[],
)


def body():
    """what the motion engine knows of this body: its lengths, measured in legs"""
    save(c, d + "/side.json")
    P = e.Character(d + "/side.json")
    l1, l2 = np.hypot(*P.th), np.hypot(*P.shn)
    L = l1 + l2
    foot = P.legpts(0, 0, 0)[2]
    k, T = A["scale"] / L, c["torso"]
    to = lambda p, q: [p[0] - q[0], p[1] - q[1]]
    S, G = to(T["shoulder"], T["hip"]), A["grip"]
    U = np.array(to(A["elbow"], A["shoulder"])) * k
    F = np.array(to(A["wrist"], A["elbow"])) * k
    arm = dict(
        shoulder=[S[0] / L, -S[1] / L],
        upper=float(np.hypot(*U)),
        fore=float(np.hypot(*F)),
        grip=[G[0] * k, -G[1] * k],
    )
    sole = [[q[0] / L, -q[1] / L] for q in P.contact]
    mouth = [round((T["mouth"][0] - T["hip"][0]) / L, 3), round((T["hip"][1] - T["mouth"][1]) / L, 3)]
    b = dict(thigh=l1 / L, shin=l2 / L, arm=arm, sole=sole, mouth=mouth)
    save(dict(L=L, seat=float((foot[:, 1].max() - l1 * 0.93) / L), body=b), d + "/body.json")


body()
f = json.loads(motion("fit", d + "/body.json"))
if f["longer"] > 1:
    A["scale"] = round(A["scale"] * f["longer"], 3)
    body()
    more = 100 * (f["longer"] - 1)
    r["warnings"].append(f"arms made {more:.0f}% longer so that the hands reach what the approved movements touch")
if f["cannot"]:
    r["warnings"].append("movements this body cannot do: " + "; ".join(f["cannot"]))
r["scale"]["arm"] = A["scale"]
save(r, d + "/report.json")
