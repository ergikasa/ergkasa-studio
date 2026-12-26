"""A character package (erkasa.character/1) put together from meshes, morphs, bones and drawings that take turns.
Package units are those of the character's side sheet; y down, the floor at 0 between the feet. Angles of the motion engine are + forward."""

import json
import os
import hashlib
import numpy as np
import cv2

ss = lambda x, a, b: (lambda t: t * t * (3 - 2 * t))(np.clip((np.asarray(x, float) - a) / (b - a), 0, 1))
r3 = lambda v: [round(float(x), 3) for x in v]
LEVER = 1e6
swap = lambda s: (
    s.replace("_l_", "_@_").replace("_r_", "_l_").replace("_@_", "_r_")
    if "_l_" in s or "_r_" in s
    else (s[:-2] + "_r" if s.endswith("_l") else s[:-2] + "_l" if s.endswith("_r") else s)
)


def num(x):
    x = round(float(x), 2)
    return int(x) if x == int(x) else x  # a hundredth of a unit is far below a pixel


class Pkg:
    def __init__(s, out):
        s.out = out
        [os.makedirs(f"{out}/{d}", exist_ok=True) for d in ("parts", "textures")]
        s.tex = {}
        s.parts = []
        s.bones = [dict(id="root", at=[0, 0], angle=-90, length=0)]
        s.drives = {}
        s.ctl = {}
        s.views = []
        s.files = []
        s.contacts = []
        s.sockets = []
        s.view = None
        s.morphs = {}

    # ---- channels
    def channel(s, name, lo, hi, rest=0.0):
        s.ctl[name] = ([lo, hi], rest)
        s.drives.setdefault(name, [])

    def drive(s, ch, **d):
        assert ch in s.ctl, ch
        s.drives[ch].append(d)

    # ---- views: everything made between begin and end belongs to it; mirrored() makes the same character looking the other way
    def begin(s, id, lo, hi, centre):
        s.view = dict(id=id, yaw=[lo, hi], pitch=[-90, 90], center=dict(yaw=centre, pitch=0), parts=[], blend=0)
        s.mark = (len(s.parts), len(s.bones), {c: len(d) for c, d in s.drives.items()}, len(s.contacts), len(s.sockets))
        s.pre = id + "_"

    def end(s):
        s.view["parts"] = [p["id"] for p in s.parts[s.mark[0] :]]
        s.views.append(s.view)
        v, s.view = s.view, None
        return v

    def mirrored(s, id):
        """The view just finished, for somebody who looks to the other side: left and right change, shapes are the same."""
        v = s.views[-1]
        a, b, dn, c0, k0 = s.mark
        old = s.pre
        new = id + "_"
        n = lambda t: new + t[len(old) :] if t.startswith(old) else t
        P = []
        for q in s.parts[a:]:
            P.append(
                {
                    **q,
                    "id": n(q["id"]),
                    "vertices": [[round(-x, 3) + 0.0, y] for x, y in q["vertices"]],
                    "binding": {**q["binding"], "bones": [n(k) for k in q["binding"]["bones"]]},
                    "morphs": [
                        dict(id=s.other(m["id"]), deltas=[[i, round(-dx, 3) + 0.0, dy] for i, dx, dy in m["deltas"]])
                        for m in q["morphs"]
                    ],
                }
            )
        B = [
            {
                **k,
                "id": n(k["id"]),
                "parent": n(k["parent"]),
                "at": [round(-k["at"][0], 3) + 0.0, k["at"][1]],
                "angle": (180 - k["angle"] + 180) % 360 - 180,
            }
            for k in s.bones[b:]
        ]
        for ch, d in [(c, d[dn.get(c, 0) :]) for c, d in s.drives.items()]:
            for q in d:
                w = dict(q)
                if w["kind"] == "bone":
                    w.update(bone=n(w["bone"]), degPerUnit=-w["degPerUnit"])
                elif w["kind"] == "morph":
                    continue
                else:
                    w["part"] = n(w["part"])
                s.drives[swap(ch)].append(w) if swap(ch) in s.ctl else (_ for _ in ()).throw(KeyError(ch))
        s.parts += P
        s.bones += B
        s.contacts += [
            {**q, "id": n(q["id"]), "bone": n(q["bone"]), "at": [-q["at"][0], q["at"][1]]} for q in s.contacts[c0:]
        ]
        s.sockets += [
            {**q, "id": n(q["id"]), "bone": n(q["bone"]), "at": [-q["at"][0], q["at"][1]]} for q in s.sockets[k0:]
        ]
        s.views.append(
            dict(
                id=id,
                yaw=[-v["yaw"][1], -v["yaw"][0]],
                pitch=[-90, 90],
                center=dict(yaw=-v["center"]["yaw"], pitch=0),
                parts=[q["id"] for q in P],
                blend=0,
            )
        )

    def other(s, m):
        ch, lo, hi = s.morphs[m]
        c = swap(ch)
        k = c + m[len(ch) :]
        s.morph(c, k, lo, hi)
        return k

    # ---- skeleton
    def bone(s, id, parent, at):
        s.bones.append(
            dict(id=s.pre + id, parent="root" if parent == "root" else s.pre + parent, at=r3(at), angle=0, length=0)
        )
        return id

    def turn(s, ch, bone, k):
        s.drive(
            ch, kind="bone", bone=s.pre + bone, degPerUnit=round(float(k), 6)
        )  # clockwise degrees for one unit of the channel

    def slide(s, id, parent, at, **by):
        """A joint that moves: the runtime only turns bones, so it sits at the end of very long arms that turn by a hair. by: channel=(dx,dy) for one unit, measured from the channel's rest."""
        p = parent
        for ax in (0, 1):
            K = {c: v[ax] for c, v in by.items() if abs(v[ax]) > 1e-9}
            if not K:
                continue
            a = np.array(at, float) - (np.array([0, -LEVER]) if ax == 0 else np.array([LEVER, 0]))
            a = np.array(at, float) + (np.array([0, LEVER]) if ax == 0 else np.array([-LEVER, 0]))
            b = f"{id}_{'xy'[ax]}"
            s.bone(b, p, a)
            p = b
            for c, v in K.items():
                s.drive(c, kind="bone", bone=s.pre + b, degPerUnit=float(f"{np.degrees(v / LEVER):.9g}"))
        return s.bone(id, p, at)

    # ---- drawings
    def image(s, name, pre):
        """A premultiplied picture, saved once."""
        k = hashlib.sha256(np.ascontiguousarray(pre).tobytes()).hexdigest()
        if k not in s.tex:
            f = f"textures/{name}.png"
            assert f not in s.tex.values(), f
            a = pre[..., 3:].clip(0, 1)
            rgb = np.where(a > 1e-3, pre[..., :3] / np.maximum(a, 1e-3), 0)
            m = (a[..., 0] > 0.02).astype(np.uint8)
            if m.any() and not m.all():  # colour goes on under the transparent edge, so that no dark rim is mixed in
                _, L = cv2.distanceTransformWithLabels(1 - m, cv2.DIST_L2, 5, labelType=cv2.DIST_LABEL_PIXEL)
                ys, xs = np.where(m > 0)
                lut = np.zeros((L.max() + 1, 3))
                lut[L[ys, xs]] = rgb[ys, xs]
                rgb = lut[L]
            cv2.imwrite(f"{s.out}/{f}", np.dstack([rgb, a * 255]).clip(0, 255).round().astype(np.uint8))
            s.tex[k] = f
        return s.tex[k]

    def part(s, id, z, pre, g, T, uv, V, bones, W, morphs=(), show=(), name=None):
        """g: grid points, T: triangles, uv: their place in the picture (pixels), V: where they are at rest, W: weights.
        morphs: (channel, lo, hi, base, shift for one unit, per point): the points move in proportion to the channel; V is the shape at `base`.
        show: (channel, number) or (channel, from, to): the picture is there only for that value."""
        H, Wd = pre.shape[:2]
        a = cv2.dilate((pre[..., 3] > 0.02).astype(np.uint8), np.ones((3, 3), np.uint8))
        keep = []
        for t in T:
            q = uv[t]
            l = np.floor(q.min(0)).astype(int).clip(0)
            u = np.ceil(q.max(0)).astype(int) + 1
            if l[0] < Wd and l[1] < H and a[l[1] : u[1], l[0] : u[0]].any():
                keep.append(t)
        if not keep:
            return
        ys, xs = np.where(pre[..., 3] > 0.002)
        x0, x1, y0, y1 = max(xs.min() - 3, 0), xs.max() + 4, max(ys.min() - 3, 0), ys.max() + 4
        pre = pre[y0:y1, x0:x1]
        uv = uv - [x0, y0]  # the empty sheet around a drawing is not kept
        T = np.array(keep)
        used = np.unique(T)
        new = -np.ones(len(g), int)
        new[used] = np.arange(len(used))
        T = new[T]
        uv = uv[used]
        V = np.array(V, float)[used]
        W = np.array(W, float)[used]
        W = np.maximum(W, 0)
        W /= W.sum(1, keepdims=True)
        ws = []
        id = s.pre + id
        M = []
        for w in W:
            k = np.argsort(-w)[:4]
            k = [i for i in k if w[i] > 1e-3]
            q = w[k] / w[k].sum()
            v = [round(float(x), 4) for x in q]
            v[0] = round(v[0] + 1 - sum(v), 4)
            ws.append([[int(i), x] for i, x in zip(k, v)])
        for ch, lo, hi, base, D in morphs:
            D = np.array(D, float)[used]
            if abs(D).max() * (hi - lo) < 0.02:
                continue
            assert ch in s.ctl, ch
            lo = max(lo, s.ctl[ch][0][0])
            hi = min(hi, s.ctl[ch][0][1])
            V = V + D * (lo - base)
            m = f"{ch}_{lo:g}_{hi:g}".replace("-", "m").replace(".", "p")
            M.append(
                dict(
                    id=m,
                    deltas=[[i, num(d[0]), num(d[1])] for i, d in enumerate(D * (hi - lo)) if abs(d).max() > 0.005],
                )
            )
            s.morph(ch, m, lo, hi)
        for q in show:
            ch, a_, b_ = (q[0], q[1] - 0.5, q[1] + 0.5) if len(q) == 2 else q
            lo, hi = s.ctl[ch][0]
            if a_ > lo:
                s.drive(ch, kind="opacity", part=id, **{"from": round(a_ - 0.005, 4), "to": round(a_ + 0.005, 4)})
            if b_ < hi:
                s.drive(ch, kind="opacity", part=id, **{"from": round(b_ + 0.005, 4), "to": round(b_ - 0.005, 4)})
        s.parts.append(
            dict(
                id=id,
                z=z,
                opacity=1.0,
                vertices=[[num(x) for x in v] for v in V],
                binding=dict(kind="skin", bones=["root" if b == "root" else s.pre + b for b in bones], weights=ws),
                morphs=M,
                kind="texture",
                images=dict(medium=s.image(name or id, pre)),
                uv=[[num(x) for x in v] for v in uv],
                triangles=[[int(i) for i in t] for t in T],
            )
        )

    def morph(s, ch, m, lo, hi):  # all parts that move with a channel share the name of the shape
        if m not in s.morphs:
            s.morphs[m] = (ch, lo, hi)
            s.drive(ch, kind="morph", morph=m, **{"from": lo, "to": hi})

    # ---- writing
    def save(s, cid, name, identity, look):
        whole = lambda v: (
            {k: whole(x) for k, x in v.items()}
            if isinstance(v, dict)
            else [whole(x) for x in v]
            if isinstance(v, list)
            else int(v)
            if isinstance(v, float) and v == int(v)
            else v
        )
        identity = whole(identity)  # numbers are written as JavaScript writes them
        sha = lambda b: hashlib.sha256(b).hexdigest()
        F = []

        def entry(p, media, role):
            b = open(f"{s.out}/{p}", "rb").read()
            F.append(dict(path=p, sha256=sha(b), bytes=len(b), media=media, role=role))

        for v in s.views:
            f = f"parts/{v['id'].lower()}.json"
            json.dump(
                dict(schema="erkasa.character.parts/1", parts=[p for p in s.parts if p["id"] in set(v["parts"])]),
                open(f"{s.out}/{f}", "w", encoding="utf-8", newline="\n"),
                separators=(",", ":"),
            )
            entry(f, "application/json", "parts")
        for f in sorted(s.tex.values()):
            entry(f, "image/png", "texture")
        json.dump(look, open(f"{s.out}/reports_look.json", "w", encoding="utf-8", newline="\n"), indent=1)
        os.makedirs(f"{s.out}/reports", exist_ok=True)
        os.replace(f"{s.out}/reports_look.json", f"{s.out}/reports/look.json")
        entry("reports/look.json", "application/json", "report")
        C = [dict(channel=c, range=s.ctl[c][0], rest=s.ctl[c][1], drives=d) for c, d in s.drives.items() if d]
        canon = json.dumps(identity, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
        V = sorted(s.views, key=lambda v: v["yaw"][0])
        for c in C:
            assert len(c["drives"]) <= 64, (c["channel"], len(c["drives"]))
        m = dict(
            schema="erkasa.character/1",
            id=cid,
            version=1,
            name=name,
            purpose="reference",
            identity=identity,
            fingerprint=sha(canon.encode()),
            formats=dict(rig="erkasa.rig.layered/1", channels="erkasa.humanoid/1"),
            compatibility=dict(minRuntime=3),
            origin="root",
            skeleton=dict(bones=s.bones, sockets=s.sockets, contacts=s.contacts),
            controls=C,
            views=dict(body=dict(yawChannel="body_yaw", views=V)),
            face=dict(aus=[], visemes=[]),
            eyes=[],
            hands=[],
            wardrobe=[],
            capabilities=dict(
                channels=[c["channel"] for c in C] + ["body_yaw"],
                views=dict(body=[v["id"] for v in V]),
                face=dict(aus=[], visemes=[], blink=False, gaze=False, jaw=False),
                hands=dict(fingers=False),
                locomotion=[],
                interactions=[],
                wardrobe=[],
                lod=["medium"],
                evidence=[],
            ),
            files=F,
            provenance=dict(origin="builder", tool="tools/character-gen"),
            license="LicenseRef-Erkasa-Original",
            approval=dict(
                status="pending",
                note="Made automatically from two drawn sheets; waits for the Product Owner's approval.",
            ),
        )
        json.dump(m, open(f"{s.out}/character.json", "w", encoding="utf-8", newline="\n"), indent=1, ensure_ascii=False)
        print(
            cid,
            len(s.parts),
            "parts",
            len(s.bones),
            "bones",
            len(s.tex),
            "pictures",
            sum(len(p["triangles"]) for p in s.parts),
            "triangles",
            sum(f["bytes"] for f in F) // 1024,
            "KB",
            {v["id"]: v["yaw"] for v in V},
        )
