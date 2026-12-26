"""Image models behind one small interface: paint(kind, prompt, refs) -> picture. Keys come from the .env of the repository or
from the environment; they are never printed, never written to a file. Every picture that comes back is kept. A budget stops the program
before it can cost more than allowed."""

import base64
import json
import os
import re
import time
import urllib.error
import urllib.request
import uuid

import cv2
import numpy as np
from common import REPO


class PaintError(Exception):
    pass


def env(name, need=True):
    v = os.environ.get(name, "").strip()
    for f in (os.path.join(os.getcwd(), ".env"), os.path.join(REPO, ".env")):
        if v or not os.path.exists(f):
            continue
        for l in open(f, encoding="utf-8-sig"):
            k, _, x = l.strip().partition("=")
            if k.strip() == name:
                v = x.strip().strip("\"'")
    if not v and need:
        raise PaintError(f"{name} is missing in the .env of the repository")
    return v


def png(im, most=None):
    if most and max(im.shape[:2]) > most:
        k = most / max(im.shape[:2])
        im = cv2.resize(im, None, fx=k, fy=k, interpolation=cv2.INTER_AREA)
    return cv2.imencode(".png", im)[1].tobytes()


def call(url, data, headers, secret, wait=600, tries=4):
    """one request; busy servers are asked again, everything else is said plainly and without the key"""
    for i in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, data=data, headers=headers), timeout=wait) as r:
                return r.read()
        except urllib.error.HTTPError as e:
            t = e.read()[:600].decode("utf-8", "replace").replace(secret or "\0", "***")
            if e.code in (429, 500, 502, 503, 504) and i < tries - 1:
                time.sleep(float(os.environ.get("PAINT_WAIT", 8)) * (i + 1))
                continue
            raise PaintError(f"the image service answered {e.code}: {t}")
        except (urllib.error.URLError, TimeoutError, OSError) as e:
            late = isinstance(e, TimeoutError) or isinstance(getattr(e, "reason", None), TimeoutError)
            if late and data is not None:  # it may have been drawn, and counted: never ask twice by itself
                raise PaintError(
                    f"no answer from the image service in {wait} seconds; look at the usage there before trying again"
                )
            if i < tries - 1:
                time.sleep(float(os.environ.get("PAINT_WAIT", 8)) * (i + 1))
                continue
            raise PaintError(f"the image service cannot be reached: {str(e)[:200]}")


def jpg(im, side):
    """a reference picture: a fifth of the size of a PNG, no difference that a person sees"""
    k = min(1, side / max(im.shape[:2]))
    if k < 1:
        im = cv2.resize(im, None, fx=k, fy=k, interpolation=cv2.INTER_AREA)
    return cv2.imencode(".jpg", im, [cv2.IMWRITE_JPEG_QUALITY, 95])[1].tobytes()


def read(f):
    """a picture from a file; the name may hold any letters (cv2.imread cannot open those on Windows)"""
    try:
        return cv2.imdecode(np.fromfile(f, np.uint8), cv2.IMREAD_COLOR)
    except (OSError, cv2.error):
        return None


def picture(b):
    im = cv2.imdecode(np.frombuffer(b, np.uint8), cv2.IMREAD_COLOR)
    if im is None:
        raise PaintError("the image service sent something that is not a picture")
    return im


class Painter:
    size = (2048, 1152)
    looked = False

    def look(s):  # (works, what to say); a painter that cannot tell beforehand says so
        return True, "is not asked beforehand"

    def __init__(s, budget, keep):
        s.left = budget
        s.used = 0
        s.back = s.units = 0
        s.keep = keep
        s.when = time.strftime("%Y%m%d-%H%M%S")  # pictures of earlier runs stay
        if keep:
            os.makedirs(keep, exist_ok=True)

    def paint(s, kind, prompt, refs):
        if s.left <= 0:
            raise PaintError(f"the budget of {s.used} pictures is used up")
        s.left -= 1
        s.used += 1
        t = time.time()
        im = s.ask(prompt, [r if isinstance(r, np.ndarray) else cv2.imread(r, cv2.IMREAD_COLOR) for r in refs])
        s.seconds = time.time() - t
        s.back += 1
        s.units += 1 + len(refs)
        cv2.imwrite(f"{s.keep}/{s.when}_{s.used:02d}_{kind}.png", im)
        return im


