"""build.py DIR OUT   the measured drawings of a character in DIR -> an erkasa.character/1 package in OUT, seen from both sides"""

import json
import sys

import cv2
import drawing as e
import faces as FC
import numpy as np
from package import Pkg, r3, ss


def load(f):
    with open(f, encoding="utf-8") as h:
        return json.load(h)


who, out = sys.argv[1:3]
R_ = load(f"{who}/report.json")
A = e.Character(f"{who}/side.json", min(0.75, 1 / R_["unit"]))
C = A.c
R_["faces"] = FC.attach(A, C, R_, C["faces"]["sheet"], C["faces"].get("names"))
with open(f"{who}/report.json", "w", encoding="utf-8") as h:
    json.dump(R_, h, indent=1)
K = A.K
J = A.J
P = Pkg(out)
L = load(f"{who}/body.json")["L"]
ang = lambda v: float(np.rad2deg(np.arctan2(*v)))
a1, a2 = ang(A.th), ang(A.shn)
SOLE = float(A.legpts(0, 0, 0)[2][:, 1].max())
HIP = np.array([0.0, -SOLE])
LS, AS = C["leg"]["scale"], C["arm"]["scale"]
HANDS = ["relaxed"] + [n for n in ("grip", "fist", "point", "open") if n in A.hands]
UP = ["neutral"] + [n for n in A.faces if n not in ("neutral", "talk", "ah", "o")]
LOW = ["neutral"] + [n for n in A.faces if n != "neutral"]
# ---- what can be asked of the character
ch = P.channel
ch("breath", -1, 1)
ch("x_shoulders", -1, 1.5)
ch("spine_bend", -40, 100)
ch("head_pitch", -60, 60)
ch("head_roll", -60, 60)
ch("x_nod", -28, 28)
ch("x_face_turn", -26, 26)
ch("hair_wind", -34, 34)
ch("x_hair_lift", -30, 30)
ch("x_squeeze", 0.3, 1.01, 1.0)
for s in "lr":
    ch(f"leg_{s}_upper", -130, 160, a1)
    ch(f"leg_{s}_lower", -30, 175, a1 - a2)
    ch(f"ankle_{s}", -130, 130)
    ch(f"arm_{s}_upper", -700, 700)
    ch(f"arm_{s}_lower", -350, 350)
    ch(f"wrist_{s}_bend", -100, 100)
    ch(f"x_fore_{s}_len", 0.25, 1.01, 1.0)
    ch(f"x_side_hand_{s}", 0, len(HANDS) - 1)


def grid(box, step, origin=(0, 0), k=None):
    """A grid over a part of the sheet (units), its triangles, and its place in a picture cut out at `origin` (pixels)."""
    g, T = e.mesh(*box, step)
    return g, T, (g + 0.5) * K - 0.5 + 0.5 - np.array(origin)


def crop(pre, box):
    x0, y0 = max(int(box[0] * K) - 1, 0), max(int(box[1] * K) - 1, 0)
    x1, y1 = int(box[2] * K) + 2, int(box[3] * K) + 2
    return pre[y0:y1, x0:x1], (x0, y0)


squeeze = lambda V: ("x_squeeze", 0.3, 1.01, 1.0, np.c_[V[:, 0], 0 * V[:, 0]])


