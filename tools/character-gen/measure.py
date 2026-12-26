"""measure.py sheet.png out_dir : a parts sheet (one figure from the side: head with body, one arm, one leg) -> the
measurements the puppet needs. No number is typed in by hand; every one comes from the drawing or from body proportions,
and the report says which. Anything doubtful is a warning, anything impossible stops the program (SheetError).

Every position is in units of the figure: the distance from the top of the head to the hip is 1120 units."""

import sys
import json
import os
import numpy as np
import cv2

UNIT = 1120.0


class SheetError(Exception):
    pass


def runs(row):
    """first and last filled pixel of every row"""
    w = row.shape[1]
    any_ = row.any(1)
    a = row.argmax(1)
    b = w - 1 - row[:, ::-1].argmax(1)
    return np.where(any_, a, -1), np.where(any_, b, -1)


def med(px):
    return np.median(px.reshape(-1, 3), 0)


def smooth(v, n):
    k = np.ones(n) / n
    return np.convolve(np.pad(v, (n // 2, n - 1 - n // 2), mode="edge"), k, "valid")


def lab(c):
    return cv2.cvtColor(np.float32(np.clip(c, 0, 255)).reshape(1, -1, 3) / 255, cv2.COLOR_BGR2LAB)[0]


class Piece:
    def __init__(s, im, m, box):
        s.x, s.y, s.w, s.h = box
        s.m = m[s.y : s.y + s.h, s.x : s.x + s.w].astype(np.uint8)
        s.im = im[s.y : s.y + s.h, s.x : s.x + s.w]
        s.lab = cv2.cvtColor(np.float32(s.im) / 255, cv2.COLOR_BGR2LAB)
        s.l, s.r = runs(s.m > 0)
        s.wid = s.r - s.l + 1.0

    def colour(s, y0, y1, x0=0.25, x1=0.75):
        """the colour of a band, without the ink line"""
        o = [s.lab[y, int(s.l[y] + s.wid[y] * x0) : int(s.l[y] + s.wid[y] * x1) + 1] for y in range(int(y0), int(y1))]
        return np.median(np.vstack(o), 0)

    def near(s, c, others):
        """pixels closer to this colour than to any other"""
        d = [np.linalg.norm(s.lab - np.float32(q), axis=2) for q in [c] + others]
        return (s.m > 0) & (np.argmin(d, 0) == 0)


def pieces(im):
    h, w = im.shape[:2]
    e = max(4, w // 300)
    bgc = np.median(
        np.vstack([im[:e].reshape(-1, 3), im[-e:].reshape(-1, 3), im[:, :e].reshape(-1, 3), im[:, -e:].reshape(-1, 3)]),
        0,
    )
    edge = np.vstack([im[:e].reshape(-1, 3), im[-e:].reshape(-1, 3)]).astype(float)
    spread = np.abs(edge - bgc).max(1)
    if np.percentile(spread, 90) > 22:
        raise SheetError("the background is not one plain colour")
    tol = max(13, np.percentile(spread, 99) + 3)
    flat = (np.abs(im.astype(float) - bgc).max(2) < tol).astype(np.uint8)
    n, lb = cv2.connectedComponents(flat, connectivity=4)
    rim = set(np.unique(lb[:3])) | set(np.unique(lb[-3:])) | set(np.unique(lb[:, :3])) | set(np.unique(lb[:, -3:]))
    m = (~np.isin(lb, [i for i in rim if i])).astype(np.uint8)
    m = cv2.morphologyEx(m, cv2.MORPH_OPEN, np.ones((5, 5), np.uint8))
    n, lb, st, _ = cv2.connectedComponentsWithStats(m, connectivity=8)
    big = [i for i in range(1, n) if st[i, 3] > 0.35 * st[1:, 3].max() and st[i, 4] > 0.1 * st[1:, 4].max()]
    return bgc, tol, m, lb, st, big


def matte(im, m, bgc):
    """how much of every pixel is drawing and not paper, and the colours with the paper taken out of the edge"""
    m = (m > 0).astype(np.uint8)
    c3 = cv2.getStructuringElement(cv2.MORPH_CROSS, (3, 3))
    d = np.abs(im.astype(np.float32) - np.float32(bgc)).max(2)
    core = cv2.erode(m, c3, iterations=2)
    near = cv2.dilate(m, np.ones((3, 3), np.uint8))
    ref = cv2.dilate(d * near, np.ones((5, 5), np.uint8))
    a = np.clip((d - 5) / np.maximum(0.9 * ref - 5, 1), 0, 1)
    a[core > 0] = 1
    a[near == 0] = 0
    lum = im.astype(np.float32).sum(2) + 1e4 * (near == 0)
    f = im.copy()
    ring = cv2.dilate(m, np.ones((3, 3), np.uint8), iterations=3) - core > 0
    best = lum.copy()
    H, W = lum.shape
    for dy in range(-2, 3):  # the darkest pixel beside it is the line this edge belongs to
        for dx in range(-2, 3):
            q = cv2.warpAffine(lum, np.float32([[1, 0, dx], [0, 1, dy]]), (W, H), borderValue=1e5)
            t = ring & (q < best - 60)
            best[t] = q[t]
            f[t] = cv2.warpAffine(im, np.float32([[1, 0, dx], [0, 1, dy]]), (W, H))[t]
    return a.astype(np.float32), f


def rings(p, unit):
    """joint circles that some generators draw inside a piece: (x, y, rx, ry) in the piece"""
    g = cv2.cvtColor(p.im, cv2.COLOR_BGR2GRAY)
    g = np.where(p.m > 0, g, int(np.median(g[p.m > 0]))).astype(np.uint8)
    k = 700 / p.h
    q = cv2.resize(g, None, fx=k, fy=k, interpolation=cv2.INTER_AREA)
    C = cv2.HoughCircles(
        cv2.GaussianBlur(q, (0, 0), 1),
        cv2.HOUGH_GRADIENT,
        1,
        60,
        param1=90,
        param2=18,
        minRadius=int(q.shape[1] * 0.13),
        maxRadius=int(q.shape[1] * 0.48),
    )
    out = []
    if C is None:
        return out
    ink = cv2.morphologyEx(q, cv2.MORPH_BLACKHAT, np.ones((9, 9), np.uint8))
    th = 6
    inside = cv2.erode(
        cv2.resize(p.m, (q.shape[1], q.shape[0]), interpolation=cv2.INTER_NEAREST), np.ones((9, 9), np.uint8)
    )
    for x, y, r in C[0][:8]:
        best = (0,)
        for rx in np.arange(r * 0.93, r * 1.08, r * 0.015):
            for ry in np.arange(r * 0.93, r * 1.1, r * 0.015):
                for dx in (-2, 0, 2):
                    for dy in (-3, 0, 3):
                        a = np.linspace(0, 2 * np.pi, 120, endpoint=False)
                        X = np.int32(np.round(x + dx + rx * np.cos(a)))
                        Y = np.int32(np.round(y + dy + ry * np.sin(a)))
                        ok = (X >= 0) & (Y >= 0) & (X < q.shape[1]) & (Y < q.shape[0])
                        hit = np.zeros(120, bool)
                        hit[ok] = ink[Y[ok], X[ok]] > th
                        v = hit.mean()
                        if v > best[0]:
                            best = (
                                v,
                                x + dx,
                                y + dy,
                                rx,
                                ry,
                                hit
                                & ok
                                & (
                                    np.where(
                                        ok, inside[np.clip(Y, 0, q.shape[0] - 1), np.clip(X, 0, q.shape[1] - 1)], 0
                                    )
                                    > 0
                                ),
                            )
        a = np.linspace(0, 2 * np.pi, 120, endpoint=False)
        beside = 0  # a drawn line has nothing beside it; hatching or folds do
        for o in (-7, 7):
            X = np.clip(np.int32(best[1] + (best[3] + o) * np.cos(a)), 0, q.shape[1] - 1) if len(best) > 1 else 0
            Y = np.clip(np.int32(best[2] + (best[4] + o) * np.sin(a)), 0, q.shape[0] - 1) if len(best) > 1 else 0
            beside = max(beside, float((ink[Y, X] > th).mean()) if len(best) > 1 else 1)
        if best[0] > 0.8 and best[0] - beside > 0.5 and best[5].mean() > 0.4:
            out.append([v / k for v in best[1:5]])
    return out


def bend(y, mid, a, b, prior, sd):
    """the joint between a and b: where two straight lines follow the middle of the limb best, near the usual proportion"""
    Y = np.arange(int(a), int(b))
    M = mid[Y]
    best = None
    n = len(Y)
    L = b - a
    for t in np.arange(prior - 3 * sd, prior + 3 * sd, 0.005):
        j = a + L * t
        K = np.maximum(Y - j, 0)
        A = np.c_[np.ones(n), Y - j, K]
        c, *_ = np.linalg.lstsq(A, M, rcond=None)
        err = np.sqrt(np.mean((A @ c - M) ** 2)) / L
        score = err / 0.004 + 0.5 * ((t - prior) / sd) ** 2
        if best is None or score < best[0]:
            best = (score, j, c[0], err)
    return best[1], best[2], best[3]


def limb_mid(p, n):
    return smooth((p.l + p.r) / 2.0, n)


def arm_joints(p, W):
    """in the piece's pixels: shoulder, elbow, wrist"""
    h = p.h
    np.median(p.wid[int(h * 0.07) : int(h * 0.13)])
    how = {}
    np.arange(h)
    r = None  # the round top: the row where it stops widening
    grow = smooth(p.wid, max(3, h // 150))
    lim = np.max(grow[: int(h * 0.2)])
    full = int(np.argmax(grow[: int(h * 0.2)] > 0.97 * lim))
    r = max(full, lim / 2 * 0.8)
    S = [(p.l[int(r)] + p.r[int(r)]) / 2, r + 0.02 * h]
    hand = p.colour(h * 0.86, h * 0.93, 0.15, 0.6)
    sleeve = p.colour(h * 0.05, h * 0.12)
    mid = p.colour(h * 0.42, h * 0.5)
    how["shoulder"] = "centre of the round top"
    skin = p.near(hand, [sleeve]) if np.linalg.norm(hand - sleeve) > 12 else None
    cuff = None
    if skin is not None and np.linalg.norm(mid - hand) > 12:  # long sleeve: the hand begins where the cloth ends
        f = np.array([skin[i, p.l[i] : p.r[i] + 1].mean() for i in range(h)])
        f = smooth(f, 9)
        k = [i for i in range(int(h * 0.5), int(h * 0.95)) if f[i] > 0.5]
        if k:
            cuff = k[0]
    a, b = int(h * 0.62), int(h * 0.84)
    w = smooth(p.wid, max(5, h // 60))
    z = w[a:b]
    narrow = a + int(np.mean(np.nonzero(z < z.min() * 1.03)[0]))
    Wy = cuff if cuff and 0.55 < cuff / h < 0.9 else narrow + 0.02 * h
    how["wrist"] = "end of the sleeve" if Wy == cuff else "just under the narrowest place above the hand"
    m = limb_mid(p, max(5, h // 40))
    El, Ex, err = bend(None, m, S[1], Wy, 0.5, 0.04)
    how["elbow"] = "where the arm changes direction, near half way"
    ol = []  # how thick the outline is drawn
    for i in range(int(h * 0.25), int(h * 0.6), 3):
        q = p.lab[i, p.l[i] : p.l[i] + int(0.3 * p.wid[i]), 0]
        k_ = np.nonzero(q > 0.5 * (q.min() + np.median(q)))[0]
        k_ = k_[k_ > int(np.argmin(q))]
        if len(k_):
            ol.append(k_[0])
    return (
        dict(shoulder=S, elbow=[m[int(El)], El], wrist=[m[int(Wy)], Wy]),
        how,
        dict(
            line=float(np.median(ol)) if ol else 0.0,
            skin=hand,
            sleeve=sleeve,
            long=bool(cuff and Wy == cuff),
            cap=lim / 2,
            tip=h - 1,
            grip=[m[int(Wy + 0.61 * (h - 1 - Wy))], Wy + 0.61 * (h - 1 - Wy)],
        ),
    )


def leg_joints(p, ring=None):
    h = p.h
    how = {}
    cloth = p.colour(h * 0.45, h * 0.6)
    foot = p.colour(h * 0.95, h * 0.985, 0.2, 0.7)
    d = np.array(
        [
            np.median(
                np.linalg.norm(
                    p.lab[i, p.l[i] : p.r[i] + 1][int(p.wid[i] * 0.1) : int(p.wid[i] * 0.75) + 1] - cloth, axis=1
                )
            )
            if p.l[i] >= 0
            else 0
            for i in range(h)
        ]
    )
    d = smooth(d, max(3, h // 250))
    a = int(h * 0.78)
    k = [
        i
        for i in range(a, h - 3)
        if d[i : min(i + int(h * 0.02), h)].min() > max(9, 0.35 * np.linalg.norm(foot - cloth))
    ]
    w = smooth(p.wid, max(5, h // 80))
    if k and np.linalg.norm(foot - cloth) > 12:
        Ay = k[0]
        how["ankle"] = "where the trousers end"
    else:
        a, b = int(h * 0.8), int(h * 0.95)
        Ay = a + int(np.argmin(w[a:b]))
        how["ankle"] = "narrowest place above the foot"
    mid = limb_mid(p, max(5, h // 40))
    up = int(Ay - 0.015 * h)
    A = [(p.l[up] + p.r[up]) / 2, Ay]
    back = smooth(p.l.astype(float), max(5, h // 60))
    front = smooth(p.r.astype(float), max(5, h // 60))
    top = int(np.argmax(p.wid > 0.5 * np.median(p.wid[int(h * 0.1) : int(h * 0.3)])))
    q = back[top : top + int(h * 0.32)]
    By = top + int(np.argmin(q))
    how["hip"] = "just under the widest place of the seat"
    if not top + 0.05 * h < By < top + 0.27 * h:
        By = top + 0.14 * h
        how["hip"] = "usual proportion (no clear seat)"
    Hy = By + 0.03 * h
    H = [(back[int(By)] + front[int(By)]) / 2, Hy]
    Ky, _, err = bend(None, mid, Hy, Ay, 0.48, 0.02)
    how["knee"] = "where the leg changes direction, near half way"
    bot = np.array([np.max(np.nonzero(p.m[:, x])[0]) if p.m[:, x].any() else -1 for x in range(p.w)])
    h - 1
    np.nonzero(bot > h - 1 - 0.02 * h)[0]
    fr = np.nonzero(p.m[int(Ay + (h - Ay) * 0.35) :].any(0))[0]
    x0, x1 = fr[0], fr[-1]
    F = x1 - x0
    heel = [x0 + 0.02 * F, float(bot[int(x0 + 0.06 * F)])]
    toe = [x1 - 0.01 * F, float(bot[int(x1 - 0.03 * F)])]
    ball = [x0 + 0.72 * F, float(bot[int(x0 + 0.72 * F)])]
    return (
        dict(hip=H, knee=[mid[int(Ky)], Ky], ankle=A, heel=heel, ball=ball, toe=toe),
        how,
        dict(
            cloth=cloth,
            foot=foot,
            seat=By,
            seat_width=front[int(By)] - back[int(By)],
            seat_back=back[int(By)],
            vamp=float(front[int(Ay - 0.02 * h)]),
            top=top,
            bare=how["ankle"][0] == "n",
        ),
    )


def find_eye(p, skin, Cb):
    """the eye of a head in profile: middle, half its size, and where the face ends beside it; None if there is none. Cb: how far down the head reaches"""
    # eye: white of the eye beside a dark pupil, in the front half of the face
    face = slice(int(0.12 * Cb), int(0.8 * Cb))
    L = p.lab[..., 0]
    sat = np.hypot(p.lab[..., 1], p.lab[..., 2])
    half = int((p.l[face].min() + p.r[face].max()) / 2)
    wht = ((L > 82) & (sat < 14) & (cv2.erode(p.m, np.ones((5, 5), np.uint8)) > 0)).astype(np.uint8)
    wht[:, :half] = 0
    wht[: face.start] = 0
    wht[face.stop :] = 0
    n_, lb, st, ce = cv2.connectedComponentsWithStats(wht, connectivity=8)
    dark = (L < 38).astype(np.uint8)
    E = None
    best = 0
    for i in range(1, n_):
        x, y, w, hh, a = st[i]
        if a < 1.5e-5 * Cb * Cb * 4:
            continue
        z = dark[max(y - 3, 0) : y + hh + 3, max(x - w - 6, 0) : x + 2 * w + 6].sum()
        v = min(z, 3 * a) * a
        if v > best:
            best = v
            E = i
    if E is None:
        return None
    # beside the white, in the middle rows, everything up to the skin belongs to the eye: iris and pupil
    x, y, w, hh, a = st[E]
    ends = []
    skn = np.linalg.norm(p.lab - np.float32(skin), axis=2) < 16
    for i in range(int(y + 0.35 * hh), int(y + 0.75 * hh) + 1):
        c = np.nonzero(lb[i] == E)[0]
        if not len(c):
            continue
        u, v = c[0], c[-1]
        lim = 1.6 * w
        while u > c[0] - 0.25 * w and not skn[i, u - 1]:
            u -= 1
        while v < c[-1] + lim and v < p.r[i] - 0.02 * Cb and not skn[i, v + 1]:
            v += 1
        ends.append((u, v))
    u, v = np.median(np.array(ends), 0)
    return dict(
        at=[(u + v) / 2.0, y + hh / 2.0], size=[(v - u) / 2.0 + 1, hh / 2.0 + 1], front=float(p.r[int(y + hh / 2)])
    )


def profile(p, ey, Cb, h):
    """the rows of the tip of the nose and of the chin; the front edge"""
    fr = smooth(p.r.astype(float), 3)
    a = int(ey + 0.02 * Cb)
    nose = a + int(np.argmax(fr[a : int(ey + 0.35 * (Cb - ey) + 0.02 * Cb)]))
    g = 4 + int(0.004 * h)
    under = np.array(
        [fr[i + g] - fr[i - g] for i in range(int(nose + 0.25 * (Cb - nose)), min(int(Cb + 0.05 * h), len(fr) - g - 1))]
    )
    chin = int(nose + 0.25 * (Cb - nose)) + int(np.argmin(under))
    return nose, chin, fr


def body_joints(p, arm, leg, ring):
    """the piece with the head: neck, shoulder, hip, eye and the lines of the clothes"""
    h = p.h
    how = {}
    skin, _sleeve = arm["skin"], arm["sleeve"]
    hair = p.colour(h * 0.03, h * 0.08)
    warn = []
    # clothes from the bottom up
    pants = p.colour(h * 0.93, h * 0.98)
    top = p.colour(h * 0.5, h * 0.62)
    if np.linalg.norm(pants - top) < 9:
        warn.append("the top and the trousers have the same colour: the hem is taken from proportions")
        hem = None
    else:
        t = p.near(top, [pants])
        hem = []
        for x in range(p.w):
            c = np.nonzero(p.m[int(h * 0.55) :, x])[0]
            if len(c) < h * 0.1:
                continue
            col = t[int(h * 0.55) :, x].astype(float)
            s_ = np.cumsum(np.where(p.m[int(h * 0.55) :, x] > 0, col - 0.5, 0))
            j = int(np.argmax(s_))
            if s_[j] > 0.02 * h and s_[j] - s_[-1] > 0.02 * h:
                hem.append((x, j + int(h * 0.55)))  # only where cloth lies above trousers
        if len(hem) < 0.3 * p.w:
            raise SheetError("the edge between the top and the trousers was not found")
        hem = np.array(hem, float)
        q = np.polyfit(hem[:, 0], hem[:, 1], 2)
        for _ in range(6):
            r = np.abs(np.polyval(q, hem[:, 0]) - hem[:, 1])
            g = r < max(3, 1.5 * np.median(r))
            q = np.polyfit(hem[g, 0], hem[g, 1], 2)
        xs = np.linspace(hem[0, 0] - 0.02 * p.w, hem[-1, 0] + 0.02 * p.w, 40)
        hem = np.c_[xs, np.polyval(q, np.clip(xs, hem[0, 0], hem[-1, 0]))]
    shirt = p.near(top, [skin, hair])
    back = smooth(p.l.astype(float), 5)
    front = smooth(p.r.astype(float), 5)
    # the collar: going up along the back from the middle of the top, as long as the back edge is cloth. From above, a ponytail behind the neck would come first
    f = np.array(
        [
            shirt[i, p.l[i] + int(0.02 * p.w) + 2 : p.l[i] + int(0.1 * p.w) + 3].mean() if p.l[i] >= 0 else 0
            for i in range(h)
        ]
    )
    n9 = max(5, int(h * 0.012)) | 1
    f = np.array([np.median(f[max(i - n9 // 2, 0) : i + n9 // 2 + 1]) for i in range(h)])
    mid_ = int(h * 0.55)
    K = []
    i = mid_
    while i > h * 0.1 and f[max(i - int(0.02 * h), 0) : i + 1].max() > 0.5:
        i -= 1
    if i < mid_ - 0.08 * h:
        K = [i]
    if not K:
        raise SheetError(
            "no collar found: the head and the top must be one piece, the top in another colour than the skin"
        )
    Cb = K[0]
    row = max(int(Cb - 0.024 * h), 0)
    sk = p.near(skin, [hair, top])
    n = np.nonzero(sk[row])[0]
    last = n[-1] if len(n) else 0
    n = (
        max(np.split(n, np.nonzero(np.diff(n) > max(3, 0.015 * p.w))[0] + 1), key=len) if len(n) else n
    )  # the widest stretch of skin: a lock of hair can pass for skin here and there
    if len(n) < 0.05 * p.w:
        raise SheetError("no neck found above the collar")
    throat = p.r[
        int(Cb - 0.06 * h) : int(Cb + 0.08 * h)
    ].min()  # the front of the neck: the hollow under the chin, so a beard in the same row does not count
    N = [(n[0] + min(throat, last)) / 2.0, row]
    how["neck"] = "middle of the neck just above the collar"
    seat = int(h * 0.6) if hem is None else int(hem[:, 1].min())
    q = back[seat : int(h * 0.97)]
    By = seat + int(np.argmin(q))
    how["hip"] = "just under the widest place of the seat"
    if By > h * 0.95 or By - seat < 0.01 * h:
        warn.append("no clear seat on the body piece: the hip comes from proportions")
        By = int(seat + 0.14 * (seat - Cb))
        how["hip"] = "usual proportion"
    H = [(back[By] + front[By]) / 2, By + 0.035 * (By)]
    ringS = [c for c in ring if c[1] < h * 0.5]
    ringH = [c for c in ring if c[1] >= h * 0.5]
    if ringH:
        H = [ringH[0][0], ringH[0][1]]
        how["hip"] = "circle on the sheet"
    if ringS:
        S = [ringS[0][0], ringS[0][1]]
        how["shoulder"] = "circle on the sheet"
    else:  # against the back, and low enough for the round top of the arm to lie on the body and not on a high collar
        Sy = Cb + 0.17 * (H[1] - Cb)
        r = arm["cap"]
        yy, xx = np.mgrid[-r : r + 1 : 2, -r : r + 1 : 2]
        o = np.hypot(xx, yy) <= r * 0.95
        neckw = min(throat, last) - n[0]
        Yc = next((i for i in range(int(Cb), int(Cb + 0.12 * h)) if p.wid[i] > 1.5 * neckw), int(Cb))
        for _ in range(40):
            S = [back[int(Sy)] + r * 1.03, Sy]
            Y = np.int32(S[1] + yy[o])
            X = np.int32(S[0] + xx[o])
            ok = (p.m[np.clip(Y, 0, h - 1), np.clip(X, 0, p.w - 1)] > 0) & (Y > Yc)
            if ok.mean() > 0.97 or Sy > Cb + 0.25 * (H[1] - Cb):
                break
            Sy += 0.004 * h
        how["shoulder"] = "the round top of the arm laid against the back"
    eye = find_eye(p, skin, Cb)
    if eye is None:
        warn.append("no eye found: this character will not blink on this drawing")
    nose, chin, fr = profile(p, eye["at"][1] if eye else 0.5 * Cb, Cb, h)
    my = nose + 0.43 * (chin - nose)
    mouth = [fr[int(my)] - 0.012 * h, my]
    how["mouth"] = "between the tip of the nose and the chin"
    ho = p.near(hair, [skin, top])
    bk = int(N[0])
    hb = np.nonzero(ho[: int(Cb + 0.1 * h), :bk].sum(1) > 0.05 * p.w)[0]
    hb = float(hb[-1]) if len(hb) else 0.0
    j = max(int(hb - 0.035 * h), 0)
    behind = (n[0] - p.l[j]) / h
    # the upper edge of the clothes, column by column: from the cloth up through its ink line to the skin
    is_top = p.near(top, [skin, hair])
    ink_ = p.lab[..., 0] < 30
    cl = []
    base_ = int(Cb + 0.1 * h)
    for x in range(int(back[base_]) + 4, int(front[base_]) - 3, 3):
        if not is_top[base_, x]:
            continue
        i = base_
        miss = 0
        last_ = i
        while i > Cb - 0.05 * h and miss < 3:
            i -= 1
            if p.m[i, x] and (is_top[i, x] or ink_[i, x]):
                last_ = i
                miss = 0
            else:
                miss += 1
        cl.append((x, last_))
    # what a sheet of faces needs to take the place of this head: top, chin, tip of the nose, and both edges of the neck in its row
    sil = p.m[row] > 0
    e0, e1 = int(n[0]), int(min(throat, last))
    e0 -= next((q for q in range(1, int(0.06 * p.w)) if not sil[e0 - q]), 1) - 1
    e1 = int(p.r[row]) if p.r[row] - e1 < 0.1 * p.w else e1
    nk = dict(
        row=row,
        edges=[e0, e1],
        throat=int(throat),
        collar=cl,
        chin=chin,
        nose=[float(fr[nose]), nose],
        top=int(np.argmax(p.wid * (p.l >= 0) > 0.2 * p.w)),
    )
    return (
        dict(neck=N, shoulder=S, hip=H, mouth=mouth),
        how,
        dict(
            face=nk,
            hem=hem,
            collar=Cb,
            eye=eye,
            hair=hair,
            top=top,
            pants=pants,
            hair_bottom=hb,
            hair_long=behind > 0.05,
            seat_width=front[By] - back[By],
            seat=By,
            seat_back=back[By],
        ),
        warn,
    )


def measure(sheet, out):
    os.makedirs(out, exist_ok=True)
    im = cv2.imread(sheet, cv2.IMREAD_COLOR)
    if im is None:
        raise SheetError("the picture cannot be read")
    bgc, tol, m, lb, st, big = pieces(im)
    if len(big) != 3:
        raise SheetError(f"expected three separate pieces (body, arm, leg), found {len(big)}")
    P = {i: Piece(im, lb == i, st[i, :4]) for i in big}
    {i: P[i].m.sum() for i in big}
    mw = {i: np.median(P[i].wid) for i in big}
    arm = min(big, key=lambda i: mw[i] * P[i].h)
    rest = [i for i in big if i != arm]

    def footed(i):
        p = P[i]
        w = p.wid
        return w[int(p.h * 0.93) :].max() / np.median(w[int(p.h * 0.7) : int(p.h * 0.85)])

    leg = max(rest, key=footed)
    body = [i for i in rest if i != leg][0]
    if footed(leg) < 1.25:
        raise SheetError("no leg with a foot seen from the side")
    p = P[leg]
    a = int(p.h * 0.8)
    up = (p.l[a] + p.r[a]) / 2
    low = p.h - 1 - int(p.h * 0.03)
    left = up - p.l[low] > p.r[low] - up
    if left:  # everything is measured looking to the right
        cv2.imwrite(out + "/mirrored.png", im[:, ::-1])
        d, r = measure(out + "/mirrored.png", out)
        r["mirrored"] = True
        return d, r
    warn = []
    R = {i: rings(P[i], None) for i in big}
    ink = np.zeros(m.shape, np.uint8)
    for i in big:
        p = P[i]
        q = np.zeros_like(p.m)
        for x, y, rx, ry in R[i]:
            cv2.ellipse(
                q,
                (int(round(x)), int(round(y))),
                (int(round(rx)), int(round(ry))),
                0,
                0,
                360,
                1,
                max(5, int(0.012 * p.h)),
            )
        inner = cv2.erode(np.pad(p.m, 1), np.ones((3, 3), np.uint8), iterations=max(3, int(0.007 * p.h)))[1:-1, 1:-1]
        ink[p.y : p.y + p.h, p.x : p.x + p.w] |= q & inner
    clean = cv2.inpaint(im, ink * 255, 5, cv2.INPAINT_TELEA) if ink.any() else im.copy()
    for i in big:
        P[i] = Piece(clean, lb == i, st[i, :4])
    A, ha, ia = arm_joints(P[arm], None)
    G, hg, ig = leg_joints(P[leg])
    B, hb, ib, w = body_joints(P[body], ia, ig, R[body])
    warn += w
    k = UNIT / (B["hip"][1])

    def to(i, q):
        return [round((q[0] + P[i].x) * k, 1), round((q[1] + P[i].y) * k, 1)]

    J = dict(
        torso={n: to(body, q) for n, q in B.items()},
        arm={n: to(arm, q) for n, q in A.items()},
        leg={n: to(leg, q) for n, q in G.items()},
    )

    def d(n, a, b):
        return float(np.hypot(J[n][a][0] - J[n][b][0], J[n][a][1] - J[n][b][1]))

    sole = max(J["leg"][q][1] for q in ("heel", "ball"))
    L = sole - J["leg"]["hip"][1]
    # generators draw the three pieces at slightly different sizes: bring them into human proportion, no more than needed
    want = L / UNIT
    reach = d("arm", "shoulder", "elbow") + d("arm", "elbow", "wrist")
    trunk = J["torso"]["hip"][1] - J["torso"]["shoulder"][1]
    ls = float(np.clip(1.0, 1.02 / want, 1.08 / want))
    ar = reach / trunk
    as_ = float(np.clip(1.0, np.float64(0.98) / ar, 1.12 / ar))
    wide = float(np.clip(ib["seat_width"] / (ig["seat_width"] * ls), 1.0, 1.3))
    if not 0.75 < ls < 1.35:
        warn.append(f"the leg is drawn at a very different size (x{ls:.2f})")
    if not 0.75 < as_ < 1.35:
        warn.append(f"the arm is drawn at a very different size (x{as_:.2f})")
    # the leg hangs where its seat lies exactly on the seat of the body piece
    Lh, Ax, pl, pb = J["leg"], J["leg"]["ankle"][0], P[leg], P[body]
    wb = Ax + ((pl.x + ig["seat_back"]) * k - Ax) * wide
    Lh["hip"] = [
        round(wb - ((pb.x + ib["seat_back"]) * k - J["torso"]["hip"][0]) / ls, 1),
        round((pl.y + ig["seat"]) * k + (J["torso"]["hip"][1] - (pb.y + ib["seat"]) * k) / ls, 1),
    ]
    # what of the trousers would show above the hem, outside the body, is not kept
    if ib["hem"] is not None:
        yy, xx = np.mgrid[0 : pl.h, 0 : pl.w]
        t = np.clip(((yy + pl.y) * k - Lh["hip"][1]) / (Lh["ankle"][1] - Lh["hip"][1]), -0.12, 1)
        wx = np.interp(t, [-0.12, 0.14, 0.53, 1], [wide, 1 + (wide - 1) * 0.7, 1 + (wide - 1) * 0.1, 1])
        X = ((Ax + ((xx + pl.x) * k - Ax) * wx - Lh["hip"][0]) * ls + J["torso"]["hip"][0]) / k - pb.x
        Y = (((yy + pl.y) * k - Lh["hip"][1]) * ls + J["torso"]["hip"][1]) / k - pb.y
        above = Y < np.interp(X, ib["hem"][:, 0], ib["hem"][:, 1]) - 1
        ok = (X >= 0) & (Y >= 0) & (X < pb.w - 1) & (Y < pb.h - 1)
        ins = np.zeros(X.shape, bool)
        inner = cv2.erode(np.pad(pb.m, 1), np.ones((3, 3), np.uint8), iterations=max(2, int(0.003 * pb.h)))[1:-1, 1:-1]
        ins[ok] = inner[Y[ok].astype(int), X[ok].astype(int)] > 0
        drop = above & ~ins & (pl.m > 0)
        lb[pl.y : pl.y + pl.h, pl.x : pl.x + pl.w][drop] = 0
    # a clean sheet: plain background, no circles, no watermark
    keep = np.isin(lb, big)
    wide_ = cv2.dilate(keep.astype(np.uint8), np.ones((3, 3), np.uint8)) > 0
    keep = keep | (wide_ & (m == 0))
    sheet2 = np.where(keep[..., None], clean, np.uint8([231] * 3))
    # inside a piece nothing may look like the background to the engine's edge search: it only follows what touches the rim, so only the rim matters
    # the outermost pixels of a drawing are mixed with the paper: they take the colour of the line beside them
    body_ = np.isin(lb, big).astype(np.uint8)
    al, sheet2 = matte(
        np.where(
            cv2.dilate(body_, np.ones((3, 3), np.uint8), iterations=2)[..., None] > 0, clean, np.uint8(bgc)
        ).astype(np.uint8),
        body_,
        bgc,
    )
    low_ = int(0.15 * im.shape[0])
    cv2.imwrite(
        out + "/sheet.png",
        cv2.copyMakeBorder(sheet2, 0, low_, 0, 0, cv2.BORDER_CONSTANT, value=[float(v) for v in bgc]),
    )
    cv2.imwrite(
        out + "/matte.png", cv2.copyMakeBorder(np.uint8(al * 255 + 0.5), 0, low_, 0, 0, cv2.BORDER_CONSTANT, value=0)
    )  # below: room for a finger that points down
    H, W = im.shape[:2]

    def bx(i, m_):
        return [
            round(v)
            for v in ((P[i].x) * k - m_, (P[i].y) * k - m_, (P[i].x + P[i].w) * k + m_, (P[i].y + P[i].h) * k + m_)
        ]

    hem = ib["hem"]
    ty = to(body, (0, 0))
    Cb = to(body, (0, ib["collar"]))[1]
    N, S, HH = J["torso"]["neck"], J["torso"]["shoulder"], J["torso"]["hip"]
    if hem is None:
        hl = [[bx(body, 0)[0], round(HH[1] - 60)], [bx(body, 0)[2], round(HH[1] - 60)]]
    else:
        x = np.linspace(hem[0, 0], hem[-1, 0], 7)
        hl = [[round(v) for v in to(body, (a, np.interp(a, hem[:, 0], hem[:, 1])))] for a in x]
        hl[0][0] -= 20
        hl[-1][0] += 20
    hy = [q[1] for q in hl]
    tb = bx(body, 12)
    tb[3] = max(hy) + 18
    hb_ = to(body, (0, ib["hair_bottom"]))[1]
    long = ib["hair_long"]

    def bgr(c):
        return [round(float(v)) for v in cv2.cvtColor(np.float32(c).reshape(1, 1, 3), cv2.COLOR_LAB2BGR)[0, 0] * 255]

    ch = S[1] + 78
    pc = P[body]
    yy = int(ch / k - pc.y)
    fr = (pc.x + pc.r[yy]) * k
    mx = (pc.x + (pc.l[yy] + pc.r[yy]) / 2) * k
    e = ib["eye"]
    sk = bgr(ia["skin"])
    draw = dict(
        background=231,
        neck=[round(Cb - 65), round(Cb + 45)],
        hair_swing=int(long),
        hair=dict(
            x=[round(N[0] - 145), round(N[0] + 25)],
            top=[round(ty[1] + 95), round(ty[1] + 345)],
            bottom=[round(hb_ + 15), round(hb_ + 65)],
        )
        if long
        else dict(x=[0, 1], top=[0, 1], bottom=[1, 2]),
        chest=[round(ch), round(mx), round(fr)],
        hem=[min(hy) - 150, max(hy) + 15],
        hem_line=hl,
    )
    if e:
        J["torso"]["eye"] = to(body, e["at"])
        q = [v * k / 2 for v in e["size"]]
        draw["eye"] = dict(
            lid=[round(q[0] * 1.35, 1), round(q[1] * 1.25, 1)],
            lid_dx=0,
            front=round(((e["front"] + pc.x) * k - J["torso"]["eye"][0]) / 2 - 3, 1),
            skin=[
                int(np.median(v))
                for v in np.moveaxis(
                    clean[
                        pc.y + int(e["at"][1] + e["size"][1] * 3),
                        pc.x + int(e["at"][0] - e["size"][0]) : pc.x + int(e["at"][0] + 1),
                    ],
                    -1,
                    0,
                )
            ],
            lash=[round(q[0] * 1.05, 1), round(q[1] * 0.75, 1)],
            half=[round(e["size"][0] * k, 1), round(e["size"][1] * k, 1)],
            edge=round((e["front"] + pc.x) * k, 1),
            hair=bgr(ib["hair"]),
            line=round(ia["line"] * k, 2),
        )
    else:
        J["torso"]["eye"] = [0, 0]
        draw["eye"] = dict(lid=[0, 0], lid_dx=0, front=5, skin=sk, lash=[0, 0])
    Lg = J["leg"]

    def y(t):
        return round(Lg["hip"][1] + (Lg["ankle"][1] - Lg["hip"][1]) * t)

    d_ = dict(
        name=os.path.basename(out),
        view="side",
        facing="right",
        sheet=os.path.abspath(out) + "/sheet.png",
        matte=os.path.abspath(out) + "/matte.png",
        coords_width=round(W * k, 3),
        colour_match=[[sk, sk]],
        torso=dict(box=tb, **J["torso"]),
        arm=dict(box=bx(arm, 20), scale=round(as_, 3), **J["arm"]),
        leg=dict(
            box=bx(leg, 12),
            scale=round(ls, 3),
            **(
                {
                    "widen": [
                        [y(-0.12), round(wide, 3)],
                        [y(0.14), round(1 + (wide - 1) * 0.7, 3)],
                        [y(0.53), round(1 + (wide - 1) * 0.1, 3)],
                        [y(1), 1.0],
                    ]
                }
                if wide > 1.02
                else {}
            ),
            vamp_x=round((pl.x + ig["vamp"]) * k - 6, 1),
            **J["leg"],
        ),
        draw=draw,
    )
    rep = dict(
        sheet=sheet,
        size=[W, H],
        unit=round(k, 4),
        how=dict(torso=hb, arm=ha, leg=hg),
        circles={n: len(R[i]) for n, i in (("torso", body), ("arm", arm), ("leg", leg))},
        scale=dict(arm=round(as_, 3), leg=round(ls, 3), leg_wider=round(wide, 3)),
        long_sleeve=ia["long"],
        long_hair=bool(long),
        free=[
            round(max([0] + [(P[i].x + P[i].w) * k for i in big if P[i].x < P[arm].x]) + 6),
            round(min([W * k] + [P[i].x * k for i in big if P[i].x > P[arm].x]) - 6),
        ],
        face=dict(
            row=to(body, (0, ib["face"]["row"]))[1],
            edges=[to(body, (v, 0))[0] for v in ib["face"]["edges"]],
            throat=to(body, (ib["face"]["throat"], 0))[0],
            collar=[to(body, q) for q in ib["face"]["collar"]],
            chin=to(body, (0, ib["face"]["chin"]))[1],
            top=to(body, (0, ib["face"]["top"]))[1],
            nose=to(body, ib["face"]["nose"]),
        ),
        line=round(ia["line"] * k, 2),
        hand_tip=to(arm, (0, ia["tip"]))[1],
        grip=[round((ia["grip"][0] - A["wrist"][0]) * k, 1), round((ia["grip"][1] - A["wrist"][1]) * k, 1)],
        colours=dict(
            skin=sk,
            sleeve=bgr(ia["sleeve"]),
            hair=bgr(ib["hair"]),
            top=bgr(ib["top"]),
            trousers=bgr(ib["pants"]),
            foot=bgr(ig["foot"]),
        ),
        face_split=round(J["torso"]["eye"][1] + 0.22 * (Cb - ty[1]) * 0.5, 1),
        warnings=warn,
        mirrored=False,
    )
    json.dump(d_, open(out + "/side.json", "w"), indent=1)
    json.dump(rep, open(out + "/report.json", "w"), indent=1)
    return d_, rep


if __name__ == "__main__":
    try:
        d, r = measure(sys.argv[1], sys.argv[2].rstrip("/"))
        json.dump(r, open(sys.argv[2].rstrip("/") + "/report.json", "w"), indent=1)
        print(json.dumps(r["scale"]), "warnings:", r["warnings"] or "none")
    except SheetError as e:
        print("REFUSED:", e)
        sys.exit(1)
