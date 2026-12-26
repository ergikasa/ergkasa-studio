"""The measured sheet of one person as pictures: body, arm and leg with their joints, the far side darker, and the shared hands in this
person's size and colour. Units are those of the sheet (`coords_width`); pictures are premultiplied, K pixels for one unit."""

import json

import cv2
import numpy as np


def ss(x, a, b):
    t = np.clip((np.asarray(x, float) - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def R(d):  # + turns "down" towards the front (screen right)
    a = np.deg2rad(d)
    return np.array([[np.cos(a), np.sin(a)], [-np.sin(a), np.cos(a)]])


def mesh(x0, y0, x1, y1, st):
    A = np.arange(x0, x1 + st, st)
    B = np.arange(y0, y1 + st, st)
    g = np.stack(np.meshgrid(A, B), -1).reshape(-1, 2).astype(float)
    n = len(A)
    j, i = np.mgrid[0 : len(B) - 1, 0 : n - 1]
    a = (j * n + i).ravel()
    return g, np.stack([a, a + 1, a + n, a + 1, a + n + 1, a + n], 1).reshape(-1, 3).astype(np.int32)


class Character:
    K = 0.5

    def __init__(s, fn, K=0.5):
        s.K = K
        c = s.c = json.load(open(fn, encoding="utf-8"))
        im = cv2.imread(c["sheet"])
        k = c["coords_width"] * s.K / im.shape[1]
        n, lab = cv2.connectedComponents(
            (np.abs(im.astype(int) - c["draw"]["background"]).max(2) < 13).astype(np.uint8), connectivity=4
        )
        fig = (~np.isin(lab, [i for i in set(np.unique(lab[:6])) | set(np.unique(lab[-6:])) if i])).astype(np.uint8)
        fig = cv2.morphologyEx(fig, cv2.MORPH_OPEN, np.ones((5, 5), np.uint8))
        fig = cv2.erode(fig, np.ones((3, 3), np.uint8))
        x = im.astype(np.float32)
        q0 = im.shape[1] / c["coords_width"]
        if c["draw"].get("erase_rings"):  # joint circles the generator drew inside a piece
            mk = np.zeros(im.shape[:2], np.uint8)
            for cx, cy, rx, ry, ang0, ang1 in c["draw"]["erase_rings"]:
                cv2.ellipse(
                    mk, (int(cx * q0), int(cy * q0)), (int(rx * q0), int(ry * q0)), 0, ang0, ang1, 255, int(13 * q0)
                )
            x = cv2.inpaint(im, mk, 5, cv2.INPAINT_TELEA).astype(np.float32)
        ws = []
        off = np.zeros_like(x)
        for a, b in c["colour_match"]:
            w = np.exp(-((x - np.float32(a)) ** 2).sum(2) / (2 * 30**2))
            ws.append(w)
            off += w[..., None] * (np.float32(b) - np.float32(a))
        x = np.clip(x + off / np.maximum(sum(ws), 1)[..., None], 0, 255)
        a = (
            cv2.GaussianBlur(fig.astype(np.float32), (0, 0), 0.8)
            if not c.get("matte")
            else cv2.imread(c["matte"], 0).astype(np.float32) / 255
        )
        pre = np.dstack([x * a[..., None], a])
        s.img = cv2.resize(pre, None, fx=k, fy=k, interpolation=cv2.INTER_AREA).astype(np.float32)
        s.h, s.w = s.img.shape[:2]
        s.dark = s.img.copy()
        s.dark[..., :3] *= 0.85
        if c["draw"].get("hem_line"):  # below the hem the torso piece is dropped: the leg pieces draw the hips
            hx_, hy_ = np.array(c["draw"]["hem_line"], float).T * s.K
            Y_, X_ = np.mgrid[0 : s.h, 0 : s.w]
            b0 = np.array(c["torso"]["box"]) * s.K
            cut = np.clip(np.interp(X_, hx_, hy_) + 1.5 - Y_, 0, 1)
            inb = (X_ >= b0[0]) & (X_ <= b0[2])
            for I in (s.img, s.dark):
                I[inb] *= cut[inb][:, None].astype(np.float32)
        s.img0 = s.img.copy()
        J = lambda n, j: np.array(c[n][j], float)
        s.J = J
        s.hands = {}
        s.faces = None
        if c["arm"].get("hands"):
            s.load_hands(c["arm"]["hands"])
        H, Kn, A = J("leg", "hip"), J("leg", "knee"), J("leg", "ankle")
        k = c["leg"]["scale"]
        s.th = (Kn - H) * k
        s.shn = (A - Kn) * k
        s.contact = [(J("leg", n) - A) * k for n in ("heel", "ball", "toe")]

    def load_hands(s, H):
        """Other hand shapes, each from its own sheet, take the place of the hand below a cut line."""
        W = s.J("arm", "wrist")
        b = np.array(s.c["arm"]["box"]) * s.K
        yy, xx = np.mgrid[0 : s.h, 0 : s.w]
        for n, d in H["shapes"].items():
            h = {**H, **d}
            im = cv2.imread(h["sheet"])
            q = im.shape[1] / h["coords_width"]
            f = im.astype(np.float32)
            if h.get("mask") == "outline":  # closed dark outline: everything not connected to the background
                bgc = np.median(f[-20:].reshape(-1, 3), 0)
                n_, lab = cv2.connectedComponents((np.abs(f - bgc).max(2) < 16).astype(np.uint8), connectivity=4)
                ids = [
                    i for i in set(np.unique(lab[-6:])) | set(np.unique(lab[:, :6])) | set(np.unique(lab[:, -6:])) if i
                ]
                m = cv2.erode((~np.isin(lab, ids)).astype(np.uint8), np.ones((3, 3), np.uint8))
                m = cv2.morphologyEx(m, cv2.MORPH_OPEN, np.ones((5, 5), np.uint8))
            else:
                skin = ((f[..., 2] - f[..., 0]) > 18).astype(np.uint8)
                skin = cv2.morphologyEx(skin, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
                line = ((f.max(2) < 150) & (cv2.dilate(skin, np.ones((7, 7), np.uint8)) > 0)).astype(np.uint8)
                m = cv2.morphologyEx(
                    cv2.morphologyEx(skin | line, cv2.MORPH_CLOSE, np.ones((3, 3), np.uint8)),
                    cv2.MORPH_OPEN,
                    np.ones((5, 5), np.uint8),
                )
            C = h["colour"] if isinstance(h["colour"][0][0], list) else [h["colour"]]
            ws = [np.exp(-((f - np.float32(c0)) ** 2).sum(2) / (2 * 45**2)) for c0, _ in C]
            tot = np.maximum(sum(ws), 1)
            f = np.clip(
                f
                + sum(w[..., None] * (np.float32(c1) - np.float32(c0)) for w, (c0, c1) in zip(ws, C)) / tot[..., None],
                0,
                255,
            )
            a = cv2.GaussianBlur(m.astype(np.float32), (0, 0), 0.9)
            k = h["scale"] * s.K / q
            big = cv2.GaussianBlur(np.dstack([f * a[..., None], a]), (0, 0), max(0.3 / k, 0.6))
            w0 = np.array(h["wrist"]) * q
            o = np.array(h.get("offset", [0, 0]))
            g = cv2.warpAffine(
                big,
                np.float32([[k, 0, (W[0] + o[0]) * s.K - w0[0] * k], [0, k, (W[1] + o[1]) * s.K - w0[1] * k]]),
                (s.w, s.h),
                flags=cv2.INTER_LINEAR,
            )
            if h.get(
                "ink"
            ):  # a hand from a paler sheet gets the line of the others: around it, and its folds as dark as theirs
                al = g[..., 3:]
                sk = np.float32(C[0][1])
                c_ = g[..., :3] / np.maximum(al, 0.02)
                dk = np.clip(1 - (c_ / sk).min(2, keepdims=True), 0, 1)
                c_ = np.clip(sk + (c_ - sk) * (1 + 1.6 * ss(dk, 0.12, 0.4)), 12, 255)
                r_ = max(1, int(round(h["ink"] * s.K * 2)))
                inn = cv2.erode(g[..., 3], cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * r_ + 1,) * 2))
                l_ = cv2.GaussianBlur(np.clip(g[..., 3] - inn, 0, 1), (0, 0), 0.6)[..., None] * 0.88
                g[..., :3] = (c_ * (1 - l_) + np.float32([26, 28, 34]) * l_) * al
            x0, x1 = [((v - h["wrist"][0]) * h["scale"] + W[0] + o[0]) * s.K for v in h["x"]]
            g[(xx < x0) | (xx > x1)] = 0
            keep = np.clip((h["cut_y"] * s.K - yy) / 3 + 0.5, 0, 1)
            keep[(xx < b[0]) | (xx > b[2])] = 1
            own = s.img
            if h.get("join"):  # the forearm runs into the width of this hand, so that the lines meet
                yc = int(round(h["cut_y"] * s.K))
                ed = lambda t, y: (lambda q: (q[0] - 0.5 * 0, q[-1]))(
                    np.flatnonzero(t[y, int(b[0]) : int(b[2]), 3] > 0.5) + int(b[0])
                )
                fine = lambda t, y, x, d: (lambda v: x - d * (v if v < 1 else 1))(
                    float(t[y, min(max(int(x - d), 0), s.w - 1), 3])
                )
                (a0, a1), (b0, b1) = [
                    np.mean(
                        [[fine(t, yc + o, e_[0], 1), fine(t, yc + o, e_[1], -1)] for o in q for e_ in [ed(t, yc + o)]],
                        0,
                    )
                    for t, q in ((s.img, (-1, 0, 1)), (g, (1, 2, 3)))
                ]
                Y = np.arange(s.h)[:, None]
                t_ = ss(Y, yc - h["join"] * s.K, yc)
                u = np.clip((xx - b0) / (b1 - b0), 0, 1)
                mx = (xx + t_ * ((a0 - b0) * (1 - u) + (a1 - b1) * u)).astype(np.float32)
                w_ = cv2.remap(s.img, mx, yy.astype(np.float32), cv2.INTER_LINEAR)
                own = s.img.copy()
                m_ = (xx >= b[0]) & (xx <= b[2]) & (yy > yc - h["join"] * s.K - 1) & (yy < yc + 8)
                own[m_] = w_[m_]
            r = own * keep[..., None] + g * (1 - keep)[..., None]
            s.hands[n] = (r.astype(np.float32), (r * np.float32([0.85, 0.85, 0.85, 1])).astype(np.float32))

    # chain in units of the sheet, hip = origin
    def legpts(s, hip, knee, foot, lean=0):
        kn = R(hip) @ s.th
        an = kn + R(hip - knee) @ s.shn
        return kn, an, np.array([an + R(foot) @ c for c in s.contact])
