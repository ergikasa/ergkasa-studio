"""What the steps share: files, and the TypeScript side of the studio (motion engine, Character Runtime)."""

import json
import os
import subprocess

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))


class StepError(Exception):
    pass


def load(f):
    with open(f, encoding="utf-8") as h:
        return json.load(h)


def save(v, f):
    with open(f, "w", encoding="utf-8", newline="\n") as h:
        json.dump(v, h, indent=1, ensure_ascii=False)


def run(cmd, **k):
    """runs one step; what it says when it fails is passed on"""
    env = dict(os.environ, PYTHONIOENCODING="utf-8")
    r = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace", env=env, **k)
    if r.returncode:
        raise StepError((r.stderr or r.stdout).strip()[-1500:])
    return r.stdout.strip()


def motion(*args):
    """motion.ts, with the tsx of the character package"""
    args = [os.path.abspath(a) if os.path.exists(a) else a for a in args]
    return run(["node", "--import", "tsx", os.path.join(HERE, "motion.ts"), *args], cwd=os.path.join(REPO, "character"))
