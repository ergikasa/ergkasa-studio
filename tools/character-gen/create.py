"""A story, or a picture the user uploads -> characters that move. Nobody asks for a drawing, looks at it or measures it in between.

    pnpm character:create check                                 is everything here, does the service take the key? no picture
    pnpm character:create example                               one person of the example story
    pnpm character:create story STORY.txt CAST.json             everybody in a cast (--only NAME for one)
    pnpm character:create upload PICTURE.png NAME man|woman     the user's own main character
    pnpm character:create sheets PARTS.png FACES.png NAME man|woman    from two sheets that are already there, no image service

The image model stands behind a small interface (painters.py). The cast is still written by hand or by a language model outside this
program; it is checked field by field. Keys are read from the .env of the repository and are never printed or stored."""

import argparse
import importlib.util
import json
import os
import re
import shutil
import sys
import time

from common import HERE, REPO, StepError, load, motion, run, save

MISSING = [m for m in ("cv2", "numpy", "scipy") if not importlib.util.find_spec(m)]
if MISSING:
    print(f"missing Python packages: {', '.join(MISSING)}. Install them with:")
    print(f'  "{sys.executable}" -m pip install -r tools/character-gen/requirements.txt')
    sys.exit(1)

import cv2  # noqa: E402
import faces as F  # noqa: E402
import measure as M  # noqa: E402
import numpy as np  # noqa: E402
import painters as W  # noqa: E402

TRIES = 3
STYLE = "Clean vector cartoon style, even dark outline, flat colours with soft simple shading. Plain light grey background (#E7E7E7), nothing else in the picture. No text, no labels, no guide lines, no shadows on the ground."
PARTS = (
    """{refs}Character parts sheet for 2D cut-out animation, wide 16:9 image. {who}
Exactly THREE separate pieces, side by side with wide empty space between them, all at the same scale, all seen exactly from the side, facing RIGHT:
1. LEFT: head, neck, torso and hips in one piece, strict profile, mouth closed, eye open with the white of the eye visible. NO arm on this piece. The top ends at the waist, below it the hips and the top of the thighs, cut off straight.
2. MIDDLE: one whole arm hanging straight down, round shoulder top, sleeve, relaxed hand at the end, fingers down.
3. RIGHT: one whole straight leg standing, from the waist to the shoe, shoe pointing right, sole flat.
The top and the trousers have clearly different colours. No joint circles. Pieces do not touch each other or the edges. """
    + STYLE
)
FACES = (
    """Picture 1 shows the head of one person EIGHT times, in 4 columns and 2 rows. Draw this picture again: every head stays exactly where it is, same size, same strict side profile facing RIGHT, same outline, same line thickness, neck ending in a straight cut, no clothes, no collar.
{who}Copy these onto ALL EIGHT heads without any change: hair, ear, nose, skin, wrinkles, the colour and thickness of the eyebrows, and any moustache or beard. A moustache or beard stays also when the mouth is open: the mouth opens below it. Add nothing that is not in picture 1: no freckles, no make-up, no other hair.
Change ONLY the position of the eyebrows, the opening of the eye, and the mouth:
Row 1: 1 neutral, mouth closed, as in picture 1. 2 happy smile, mouth closed. 3 speaking, mouth slightly open. 4 speaking, mouth wide open "ah", jaw down.
Row 2: 5 speaking, small round mouth "oh". 6 sad, mouth closed, corners down. 7 angry, eyebrows down, mouth closed. 8 surprised, eyebrows up, mouth open.
Wide 16:9 image, wide empty space between the heads. """
    + STYLE
)
FIELDS = dict(name=str, build=("man", "woman"), age=int, hair=str, face=str, top=str, trousers=str, shoes=str, part=str)


class Files:  # stands in for the image model: the pictures of a folder, one for every request, in order
    model = "files"

    def __init__(s, folder):
        s.folder, s.n, s.back, s.units = folder, {}, 0, 0

    def paint(s, kind, prompt, refs):
        s.n[kind] = s.n.get(kind, 0) + 1
        s.back += 1
        s.units += 1 + len(refs)
        im = cv2.imread(f"{s.folder}/{kind}_{s.n[kind]}.png", cv2.IMREAD_COLOR)
        if im is None:
            raise W.PaintError(f"no picture {kind}_{s.n[kind]}.png in {s.folder}")
        return im


