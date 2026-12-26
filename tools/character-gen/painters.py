"""Image models behind one small interface: paint(kind, prompt, refs) -> picture. Keys come from the .env of the repository or
from the environment; they are never printed, never written to a file. Every picture that comes back is kept. A budget stops the program
before it can cost more than allowed."""

import base64
import json
import os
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


def call(url, data, headers, secret, wait=300):
    """one request; busy servers are asked again, everything else is said plainly and without the key"""
    for i in range(4):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, data=data, headers=headers), timeout=wait) as r:
                return r.read()
        except urllib.error.HTTPError as e:
            t = e.read()[:600].decode("utf-8", "replace").replace(secret or "\0", "***")
            if e.code in (429, 500, 502, 503, 504) and i < 3:
                time.sleep(float(os.environ.get("PAINT_WAIT", 8)) * (i + 1))
                continue
            raise PaintError(f"the image service answered {e.code}: {t}")
        except (urllib.error.URLError, TimeoutError, OSError) as e:
            late = isinstance(e, TimeoutError) or isinstance(getattr(e, "reason", None), TimeoutError)
            if late and data is not None:  # it may have been drawn, and counted: never ask twice by itself
                raise PaintError(
                    f"no answer from the image service in {wait} seconds; look at the usage there before trying again"
                )
            if i < 3:
                time.sleep(float(os.environ.get("PAINT_WAIT", 8)) * (i + 1))
                continue
            raise PaintError(f"the image service cannot be reached: {str(e)[:200]}")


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

    def __init__(s, budget, keep):
        s.left = budget
        s.used = 0
        s.units = 0
        s.keep = keep
        s.when = time.strftime("%Y%m%d-%H%M%S")  # pictures of earlier runs stay
        if keep:
            os.makedirs(keep, exist_ok=True)

    def paint(s, kind, prompt, refs):
        if s.left <= 0:
            raise PaintError(f"the budget of {s.used} pictures is used up")
        s.left -= 1
        s.used += 1
        s.units += 1 + len(refs)
        t = time.time()
        im = s.ask(prompt, [r if isinstance(r, np.ndarray) else cv2.imread(r, cv2.IMREAD_COLOR) for r in refs])
        s.seconds = time.time() - t
        cv2.imwrite(f"{s.keep}/{s.when}_{s.used:02d}_{kind}.png", im)
        return im


class Qwen(Painter):
    """Alibaba Cloud Model Studio, Singapore. DASHSCOPE_API_KEY and QWEN_WORKSPACE_ID in .env"""

    def __init__(s, budget, keep, model=None):
        super().__init__(budget, keep)
        s.key = env("DASHSCOPE_API_KEY")
        s.model = model or env("QWEN_IMAGE_MODEL", False) or "qwen-image-3.0"
        s.host = env("QWEN_BASE_URL", False) or f"https://{env('QWEN_WORKSPACE_ID')}.ap-southeast-1.maas.aliyuncs.com"

    def ask(s, prompt, refs):
        c = [{"image": "data:image/png;base64," + base64.b64encode(png(r, 2048)).decode()} for r in refs[:3]] + [
            {"text": prompt}
        ]
        b = json.dumps(
            {
                "model": s.model,
                "input": {"messages": [{"role": "user", "content": c}]},
                "parameters": {"n": 1, "size": "%d*%d" % s.size, "prompt_extend": False, "watermark": False},
            }
        ).encode()
        r = json.loads(
            call(
                s.host + "/api/v1/services/aigc/multimodal-generation/generation",
                b,
                {"Content-Type": "application/json", "Authorization": "Bearer " + s.key},
                s.key,
            )
        )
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
