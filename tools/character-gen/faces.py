"""A sheet of heads in profile, one expression each, takes the place of the head on the parts sheet. No number is typed in: the
heads are found, laid over each other, and set on the neck of the body by chin, crown and neck.
Order on the sheet, row by row: 8 heads neutral smile talk ah / o sad angry surprised; 6 heads neutral smile talk / ah sad (or angry) surprised."""

import sys
import numpy as np
import cv2
import os

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import measure as M

ORDER = {
    8: ["neutral", "smile", "talk", "ah", "o", "sad", "angry", "surprised"],
    6: ["neutral", "smile", "talk", "ah", "sad", "surprised"],
}


def EL(n):
    return cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * n + 1, 2 * n + 1))


def ss(x, a, b):
    return (lambda t: t * t * (3 - 2 * t))(np.clip((np.asarray(x, float) - a) / (b - a), 0, 1))


def read(sheet, names=None):
    """the heads of the sheet, all in the frame of the first: colours, masks, the parts that differ"""
    im = cv2.imread(sheet, cv2.IMREAD_COLOR)
    if im is None:
        raise M.SheetError("the sheet of faces cannot be read")
    bgc, tol, m, lb, st, big = M.pieces(im)
    if len(big) not in ORDER:
        raise M.SheetError(f"expected 8 (or 6) separate heads, found {len(big)}")
    mid = np.median([st[i, 3] for i in big])
    big = sorted(big, key=lambda i: (st[i, 1] > st[:, 1][big].min() + mid * 0.7, st[i, 0]))
    names = names or ORDER[len(big)]
    g = cv2.cvtColor(im, cv2.COLOR_BGR2GRAY)
    x0, y0, w, h = [int(v) for v in st[big[0], :4]]
    P0 = M.Piece(im, lb == big[0], st[big[0], :4])
    # paper seen between locks of hair, behind the face
    paper = (np.abs(im.astype(int) - bgc).max(2) < tol).astype(np.uint8)
    n_, l_, s_, c_ = cv2.connectedComponentsWithStats(paper & (m > 0).astype(np.uint8), connectivity=4)
    for i in big:
        for j in np.unique(l_[lb == i]):
            if j and s_[j, 4] > 2e-4 * w * h and c_[j][0] < st[i, 0] + 0.42 * w:
                lb[l_ == j] = 0
    neckmid = (P0.l[int(h * 0.93)] + P0.r[int(h * 0.93)]) / 2
    pad = int(0.06 * w)
    T = g[y0 : y0 + int(h * 0.62), x0 : x0 + int(w * 0.62)]
    O = {}
    for n, i in zip(names, big):
        x, y = int(st[i, 0]), int(st[i, 1])
        u, v = max(x - pad * 2, 0), max(y - pad * 2, 0)
        r = cv2.matchTemplate(
            g[v : y + int(h * 0.62) + pad * 2, u : x + int(w * 0.62) + pad * 2], T, cv2.TM_CCOEFF_NORMED
        )
        _, best, _, at = cv2.minMaxLoc(r)
        if best < 0.9:
            raise M.SheetError(
                f'the head "{n}" is drawn differently from the first one (likeness {best:.2f}): only brows, eye and mouth may change'
            )
        O[n] = (u + at[0], v + at[1], best, i)
    H, W = h + 2 * pad + int(0.12 * h), w + 2 * pad + int(0.08 * w)
    C = {}
    big_im = cv2.copyMakeBorder(im, 2 * H, 2 * H, 2 * W, 2 * W, cv2.BORDER_REPLICATE)
    big_lb = cv2.copyMakeBorder(lb, 2 * H, 2 * H, 2 * W, 2 * W, cv2.BORDER_CONSTANT, value=0)
    for n, (x, y, _, i) in O.items():
        Y, X = 2 * H + y - pad, 2 * W + x - pad
        C[n] = (big_im[Y : Y + H, X : X + W].copy(), (big_lb[Y : Y + H, X : X + W] == i).astype(np.uint8))
    f0, m0 = C["neutral"]
    ys, xs = np.nonzero(m0)
    p = M.Piece(f0, m0, (int(xs.min()), int(ys.min()), int(np.ptp(xs)) + 1, int(np.ptp(ys)) + 1))
    if neckmid > w * 0.62:
        raise M.SheetError("the heads look to the left; they must look to the right")
    # what differs from the calm face: strokes, not the trembling of a line that is drawn again
    D = {}
    for n, (f, m_) in C.items():
        d = np.maximum(np.abs(f.astype(int) - f0).max(2), 90 * (m_ != m0)) > 40
        d = cv2.morphologyEx(d.astype(np.uint8), cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
        k, l_, s_, _ = cv2.connectedComponentsWithStats(d, connectivity=8)
        d = np.isin(l_, [i for i in range(1, k) if s_[i, 4] > 6e-5 * w * h]).astype(np.uint8)
        d[:, : p.x + int(0.45 * w)] = 0
        D[n] = cv2.dilate(d, EL(max(4, int(0.014 * w))))
    return dict(bgc=bgc, C=C, D=D, p=p, O={n: round(o[2], 3) for n, o in O.items()}, line=None)


def own_head(parts, rep):
    """the head of the parts sheet with a neck that ends in a straight cut, on plain paper: colours and mask"""
    im = cv2.imread(parts, cv2.IMREAD_COLOR)
    _, _, _, lb, st, big = M.pieces(im)
    body = min(big, key=lambda i: st[i, 0])
    F, u = rep["face"], rep["unit"]
    y0, chin = int(st[body, 1]), F["chin"] / u
    a, b = F["edges"][0] / u, F["throat"] / u
    end = int(chin + 0.2 * (chin - y0))
    line = max(2, round(rep["line"] / u / 2))
    m = (lb == body).astype(np.uint8)
    # the last row where the whole neck is free: from there it is drawn on, straight down to the cut
    row = int(min(min(y for x, y in F["collar"] if F["edges"][0] < x < F["throat"]), F["row"]) / u) - 2 * line
    skin = np.float32(M.lab(rep["colours"]["skin"])[0])
    c = np.linalg.norm(cv2.cvtColor(np.float32(im[row : row + 1]) / 255, cv2.COLOR_BGR2LAB)[0] - skin, axis=1) < 20
    left = right = int((a + b) / 2)
    while left > a - 6 * line and c[left - 1]:
        left -= 1
    while right < b and c[right + 1]:
        right += 1
    X, Y = np.meshgrid(np.arange(im.shape[1]), np.arange(im.shape[0]))
    keep = m * ((Y < row) | ((X > right) & (Y < chin + 3 * line)) | ((X < left - 2 * line) & (Y < F["row"] / u)))
    k, l_, s_, _ = cv2.connectedComponentsWithStats(keep.astype(np.uint8), connectivity=8)
    keep = (l_ == 1 + int(np.argmax(s_[1:, 4]))).astype(np.uint8)
    neck = im.copy()
    neck[:] = rep["colours"]["skin"]
    below = int(max(row, chin))
    for p, q in (((left, row), (left, end)), ((right, below), (right, end)), ((left, end), (right, end))):
        cv2.line(neck, p, q, (26, 24, 24), 2 * line, cv2.LINE_AA)
    box = np.zeros_like(m)
    cv2.rectangle(box, (left - line, row - 1), (right + line, end + line - 1), 1, -1)
    box[:below, right:] = 0
    out = np.where(keep[..., None] > 0, im, neck)
    mask = np.maximum(keep, box)
    x0, x1 = np.nonzero(mask.any(0))[0][[0, -1]]
    return out[y0 : end + line, x0 : x1 + 1], mask[y0 : end + line, x0 : x1 + 1]


def eight_times(parts, rep, size=(2048, 1152)):
    """the reference for the sheet of faces: the person's own head, eight times, where the eight heads must be"""
    head, m = own_head(parts, rep)
    k = 0.72 * size[1] / 2 / head.shape[0]
    head = cv2.resize(head, None, fx=k, fy=k, interpolation=cv2.INTER_AREA if k < 1 else cv2.INTER_CUBIC)
    m = cv2.GaussianBlur(cv2.resize(m.astype(np.float32), head.shape[1::-1]), (0, 0), 0.7)[..., None]
    sheet = np.full((size[1], size[0], 3), 0xE7, np.uint8)
    h, w = head.shape[:2]
    for i in range(8):
        x, y = int((i % 4 + 0.5) * size[0] / 4 - w / 2), int((i // 4 + 0.5) * size[1] / 2 - h / 2)
        sheet[y : y + h, x : x + w] = (head * m + sheet[y : y + h, x : x + w] * (1 - m)).astype(np.uint8)
    return sheet


def marks(f, m, skin, box, thick):
    """the thick shapes of a part of the face that are not skin (a moustache, a beard, a brow; no strokes): mask and colours"""
    x0, y0, x1, y1 = [int(v) for v in box]
    c = cv2.cvtColor(np.float32(f[y0:y1, x0:x1]) / 255, cv2.COLOR_BGR2LAB)
    o = (np.linalg.norm(c - np.float32(skin), axis=2) > 20) & (cv2.erode(m, EL(3))[y0:y1, x0:x1] > 0)
    return cv2.morphologyEx(o.astype(np.uint8), cv2.MORPH_OPEN, EL(thick)), c


def belongs(S, q):
    """what belongs to the person, for every head: how much moustache or beard (share of the calm head's), how light the brows are"""
    p, names = S["p"], list(S["C"])
    f0, m0 = S["C"]["neutral"]
    ex, ey = q["eye"]["at"][0] + p.x, q["eye"]["at"][1] + p.y
    ew, eh = q["eye"]["size"]
    f = cv2.cvtColor(np.float32(f0) / 255, cv2.COLOR_BGR2LAB)
    # the skin of the cheek: the neck may be in the shade, or in a collar
    cheek = f[int(ey + 1.3 * eh) : int(ey + 2.6 * eh), int(ex - 1.8 * ew) : int(ex + 0.4 * ew)]
    skin = np.median(cheek.reshape(-1, 3), 0)
    # the lower face, in front of the ear
    low = (ex - 2.2 * ew, q["nose"] + p.y, m0.shape[1], q["chin"] + p.y - 0.02 * p.h)
    t = max(3, int(0.012 * p.h))
    o, c = marks(f0, m0, skin, low, t)
    has = bool(o.sum() > 0.003 * p.h * p.h)
    hair = {n: 1.0 for n in names}
    if has:
        col = np.median(c[o > 0], 0)
        size = {n: sum_like(marks(*S["C"][n], skin, low, t), col) for n in names}
        hair = {n: size[n] / max(size["neutral"], 1) for n in names}
    up = (ex - 2.4 * ew, ey - 5.5 * eh, ex + 2.2 * ew, ey - 1.1 * eh)
    brow = {}
    for n in names:
        o, c = marks(*S["C"][n], skin, up, 2)
        L = c[..., 0][o > 0]
        brow[n] = np.percentile(L, (50, 75)) if len(L) > 0.0004 * p.h * p.h else None
    return has, hair, brow


def same_everywhere(S, q, own=None):
    """a moustache or beard and the colour of the brows must be the same on all heads, and the faces must differ. own: the sheet with
    the person's own head, read the same way. Returns what is wrong, in words for the image model"""
    names, wrong = list(S["C"]), []
    at = lambda l: ", ".join(str(names.index(n) + 1) for n in l)
    has, hair, brow = belongs(S, q)
    if own:
        had, _, was = belongs(*own)
        if had and not has:
            wrong.append("the moustache or beard of the person is missing: it must be on all eight heads")
        if had is False and has:
            wrong.append("the person has no moustache and no beard: take it away on all eight heads")
        if was["neutral"] is not None and brow["neutral"] is not None and unlike(was["neutral"], brow["neutral"]):
            wrong.append("the eyebrows have another colour than those of the person")
    gone = [n for n in names if hair[n] < 0.45]
    if gone:
        wrong.append(f"the moustache or beard of head 1 is missing on head {at(gone)}: it must be on all eight heads")
    if brow["neutral"] is not None:
        other = [n for n in names if brow[n] is not None and unlike(brow[n], brow["neutral"])]
        if other:
            wrong.append(
                f"the eyebrows on head {at(other)} have another colour than on head 1: keep their colour, change only their position"
            )
    nose = int(q["nose"] + S["p"].y)
    still = [n for n in names if n not in ("neutral", "angry") and not S["D"][n][nose:].any()]
    still += ["angry"] if "angry" in names and not S["D"]["angry"][:nose].any() else []
    if still:
        wrong.append(f"the expression on head {at(still)} is the same as on head 1")
    return wrong


def unlike(a, b):  # both measures: the outline of a light brow, or the white of a wide eye, must not decide alone
    return bool(np.all(np.abs(a - b) > 30))


def sum_like(found, col):
    o, c = found
    return float(((np.linalg.norm(c - col, axis=2) < 18) & (o > 0)).sum())


def place(S, rep, side):
    """how large the heads are on this body, where, and the two rows that matter: between eye and mouth, and where the neck begins"""
    p = S["p"]
    F = rep["face"]
    h = p.h
    skin = p.colour(h * 0.93, h * 0.97, 0.3, 0.6)
    eye = M.find_eye(p, skin, h * 0.95)
    if eye is None:
        raise M.SheetError("no eye found on the calm face")
    nose, chin, fr = M.profile(p, eye["at"][1], h * 0.97, h)
    top = int(np.argmax(p.wid > 0.2 * p.w))
    under = F["chin"] > F["row"] - 6
    k = (F["chin"] - F["top"]) / (chin - top)  # units of the body for one pixel of the faces
    throat = p.r[int(chin + 0.02 * h) : int(h * 0.97)].min() if chin + 0.02 * h < h * 0.95 else p.r[int(h * 0.95)]
    nr = int(min(chin + (F["row"] - F["chin"]) / k, h * 0.95)) if not under else int(min(chin + 0.03 * h, h * 0.95))
    nb = [p.l[max(nr, int(h * 0.86))], throat if under else p.r[nr]]
    edges = [F["edges"][0], F["throat"] if under else F["edges"][1]]
    x = (edges[0] + edges[1]) / 2 - (nb[0] + nb[1]) / 2 * k
    y = F["chin"] - chin * k
    first = min(
        [
            int(np.nonzero(d[int(p.y + nose + 0.02 * h) :].any(1))[0][0])
            for n, d in S["D"].items()
            if d[int(p.y + nose + 0.02 * h) :].any()
        ]
        or [int(0.06 * h)]
    )
    split = nose + 0.02 * h + first - 2
    return dict(
        k=k,
        x=x - p.x * k,
        y=y - p.y * k,
        eye=eye,
        nose=nose,
        chin=chin,
        split=split + p.y,
        neck=[nb[0] + p.x, nb[1] + p.x],
        edges=edges,
        row=nr + p.y,
        under=under,
        skin=skin,
        bottom=p.y + h,
        nose_at=[float(fr[nose]) * k + x, nose * k + y],
    )


def shut_eye(f, m, p, e, skin, line):
    """the same head with its eye closed; the brow stays"""
    ex, ey = e["at"][0] + p.x, e["at"][1] + p.y
    hw, hh = e["size"]
    lab = cv2.cvtColor(np.float32(f) / 255, cv2.COLOR_BGR2LAB)
    non = (np.linalg.norm(lab - np.float32(skin), axis=2) > 11) & (m > 0)
    M_ = np.zeros(m.shape, np.uint8)
    y0, y1 = ey - hh, ey + hh
    edge = e["front"] + p.x
    for x in range(int(ex - hw * 1.55), int(min(ex + hw * 1.35, edge - line * 1.2)) + 1):
        c = non[int(y0 - 1.1 * hh) : int(y1 + 0.5 * hh), x]
        o = int(y0 - 1.1 * hh)
        i = 0
        while i < len(c):
            if not c[i]:
                i += 1
                continue
            j = i
            while j < len(c) and c[j : j + 2].any():
                j += 1
            if j + o > y0 - 0.3 * hh and i + o < y1 + 0.25 * hh:
                M_[int(max(i + o, y0 - 0.42 * hh)) : j + o, x] = 1
            i = j
    M_ = cv2.dilate(M_, EL(max(2, int(line * 0.6))))
    M_[:, int(edge - line * 1.1) :] = 0
    a = cv2.GaussianBlur(M_.astype(np.float32), (0, 0), 1.0)[..., None]
    yy = int(ey + hh * 1.9)
    ref = np.median(f[yy - 3 : yy + 4, int(ex - hw * 0.6) : int(ex + hw * 0.3)].reshape(-1, 3), 0)
    g = f * (1 - a) + np.float32(ref) * a
    Z = 4
    t = np.linspace(-1, 1, 40)
    pts = np.array([[ex + hw * 1.02 * u, ey + hh * (0.22 + 0.5 * (1 - u * u))] for u in t])
    la = np.zeros((m.shape[0] * Z, m.shape[1] * Z), np.uint8)
    cv2.polylines(la, [np.int32((pts + 0.5) * Z * 16)], False, 255, max(3, int(line * 0.95 * Z)), cv2.LINE_AA, 4)
    la = cv2.resize(la, m.shape[::-1], interpolation=cv2.INTER_AREA).astype(np.float32)[..., None] / 255
    la[:, int(edge - line * 0.6) :] = 0
    return g * (1 - la) + np.float32([28, 26, 30]) * la


def attach(A, C, rep, sheet, names=None):
    """gives the puppet A its faces: for every expression the head with open and with shut eyes, as pictures over the region A.hb"""
    S = read(sheet, names)
    q = place(S, rep, C)
    p = S["p"]
    K = A.K
    k = q["k"]
    own = np.float32(rep["colours"]["skin"])
    f0, m0 = S["C"]["neutral"]
    H, W = m0.shape
    sk = cv2.cvtColor(np.float32(q["skin"]).reshape(1, 1, 3), cv2.COLOR_LAB2BGR)[0, 0] * 255
    b0 = np.array(C["torso"]["box"], float)
    # how thick the lines are here and on the body
    o = []
    for i in range(int(p.h * 0.05), int(p.h * 0.35), 2):
        r = p.lab[i, max(p.r[i] - int(0.12 * p.w), 0) : p.r[i] + 1, 0][::-1]
        z = np.nonzero(r > 0.5 * (r.min() + np.median(r)))[0]
        z = z[z > int(np.argmin(r))]
        o += [z[0]] if len(z) else []
    line = float(np.median(o)) if o else 3.0
    more = max(0.0, (rep["line"] / k - line) / 2)
    more = min(more, line * 0.4)
    ex, ey = q["eye"]["at"][0] + p.x, q["eye"]["at"][1] + p.y
    hw, hh = q["eye"]["size"]

    def bolder(f):
        if more < 0.4:
            return f
        L = cv2.cvtColor(np.float32(f) / 255, cv2.COLOR_BGR2LAB)[..., 0]
        ink = np.clip((36 - L) / 14, 0, 1).astype(np.float32)
        yy, xx = np.mgrid[0:H, 0:W]
        ink[(np.abs(xx - ex) < hw * 1.9) & (np.abs(yy - ey) < hh * 3.2)] = 0
        r = int(np.ceil(more))
        w = cv2.dilate(ink, EL(r))
        w = ink + (w - ink) * min(more / r, 1)
        return f * (1 - w[..., None]) + np.float32([24, 22, 26]) * w[..., None]

    out = {}
    under = q["under"]
    ub, ue = q["neck"], q["edges"]
    hb = [
        min(b0[0], q["x"]) - 4,
        max(min(b0[1], q["y"]) - 4, 0),
        max(b0[2], q["x"] + W * k) + 4,
        max(rep["face"]["row"], q["y"] + (q["bottom"]) * k) + 70,
    ]
    x0, y0, x1, y1 = [int(v * K) for v in hb]
    x1 = min(x1, A.w)
    y1 = min(y1, A.h)
    hh_, ww_ = y1 - y0, x1 - x0
    # from a place on the body back to the sheet of faces; near the neck the width follows the neck of the body
    Yu, Xu = np.mgrid[0:hh_, 0:ww_].astype(np.float32)
    Yu = (Yu + y0 + 0.5) / K
    Xu = (Xu + x0 + 0.5) / K
    my = (Yu - q["y"]) / k - 0.5
    mx = (Xu - q["x"]) / k - 0.5
    t = ss(my, p.y + q["chin"] - 0.10 * p.h, max(q["row"], p.y + q["chin"] + 2))
    inner = ub[0] + (Xu - ue[0]) * (ub[1] - ub[0]) / (ue[1] - ue[0])
    left = np.where(Xu < ue[0], ub[0] + (Xu - ue[0]) / k, np.where(Xu > ue[1], ub[1] + (Xu - ue[1]) / k, inner))
    front = np.clip((mx - ub[1]) / (0.06 * p.w), 0, 1)
    behind = np.clip((ub[0] - mx) / (0.06 * p.w), 0, 1)
    t = t * (1 - ss(np.maximum(front, behind), 0.2, 1))
    mx = (mx * (1 - t) + left * t).astype(np.float32)
    my = np.minimum(my, q["bottom"] - line * 2 - 4).astype(
        np.float32
    )  # below the drawn neck its last row goes on, under the clothes
    s_ = k * K

    def lay(f, a):
        w = np.exp(-((f - sk) ** 2).sum(2) / (2 * 34**2))[..., None]
        f = np.clip(f + w * (own - sk), 0, 255)
        u = np.dstack([f * a[..., None], a]).astype(np.float32)
        u = cv2.GaussianBlur(u, (0, 0), 0.35 / s_) if s_ < 0.9 else u
        return cv2.remap(u, mx, my, cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT)

    for n, (f, m) in S["C"].items():
        a = cv2.GaussianBlur(S["D"][n].astype(np.float32), (0, 0), 1.2)[..., None]
        g = f * a + f0 * (1 - a)
        mm = np.where(S["D"][n] > 0, m, m0).astype(np.uint8)
        pn = M.Piece(
            np.uint8(np.clip(g, 0, 255)), mm, (p.x, p.y, min(p.w + int(0.06 * p.w), W - p.x), min(p.h, H - p.y))
        )
        e = M.find_eye(pn, q["skin"], p.h * 0.95) or q["eye"]
        e = e if abs(e["at"][0] - q["eye"]["at"][0]) < hw else q["eye"]
        al, g = M.matte(np.uint8(np.clip(g, 0, 255)), mm, S["bgc"])
        g = g.astype(np.float32)
        out[n] = (lay(bolder(g), al), lay(bolder(shut_eye(g, mm, pn, e, q["skin"], line)), al))
    A.faces = out
    A.hb = (x0, y0, x1, y1)
    Y_ = np.arange(y0, y1)
    C["head"] = dict(at=[0, 0], scale=1, split_y=q["y"] + q["split"] * k)
    A.hsplit = np.clip(C["head"]["split_y"] * K - Y_, -3, 3)[:, None, None].astype(np.float32) / 6 + 0.5
    bx = slice(max(int(b0[0] * K) - 2, 0), int(b0[2] * K) + 2)
    base = A.img0.copy()
    yy = np.arange(A.h)[:, None].astype(np.float32)
    row = rep["face"]["row"]
    if under:  # the clothes lie over the neck
        cx, cy = np.array(rep["face"]["collar"], float).T * K
        X = np.arange(A.w)
        cut = np.interp(X, cx, cy).astype(np.float32)
        # the outline of the old neck stands on the collar like a thorn: anything narrower than three lines goes
        n = 2 * int(1.6 * rep["line"] * K) + 1
        cut = cv2.morphologyEx(cut[None], cv2.MORPH_CLOSE, np.ones((1, n), np.uint8), borderType=cv2.BORDER_REPLICATE)[
            0
        ]
        top = np.clip(yy - cut[None] + 0.5, 0, 1)
        A.hcut = np.float32(1)
    else:  # neck on neck; the chin may hang lower in front of it
        top = np.repeat(np.clip((yy - (row - 5) * K) / (5 * K) + 0.5, 0, 1), A.w, 1)
        fr = np.clip(((np.arange(x0, x1) + 0.5) / K - ue[1] - 3) / 3, 0, 1)[None]
        A.hcut = np.maximum(np.clip(((row + 5) * K - Y_) / (8 * K) + 0.5, 0, 1)[:, None], fr)[..., None].astype(
            np.float32
        )
    base[:, bx] *= top[:, bx][..., None].astype(np.float32)
    al = (base[:, bx, 3] > 0.3).astype(np.uint8)
    n_, l_, st_, _ = cv2.connectedComponentsWithStats(al, connectivity=8)
    if n_ > 2:
        keep = 1 + int(np.argmax(st_[1:, 4]))
        sub = base[:, bx]
        sub[cv2.dilate((l_ == keep).astype(np.uint8), np.ones((3, 3), np.uint8)) == 0] = (
            0  # what is left of the old hair
        )
    A.base = base.astype(np.float32)
    A.under = under
    return dict(
        heads=S["O"],
        scale=round(k, 4),
        at=[round(q["x"], 1), round(q["y"], 1)],
        under_the_collar=bool(under),
        line=[round(line * k, 1), rep["line"]],
        nose_off=[
            round(q["nose_at"][0] - rep["face"]["nose"][0], 1),
            round(q["nose_at"][1] - rep["face"]["nose"][1], 1),
        ],
    )