def cast_of(story, answer):
    """what the language model answered, checked field by field; a cast that cannot be drawn is sent back"""
    a = load(answer)
    wrong = []
    if not 1 <= len(a.get("characters", [])) <= 4:
        wrong.append("one to four characters")
    for c in a.get("characters", []):
        for k, t in FIELDS.items():
            v = c.get(k)
            if not (v in t if isinstance(t, tuple) else isinstance(v, t) and v != ""):
                wrong.append(f"{c.get('name', '?')}.{k}")
        if isinstance(c.get("age"), int) and not 18 <= c["age"] <= 85:
            wrong.append(f"{c['name']}.age: only adults can be drawn with these proportions")
        if not re.search(r"\b" + re.escape(c.get("name", "")), story):
            wrong.append(f"{c.get('name')} is not in the story")
        if c.get("top") == c.get("trousers"):
            wrong.append(f"{c['name']}: top and trousers must differ")
    if wrong:
        raise StepError("the cast was sent back: " + "; ".join(wrong))
    return a["characters"]


def looks(c):
    return f"Character: a {c['build']} of about {c['age']}, {c['hair']}, {c['face']}; wearing {c['top']}, {c['trousers']}, {c['shoes']}."


EXAMPLE = {}


def check_parts(im, d, drawn=True):
    cv2.imwrite(d + "/parts.png", im)
    _, R = M.measure(d + "/parts.png", d + "/look")
    if not drawn:
        return
    # the model may hand back the person of the example instead of the one that was asked for
    if not EXAMPLE:
        EXAMPLE.update(M.measure(LAYOUT, d + "/example")[1]["colours"])
        shutil.rmtree(d + "/example")
    far = lambda k: np.linalg.norm(M.lab(EXAMPLE[k])[0] - M.lab(R["colours"][k])[0])
    if sum(far(k) < 12 for k in ("hair", "top", "trousers", "foot")) >= 3:
        raise M.SheetError(
            "this is the person of the example picture, not the one described: "
            "change hair, face and clothes to the description"
        )


def check_faces(im, d):
    cv2.imwrite(d + "/faces.png", im)
    R = load(d + "/look/report.json")
    Sh = F.read(d + "/faces.png")
    q = F.place(Sh, R, None)
    p = Sh["p"]

    def far(a, b):
        return float(np.linalg.norm(np.array(a) - M.lab(b)[0]))

    hair = np.median(p.lab[int(0.04 * p.h) : int(0.2 * p.h)][p.m[int(0.04 * p.h) : int(0.2 * p.h)] > 0], 0)
    dh, ds = far(hair, R["colours"]["hair"]), far(q["skin"], R["colours"]["skin"])
    wrong = []
    if dh > 24:
        wrong.append(f"the hair has another colour than on the first sheet (distance {dh:.0f}): not the same person")
    if ds > 20 and far(q["skin"], R["colours"]["top"]) < ds:
        wrong.append("there is a collar under the heads: the neck must end in a straight cut, bare, without clothes")
    elif ds > 20:
        wrong.append(f"the skin has another colour than on the first sheet (distance {ds:.0f}): not the same person")
    own = F.read(d + "/heads.png")
    wrong += F.same_everywhere(Sh, q, (own, F.place(own, R, None)))
    if wrong:
        raise M.SheetError("; ".join(wrong))


def person_sheet(d):
    """the reference for the faces: this person's own head, eight times"""
    cv2.imwrite(d + "/heads.png", F.eight_times(d + "/parts.png", load(d + "/look/report.json")))
    return d + "/heads.png"


# a finished sheet: it shows the arrangement and the style better than words
LAYOUT = os.path.join(HERE, "layout_parts.png")


def with_refs(text, own, layout, who):
    """names every picture that goes along, so that the model does not mix up the person and the example"""
    refs = list(own) + ([layout] if os.path.exists(layout) else [])
    t = "".join(
        f"Picture {i + 1} is the person: keep the same face, hair, skin, clothes, colours. " for i in range(len(own))
    )
    if len(refs) > len(own):
        t += f"Picture {len(refs)} shows ONLY the arrangement of the pieces and the drawing style: copy the arrangement and the line, NOT the person in it, not the hair, not the clothes, not the colours. "
    return text.replace("{refs}", t + "\n" if t else "").replace("{who}", who), refs