def side_view():
    H, Kn, An = (J("leg", n) for n in ("hip", "knee", "ankle"))
    S, E, W = (J("arm", n) for n in ("shoulder", "elbow", "wrist"))
    TH, TS, TN = (J("torso", n) for n in ("hip", "shoulder", "neck"))
    full = TH[1] - TS[1]
    sho = TS - TH + HIP
    dr = C["draw"]
    P.begin("side_r", 0.0, 180.0, 90.0)
    JH = [0.10, 0.36, 0.62, 0.88]
    f_ = lambda h: float(ss(h, 0.15, 1.02))
    ABS = [0.74] + [
        0.74 + 0.632 * f_((a + b) / 2) for a, b in zip(JH, JH[1:] + [1.0])
    ]  # how much of the lean each piece of the back has
    P.bone("pelvis", "root", HIP)
    P.turn("spine_bend", "pelvis", ABS[0])
    prev = ABS[0]
    par = "pelvis"
    for i, j in enumerate(JH):
        b = P.bone(f"spine_{i + 1}", par, HIP + [(TS[0] - TH[0]) * j * 0.5, -full * j])
        P.turn("spine_bend", b, ABS[i + 1] - prev)
        par, prev = b, ABS[i + 1]
    P.bone("shoulders", par, sho)
    P.turn("spine_bend", "shoulders", 1 - prev)
    P.bone("head", "shoulders", TN - TH + HIP)
    P.turn("head_pitch", "head", 1)
    SP = ["pelvis"] + [f"spine_{i + 1}" for i in range(4)] + ["shoulders", "head"]

    def tw(g):
        h = (TH[1] - g[:, 1]) / full
        n = 4
        up = np.stack([ss(h, j - 0.13, j + 0.13) for j in JH] + [ss(h, 0.99, 1.22)], 1)
        w = np.zeros((len(g), n + 3))
        w[:, 0] = 1 - up[:, 0]
        for i in range(n):
            w[:, i + 1] = up[:, i] * (1 - up[:, i + 1])
        nk = 1 - ss(g[:, 1], *dr["neck"])
        w[:, n + 1] = up[:, n]
        w = w * (1 - nk)[:, None]
        w[:, n + 2] = nk
        return w

    T0 = lambda g: g - TH + HIP
    z0 = lambda g: 0 * g[:, 0]

    def tm(g):
        y = g[:, 1]
        h_ = dr["hair"]
        hr = dr["hair_swing"] * (1 - ss(g[:, 0], *h_["x"])) * ss(y, *h_["top"]) * (1 - ss(y, *h_["bottom"]))
        return [
            ("hair_wind", -34, 34, 0, np.c_[hr, z0(g)]),
            ("x_hair_lift", -30, 30, 0, np.c_[z0(g), hr]),
            (
                "breath",
                -1,
                1,
                0,
                np.c_[5 * np.exp(-(((y - dr["chest"][0]) / 130) ** 2)) * ss(g[:, 0], *dr["chest"][1:]), z0(g)],
            ),
            (
                "x_shoulders",
                -1,
                1.5,
                0,
                np.c_[
                    z0(g),
                    -dr.get("shoulder_raise", 30)
                    * np.exp(-(((y - TS[1] + 10) / 115) ** 2))
                    * ss(y, dr["neck"][1] - 45, dr["neck"][1] + 45),
                ],
            ),
            squeeze(T0(g)),
        ]

    # legs: the far one is darker
    for s, z, img in (("l", 1, A.dark), ("r", 2, A.img0)):
        b = [
            P.bone(f"leg_{s}_upper", "root", HIP),
            P.bone(f"leg_{s}_lower", f"leg_{s}_upper", (Kn - H) * LS + HIP),
            P.bone(f"foot_{s}", f"leg_{s}_lower", (An - H) * LS + HIP),
        ]
        P.turn(f"leg_{s}_upper", b[0], -1)
        P.turn(f"leg_{s}_lower", b[1], 1)
        P.turn(f"ankle_{s}", b[2], -1)
        P.turn(f"leg_{s}_upper", b[2], 1)
        P.turn(f"leg_{s}_lower", b[2], -1)
        t, o = crop(img, C["leg"]["box"])
        g, T, uv = grid(C["leg"]["box"], 26, o)
        w0, w1, w2 = (
            ss(g[:, 1], H[1] - 95, H[1] + 110),
            ss(g[:, 1], Kn[1] - 62, Kn[1] + 62),
            np.maximum(
                ss(g[:, 1], An[1] - 6, An[1] + 22),
                (g[:, 0] > C["leg"].get("vamp_x", 1e9)) * ss(g[:, 1], An[1] - 70, An[1] - 25),
            ),
        )
        T = T[np.argsort(-w1[T].mean(1), kind="stable")]
        gw = (
            np.c_[An[0] + (g[:, 0] - An[0]) * np.interp(g[:, 1], *zip(*C["leg"]["widen"])), g[:, 1]]
            if C["leg"].get("widen")
            else g
        )
        V = (gw - H) * LS + HIP
        bn = ["pelvis"] + b
        # half way between pelvis and thigh, so that the seat stays round
        P.bone(f"seat_{s}", "root", HIP)
        P.turn(f"leg_{s}_upper", f"seat_{s}", -0.5)
        P.turn("spine_bend", f"seat_{s}", ABS[0] / 2)
        m = 1 - np.abs(2 * w0 - 1)
        w_ = np.c_[
            np.maximum(1 - 2 * w0, 0), np.maximum(2 * w0 - 1, 0) * (1 - w1), w1 * (1 - w2), w1 * w2, m * (1 - w1)
        ]
        bn = bn + [f"seat_{s}"]
        P.part(f"leg_{s}", z, t, g, T, uv, V, bn, w_, [squeeze(V)])
        for n in ("heel", "ball", "toe"):
            P.contacts.append(dict(id=f"side_r_{n}_{s}", bone=P.pre + b[2], at=r3((J("leg", n) - H) * LS + HIP)))
    # arms, one drawing for every hand
    for s, z, near in (("l", 0, 0), ("r", 9, 1)):
        off = np.array([0.0, 0.0]) if near else np.array([14.0, -4.0])
        at = lambda p: (p - S) * AS + sho + off
        b = [P.bone(f"arm_{s}_upper", "shoulders", at(S)), P.bone(f"arm_{s}_lower", f"arm_{s}_upper", at(E))]
        wl = (W[1] - E[1]) * AS
        b.append(P.slide(f"hand_{s}", b[1], at(W), **{f"x_fore_{s}_len": (0, wl)}))
        P.turn(f"arm_{s}_upper", b[0], -1)
        P.turn(f"arm_{s}_lower", b[1], -1)
        P.turn(f"wrist_{s}_bend", b[2], -1)
        P.sockets.append(dict(id=f"side_r_hand_{s}", bone=P.pre + b[2], at=r3(at(W) + [0, 90])))
        for i, n in enumerate(HANDS):
            img = (A.img0 if near else A.dark) if n == "relaxed" else A.hands[n][0 if near else 1]
            t, o = crop(img, C["arm"]["box"])
            g, T, uv = grid(C["arm"]["box"], 24, o)
            w0, w1 = ss(g[:, 1], E[1] - 48, E[1] + 48), ss(g[:, 1], W[1] - 28, W[1] + 28)
            T = T[np.argsort(w0[T].mean(1), kind="stable")]
            y = g[:, 1]
            d = np.where(y > E[1], (1 - w1) * (y - E[1]) + w1 * (y - W[1]), 0) * AS
            V = at(g)
            P.part(
                f"arm_{s}_{n}",
                z,
                t,
                g,
                T,
                uv,
                V,
                b,
                np.c_[1 - w0, w0 * (1 - w1), w0 * w1],
                [(f"x_fore_{s}_len", 0.25, 1.01, 1.0, np.c_[0 * d, d]), squeeze(V)],
                [(f"x_side_hand_{s}", i)],
            )
    # trunk and heads
    tb = C["torso"]["box"]
    collar = A.under

    def flat(id, z, pre, box, step, show=(), extra=(), bones=SP, w=tw, name=None):
        t, o = crop(pre, box)
        g, T, uv = grid(box, step, o)
        P.part(id, z, t, g, T, uv, T0(g), bones, w(g), tm(g) + list(extra(g) if callable(extra) else extra), show, name)

    flat("body", 4, A.base, tb, 30)
    x0, y0, x1, y1 = A.hb
    hb = [x0 / K, y0 / K, x1 / K, y1 / K]
    hz = 3 if collar else 5
    Y = np.arange(y0, y1)[:, None, None]
    sp = (C["head"]["at"][1] + C["head"]["split_y"] * C["head"]["scale"]) * K

    def whole(p):
        q = np.zeros_like(A.base)
        q[y0:y1, x0:x1] = p
        return q

    def shut(a, b):
        d = np.abs(a - b).max(2) > 2
        m = cv2.GaussianBlur(cv2.dilate(d.astype(np.float32), np.ones((5, 5), np.uint8)), (0, 0), 1.0)[..., None]
        return b * m, d

    for i, n in enumerate(UP):
        f = A.faces[n]
        flat(f"up_{n}", hz, whole(f[0] * A.hcut * np.clip(sp + 5 * K * 2 - Y, 0, 1)), hb, 30, [("x_side_up", i)])
        m, d = shut(f[0], f[1])
        if d.any():
            ys, xs = np.where(d)
            flat(
                f"shut_{n}",
                hz + 0.1,
                whole(m * A.hcut),
                [
                    (x0 + xs.min()) / K - 10,
                    (y0 + ys.min()) / K - 10,
                    (x0 + xs.max()) / K + 10,
                    (y0 + ys.max()) / K + 10,
                ],
                24,
                [("x_side_shut", i)],
            )
    for i, n in enumerate(LOW):
        flat(
            f"low_{n}",
            hz + 0.2,
            whole(A.faces[n][0] * (1 - A.hsplit) * A.hcut),
            [hb[0], sp / K - 14, hb[2], hb[3]],
            30,
            [("x_side_low", i)],
        )
    P.end()
    P.mirrored("side_l")


# the numbers of the drawings; -1: none of them. At both ends of its range a channel must show something.
for n, m in (("up", UP), ("low", LOW), ("shut", UP)):
    ch(f"x_side_{n}", -1, len(m) - 1)
side_view()
look = dict(
    tall=float(J("torso", "hip")[1] - C["torso"]["box"][1] - 25 + SOLE),
    leg=L,
    hips=SOLE / L,
    knee=[a1, a2],
    legs=[
        float(LS * np.hypot(*(J("leg", "knee") - J("leg", "hip")))),
        float(LS * np.hypot(*(J("leg", "ankle") - J("leg", "knee")))),
    ],
    side=dict(heads=[0], up=UP, low=LOW, hands=HANDS),
)
ident = dict(
    height=round(SOLE + J("torso", "hip")[1] - C["torso"]["box"][1] - 25, 2),
    heads=6.5,
    **C["identity"],
)
P.save(C["id"], C["name"], ident, look)