class Qwen(Painter):
    """Alibaba Cloud Model Studio, Singapore. DASHSCOPE_API_KEY (and QWEN_WORKSPACE_ID) in .env"""

    SHARED = "https://dashscope-intl.aliyuncs.com"  # the older address, for the keys of every workspace in Singapore
    PATH = "/api/v1/services/aigc/multimodal-generation/generation"

    def __init__(s, budget, keep, model=None):
        super().__init__(budget, keep)
        s.key = env("DASHSCOPE_API_KEY")
        s.model = model or env("QWEN_IMAGE_MODEL", False) or "qwen-image-3.0"
        # the id alone, or the whole "API Host" as the console shows it; without one the shared address is used
        s.workspace = (env("QWEN_WORKSPACE_ID", False) or "").split("//")[-1].split("/")[0].split(".")[0].strip()
        own = f"https://{s.workspace}.ap-southeast-1.maas.aliyuncs.com" if s.workspace else s.SHARED
        s.host = (env("QWEN_BASE_URL", False) or own).rstrip("/")

    def post(s, host, body, wait=600, tries=4):
        head = {"Content-Type": "application/json", "Authorization": "Bearer " + s.key}
        return call(host + s.PATH, json.dumps(body).encode(), head, s.key, wait, tries)

    def probe(s, host):
        """(takes the key, what it says): a small request without a prompt. It cannot make a picture, but the key, the IP address
        and the workspace are looked at first. Only a complaint about the missing prompt means that all of these are right"""
        try:
            s.post(host, {"model": s.model, "input": {}, "parameters": {}}, 30, 2)
        except PaintError as e:
            t = str(e)
            wrong = re.search("endpoint|workspace|arrearage|access|denied|api-?key|quota", t, re.I)
            asks = re.search("invalid_?parameter|empty(input|parameters)|required|messages", t, re.I)
            return bool("answered 400" in t and asks and not wrong), t
        return True, "answered"

    def look(s):
        """tries the address in use, then the shared one; keeps the one that works. Returns (works, what to say)"""
        name = lambda h: h.split("//")[-1]
        good, said = s.probe(s.host)
        if good:
            return True, f"takes the key at {name(s.host)}"
        if s.host == s.SHARED or not re.search("cannot be reached|endpoint|workspace", said, re.I):
            return False, said
        good, other = s.probe(s.SHARED)
        if good:
            s.host = s.SHARED
            return True, (
                f"takes the key at {name(s.SHARED)}. QWEN_WORKSPACE_ID={s.workspace} is not used: {said}. "
                "Put the id that starts with llm- there, or leave it empty"
            )
        return False, f"{name(s.host)}: {said} | {name(s.SHARED)}: {other}"

    def ask(s, prompt, refs):
        c = [{"image": "data:image/jpeg;base64," + base64.b64encode(jpg(r, 2048)).decode()} for r in refs[:3]]
        body = {
            "model": s.model,
            "input": {"messages": [{"role": "user", "content": c + [{"text": prompt}]}]},
            "parameters": {"n": 1, "size": "%d*%d" % s.size, "prompt_extend": False, "watermark": False},
        }
        if not s.looked:  # nothing large is sent before the service has said that it takes the key
            good, said = s.look()
            if not good:
                raise PaintError(said)
            s.looked = True
        r = json.loads(s.post(s.host, body))
        try:
            u = next(x["image"] for x in r["output"]["choices"][0]["message"]["content"] if "image" in x)
        except (KeyError, IndexError, StopIteration, TypeError):
            raise PaintError("no picture in the answer: " + str(r.get("message", r))[:300])
        return picture(call(u, None, {}, None))


class Cloudflare(Painter):
    """Cloudflare Workers AI. CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN in .env. References must be smaller than 512 x 512."""

    size = (1920, 1088)

    def __init__(s, budget, keep, model=None):
        super().__init__(budget, keep)
        s.key = env("CLOUDFLARE_API_TOKEN")
        s.model = model or env("CLOUDFLARE_IMAGE_MODEL", False) or "@cf/black-forest-labs/flux-2-klein-4b"
        s.host = env("CLOUDFLARE_BASE_URL", False) or "https://api.cloudflare.com"
        s.acc = env("CLOUDFLARE_ACCOUNT_ID")

    def ask(s, prompt, refs):
        d = uuid.uuid4().hex
        b = b""
        for k, v in (("prompt", prompt), ("width", str(s.size[0])), ("height", str(s.size[1]))):
            b += f'--{d}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode()
        for i, r in enumerate(refs[:4]):
            b += (
                f'--{d}\r\nContent-Disposition: form-data; name="input_image_{i}"; filename="{i}.png"\r\nContent-Type: image/png\r\n\r\n'.encode()
                + png(r, 504)
                + b"\r\n"
            )
        r = json.loads(
            call(
                f"{s.host}/client/v4/accounts/{s.acc}/ai/run/{s.model}",
                b + f"--{d}--\r\n".encode(),
                {"Content-Type": "multipart/form-data; boundary=" + d, "Authorization": "Bearer " + s.key},
                s.key,
            )
        )
        q = r.get("result", r)
        q = q.get("image") if isinstance(q, dict) else None
        if not q:
            raise PaintError("no picture in the answer: " + str(r.get("errors", r))[:300])
        return picture(base64.b64decode(q))


WHO = dict(qwen=Qwen, cloudflare=Cloudflare)