def draw(painter, kind, prompt, refs, check, d, log):
    fix = ""
    for i in range(1, TRIES + 1):
        im = painter.paint(kind, prompt + fix, refs)
        try:
            check(im, d)
            log.append(dict(sheet=kind, request=i, ok=True))
            print(f"  {kind}: request {i} accepted", flush=True)
            return
        except M.SheetError as e:
            why = str(e)
        except (ArithmeticError, LookupError, ValueError, cv2.error) as e:  # a drawing nobody thought of
            why = f"the pieces cannot be measured ({type(e).__name__}); draw them exactly as described"
        log.append(dict(sheet=kind, request=i, ok=False, why=why))
        print(f"  {kind}: request {i} refused: {why}", flush=True)
        fix = f"\n\nThe last picture could not be used: {why}. Correct exactly this and keep everything else."
    raise M.SheetError(f"{kind}: {TRIES} requests without a usable picture")


def slug(name):
    plain = name.lower().translate(str.maketrans("ëçéèáàíóöúü", "eceeaaioouu"))
    return re.sub("[^a-z0-9]+", "_", plain).strip("_") or "person"


def finish(d, name, build):
    """two accepted sheets in d -> package, self-check, every approved movement, a sheet of poses and a film"""
    cid = "chr_" + slug(name)
    look, package = d + "/look", d + "/package"
    run([sys.executable, os.path.join(HERE, "finish.py"), look, cid, name, build, os.path.abspath(d + "/faces.png")])
    shutil.rmtree(package, ignore_errors=True)
    run([sys.executable, os.path.join(HERE, "build.py"), look, package])
    r = json.loads(motion("check", package, look + "/body.json"))
    if r["findings"]:
        raise StepError(f"the finished character did not pass its self-check: {str(r['findings'])[:400]}")
    print(f"  the character moves: {r['moves'] - len(r['cannot'])} of {r['moves']} approved movements", flush=True)
    film = json.loads(motion("show", package, look + "/body.json", name, os.path.abspath(d + "/movements")))
    return dict(**r, **film, warnings=load(look + "/report.json")["warnings"])


def character(painter, name, build, who, own, out, only_sheets=False, given=None, keep_body=False):
    d = f"{out}/{slug(name)}"
    body = W.read(d + "/parts.png") if keep_body else None
    if keep_body and body is None:
        raise StepError(f"there is no body to keep in {d}")
    if os.path.exists(d + "/made.json"):  # an earlier one is never thrown away: its pictures were paid for
        os.rename(d, f"{d}_before_{time.strftime('%Y%m%d-%H%M%S')}")
    shutil.rmtree(d, ignore_errors=True)
    os.makedirs(d + "/look")
    log = []
    made = dict(name=name, build=build, model=painter.model if painter else "given", requests=log)
    print(name, flush=True)
    try:
        if given:
            check_parts(given[0], d, drawn=False)
            person_sheet(d)
            check_faces(given[1], d)
        else:
            if body is None:
                draw(painter, "parts", *with_refs(PARTS, own, LAYOUT, who), check_parts, d, log)
            else:
                check_parts(body, d, drawn=False)
                print("  parts: the body that is already there is kept", flush=True)
            traits = FACES.replace("{who}", who + " Of this, only the head is in the picture.\n" if who else "")
            draw(painter, "faces", traits, [person_sheet(d)], check_faces, d, log)
    finally:
        save(made, d + "/made.json")
    if not only_sheets:
        made.update(finish(d, name, build))
        save(made, d + "/made.json")
        for w in made["warnings"]:
            print("  note:", w)
    print(f"  finished: {d}", flush=True)


def ready(paint):
    """says what is here and what is missing; the image service is asked whether it takes the key, not for a picture"""
    ok = True

    def line(good, what, fix=""):
        nonlocal ok
        ok = ok and good
        print(("  ok      " if good else "  MISSING ") + what + ("" if good else f": {fix}"))

    line(sys.version_info >= (3, 10), f"Python {sys.version.split()[0]}", "3.10 or newer is needed")
    line(True, f"opencv {cv2.__version__}, numpy {np.__version__}")
    try:
        motion("check-engine")
        line(True, "motion engine and Character Runtime")
    except (StepError, OSError) as e:
        line(False, "motion engine and Character Runtime", f"run `pnpm install` first ({str(e)[-160:]})")
    ff = shutil.which(os.environ.get("ERKASA_FFMPEG", "ffmpeg"))
    print("  ok      FFmpeg" if ff else "  note    FFmpeg is not here: pictures of the movements, but no film")
    try:
        p = W.WHO[paint](0, None)
        line(True, f"key for {paint} (not shown), model {p.model}")
        good, said = p.look()
        line(good, f"{paint} {said}" if good else paint, said)
    except W.PaintError as e:
        line(False, f"key for {paint}", f"{e}")
    return ok


def main():
    top = argparse.ArgumentParser(
        prog="pnpm character:create", description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    sub = top.add_subparsers(dest="do", required=True)
    p = {n: sub.add_parser(n) for n in ("check", "example", "story", "upload", "sheets")}
    p["story"].add_argument("story")
    p["story"].add_argument("cast")
    p["upload"].add_argument("picture")
    p["sheets"].add_argument("parts")
    p["sheets"].add_argument("faces")
    for n in ("upload", "sheets"):
        p[n].add_argument("name")
        p[n].add_argument("build", choices=("man", "woman"))
    for n, q in p.items():
        if n != "sheets":
            q.add_argument("--paint", default="qwen", help="qwen, cloudflare or files:DIR (default qwen)")
            q.add_argument("--model", help="another model of the same service")
        if n in ("example", "story", "upload"):
            q.add_argument("--budget", type=int, default=4, help="the most pictures it may ask for (default 4)")
            q.add_argument("--keep-body", action="store_true", help="only new faces, for the body of the last run")
            q.add_argument("--sheets", action="store_true", help="stop after the two sheets")
        if n in ("example", "story"):
            q.add_argument("--only", help="one person of the cast")
        if n != "check":
            q.add_argument("--out", default=os.path.join(REPO, "storage", "characters"))
    o = top.parse_args()
    if o.do == "check":
        return 0 if ready(o.paint) else 1
    out = os.path.abspath(o.out)
    if o.do == "sheets":
        jobs = [(o.name, o.build, "", [])]
    elif o.do == "upload":
        im = W.read(o.picture)
        if im is None or min(im.shape[:2]) < 512:
            raise M.SheetError("the uploaded picture cannot be read or is smaller than 512 pixels")
        jobs = [(o.name, o.build, "The character is the person of picture 1, redrawn in the style below.", [im])]
    else:
        ex = os.path.join(HERE, "examples")
        if o.do == "example":
            o.story, o.cast, o.only = os.path.join(ex, "story.txt"), os.path.join(ex, "cast.json"), o.only or "Dritan"
        with open(o.story, encoding="utf-8-sig") as h:
            cast = cast_of(h.read(), o.cast)
        jobs = [
            (c["name"], c["build"], looks(c), []) for c in cast if not o.only or c["name"].lower() == o.only.lower()
        ]
        if not jobs:
            raise StepError(f"nobody called {o.only} in the cast")
    painter = given = None
    if o.do == "sheets":
        given = [W.read(f) for f in (o.parts, o.faces)]
        if any(im is None for im in given):
            raise M.SheetError("one of the two pictures cannot be read")
    elif not o.paint.startswith("files:"):
        if o.paint not in W.WHO:
            raise W.PaintError(f"no image service called {o.paint}; there is {', '.join(W.WHO)}")
        painter = W.WHO[o.paint](o.budget, f"{out}/_pictures", o.model)
    done, failed = [], []
    for name, build, who, own in jobs:
        try:
            hand = painter or (None if given else Files(f"{o.paint[6:]}/{slug(name)}"))
            character(
                hand, name, build, who, own, out, getattr(o, "sheets", False), given, getattr(o, "keep_body", False)
            )
            done.append(name)
        except (M.SheetError, StepError) as e:
            print("  STOPPED:", e)
            failed.append(name)
        except W.PaintError as e:  # the service or the budget: the others would meet the same
            print("  STOPPED:", e)
            failed.append(name)
            break
    print(f"finished: {', '.join(done) or 'nobody'}" + (f" | not finished: {', '.join(failed)}" if failed else ""))
    if painter:
        print(f"{painter.back} pictures came back from {painter.model}, {painter.units} counting the references")
        print(f"every picture that came back is kept in {out}/_pictures")
    return 1 if failed else 0


if __name__ == "__main__":
    for stream in (sys.stdout, sys.stderr):
        stream.reconfigure(errors="replace")
    try:
        sys.exit(main())
    except (M.SheetError, W.PaintError, StepError) as e:
        print("STOPPED:", e)
        sys.exit(1)
