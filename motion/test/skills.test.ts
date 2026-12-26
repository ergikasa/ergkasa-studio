import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { isHumanoidChannel } from "../../contracts/src/character.ts";
import { DANCES, GESTURES, isPlain, MotionEngine, SKILLS, dance, skill, skillsOf, strokes, type Accompany, type Body, type Goal, type MotionFrame, type Move, type Outcome, type Script, type SkillName } from "../src/index.ts";

const lib = JSON.parse(readFileSync(new URL("../library/gaits.json", import.meta.url), "utf8")); const D = Math.PI / 180;
const ARTA: Body = { thigh: 0.4628, shin: 0.5372, arm: { shoulder: [-0.0404, 0.5771], upper: 0.2986, fore: 0.2719, grip: [0.0319, -0.1256] }, mouth: [0.154, 0.834], head_views: [0, 45, 90, 135], body_views: [0, 45], sole: [[-0.0743, -0.1272], [0.1554, -0.1272], [0.2522, -0.1216]] };
const MAN: Body = { thigh: 0.4948, shin: 0.5052, arm: { shoulder: [-0.0367, 0.5664], upper: 0.2961, fore: 0.3351, grip: [0.0347, -0.1369] }, mouth: [0.189, 0.79], head_views: [0, 45, 90, 135], body_views: [0, 45], sole: [[-0.0812, -0.0989], [0.1698, -0.1042], [0.2458, -0.075]] };
const WIPE = JSON.parse(readFileSync(new URL("../library/moves/wipe_forehead.json", import.meta.url), "utf8")) as Move;
const BODIES = { arta: ARTA, man: MAN }; const glass = { x: 1.6, y: 0, grip: 0.058 }; const props = { glass };
const act = (s: Script, b: Body = ARTA, seed = 7, mode: "stop" | "skip" = "stop", x = 0, f: "left" | "right" = "right") => { const e = new MotionEngine(b, lib, seed); if (b.arm && b.mouth) e.learn(WIPE); return e.perform(s, x, f, props, mode); };
const SKIP = new Set(["body_yaw", "breath", "lid_l", "lid_r"]);
/** The largest jump of any joint between two frames, the largest change of its speed, and what the feet do. */
const smoothness = (f: MotionFrame[]) => {
  let limb = 0, which = "", jerk = 0, jerky = "", unit = 0, slip = 0, sink = 0, root = 0;
  for (let i = 1; i < f.length; i++) {
    const a = f[i - 1]!, b = f[i]!, z = f[i - 2]; const flip = Math.sign(a.channels.body_yaw!) !== Math.sign(b.channels.body_yaw!) || (z && Math.sign(z.channels.body_yaw!) !== Math.sign(a.channels.body_yaw!));
    for (const s of ["l", "r"] as const) { sink = Math.min(sink, b.sole[s][1]); if (!flip && a.contact[s] && b.contact[s] && a.sole[s][2] === b.sole[s][2]) slip = Math.max(slip, Math.abs(a.sole[s][0] - b.sole[s][0])); }
    if (flip) continue; if (z) root = Math.max(root, Math.abs(b.root.x - 2 * a.root.x + z.root.x), Math.abs(b.root.y - 2 * a.root.y + z.root.y));
    for (const c of Object.keys(b.channels)) {
      if (SKIP.has(c)) continue; const d = Math.abs(b.channels[c]! - (a.channels[c] ?? 0)); const deg = /upper|lower|bend|pitch|ankle|twist|yaw|roll|_out/.test(c); if (!deg) { unit = Math.max(unit, d); continue; }
      const leg = /leg|ankle/.test(c); if (d > limb && !leg) { limb = d; which = `${c}@${b.t.toFixed(2)} ${b.skill}`; } if (z && !leg) { const j = Math.abs(b.channels[c]! - 2 * a.channels[c]! + z.channels[c]!); if (j > jerk) { jerk = j; jerky = `${c}@${b.t.toFixed(2)} ${b.skill}`; } }
    }
  }
  return { limb, which, jerk, jerky, unit, slip, sink, root };
};
const smoothly = (f: MotionFrame[], what = ""): void => { const c = smoothness(f); expect(c.limb, `${what} arm or back snaps: ${c.which}`).toBeLessThan(22); expect(c.jerk, `${what} speed snaps: ${c.jerky}`).toBeLessThan(9); expect(c.unit, `${what} hand shape or shoulder snaps`).toBeLessThan(0.34); expect(c.slip, `${what} foot slides`).toBeLessThan(0.03); expect(c.sink, `${what} through the floor`).toBeGreaterThan(-0.004); expect(c.root, `${what} pelvis snaps`).toBeLessThan(0.09); };
/** Where the hands are, seen from the side: the forearm turned inwards is shorter. Relative to the hip, in legs. */
const hand = (f: MotionFrame, s: "l" | "r", b: Body): [number, number] => {
  const c = f.channels, a = b.arm!, q = c.spine_bend! * D, up = c[`arm_${s}_upper`]! * D - q, e = c[`arm_${s}_lower`]! * D, tw = c[`arm_${s}_twist`]! * D; const k = Math.hypot(Math.cos(e), Math.sin(e) * Math.cos(tw)), el = Math.atan2(Math.sin(e) * Math.cos(tw), Math.cos(e)), w = up + el + c[`wrist_${s}_bend`]! * D;
  return [a.shoulder[0] * Math.cos(q) + a.shoulder[1] * Math.sin(q) + a.upper * Math.sin(up) + a.fore * k * Math.sin(up + el) + a.grip[0] * Math.cos(w) - a.grip[1] * Math.sin(w), a.shoulder[1] * Math.cos(q) - a.shoulder[0] * Math.sin(q) - a.upper * Math.cos(up) - a.fore * k * Math.cos(up + el) + a.grip[0] * Math.sin(w) + a.grip[1] * Math.cos(w)];
};
const dist = (p: [number, number], q: [number, number]): number => Math.hypot(p[0] - q[0], p[1] - q[1]);
const between = (f: MotionFrame[], a: number, b: number): MotionFrame[] => f.filter((q) => q.t >= a && q.t <= b);
const ch = (f: MotionFrame[], c: string): number[] => f.map((q) => q.channels[c] ?? 0);
/** Times a curve swings back and forth by more than `by`. */
const swings = (v: number[], by: number): number => { let n = 0, dir = 0, ext = v[0]!; for (const x of v) { if (dir >= 0 && x < ext - by) { dir = -1; n++; ext = x; } else if (dir <= 0 && x > ext + by) { dir = 1; n++; ext = x; } else if (dir >= 0 ? x > ext : x < ext) ext = x; } return n; };

type Sample = { script: Script; at?: Record<string, never>; check: (f: MotionFrame[], b: Body, report: Outcome[]) => void };
/** One sample and one check of its own for every skill that the register calls tested or partial. */
const SAMPLES: Partial<Record<SkillName, Sample>> = {
  idle: { script: [{ do: "idle", sec: 3 }], check: (f) => { expect(Math.abs(f.length - 180)).toBeLessThanOrEqual(1); expect(new Set(ch(f, "arm_r_upper")).size).toBeGreaterThan(50); } },
  look: { script: [{ do: "look", pitch: -20, sec: 1.5 }], check: (f) => expect(Math.min(...ch(f, "head_pitch"))).toBeLessThan(-16) },
  move: { script: [{ do: "move", gait: "walk", sec: 3 }], check: (f) => expect(f.at(-1)!.root.x).toBeGreaterThan(2) },
  go: { script: [{ do: "go", x: 4 }], check: (f) => expect(Math.abs(f.at(-1)!.root.x - 4)).toBeLessThan(0.35) },
  stop: { script: [{ do: "move", gait: "run", sec: 2 }, { do: "stop" }, { do: "idle", sec: 0.5 }], check: (f) => expect(Math.abs(f.at(-1)!.root.x - f.at(-20)!.root.x)).toBeLessThan(0.03) },
  turn: { script: [{ do: "turn", to: "left" }], check: (f) => expect(f.at(-1)!.channels.body_yaw).toBeCloseTo(-90) },
  bend: { script: [{ do: "bend", hold: 0.3 }], check: (f) => expect(Math.max(...ch(f, "spine_bend"))).toBeGreaterThan(60) },
  jump: { script: [{ do: "jump", height: 0.28, travel: 0.6 }], check: (f) => { expect(Math.max(...f.map((q) => Math.min(q.sole.l[1], q.sole.r[1])))).toBeGreaterThan(0.25); expect(f.at(-1)!.root.x).toBeGreaterThan(0.5); } },
  sit: { script: [{ do: "sit", x: 1.5, height: 0.68, facing: "right", sec: 1 }], check: (f) => expect(f.at(-1)!.root.y).toBeCloseTo(0.68, 1) },
  stand_up: { script: [{ do: "sit", x: 1.5, height: 0.68, facing: "right", sec: 0.4 }, { do: "stand_up" }], check: (f) => expect(f.at(-1)!.root.y).toBeGreaterThan(1.05) },
  pick_up: { script: [{ do: "pick_up", id: "glass" }], check: (f) => expect(f.at(-1)!.props.glass!.held).toBe(true) },
  put_down: { script: [{ do: "pick_up", id: "glass" }, { do: "put_down", x: 4, y: 1 }], check: (f) => { const g = f.at(-1)!.props.glass!; expect(g.held).toBe(false); expect(g.x).toBeCloseTo(4); expect(g.y).toBeCloseTo(1); } },
  give: { script: [{ do: "pick_up", id: "glass" }, { do: "give", x: 3, y: 1.2, at: 8 }], check: (f) => { const i = f.findLastIndex((q) => q.props.glass!.held); expect(f[i]!.t).toBeGreaterThan(7.8); expect(f[i]!.t).toBeLessThan(8.2); expect(Math.abs(f[i]!.props.glass!.x - 3)).toBeLessThan(0.01); } },
  receive: { script: [{ do: "idle", sec: 0.3 }], check: (_, b) => { const e = new MotionEngine(b, lib, 7); const r = e.perform([{ do: "receive", id: "glass", x: e.stoop(1.2, 0.058, 42).ahead, y: 1.2, at: 1.5 }], 0, "right", props); expect(r.ok).toBe(true); expect(r.frames.at(-1)!.props.glass!.held).toBe(true); } },
  point: { script: [{ do: "point", x: 2, y: 1, sec: 2 }], check: (f) => expect(Math.max(...ch(f, "finger_r_middle_curl"))).toBeGreaterThan(0.95) },
  wave: { script: [{ do: "wave" }], check: (f, b) => { const m = between(f, 0.5, 1.7); for (const q of m) expect(hand(q, "r", b)[1], "hand above the shoulder").toBeGreaterThan(b.arm!.shoulder[1]); expect(swings(ch(m, "arm_r_lower"), 15), "goes to and fro").toBeGreaterThanOrEqual(3); expect(Math.max(...ch(f, "hand_r_spread"))).toBeGreaterThan(0.95); expect(Math.max(...ch(f, "arm_l_upper"))).toBeLessThan(20); } },
  clap: { script: [{ do: "clap", sec: 2.6 }], check: (f, b) => { const d = between(f, 0.5, 2.1).map((q) => dist(hand(q, "l", b), hand(q, "r", b))); expect(Math.min(...d), "hands meet").toBeLessThan(0.035); expect(Math.max(...d), "hands part").toBeGreaterThan(0.18); expect(swings(d, 0.1), "more than one clap").toBeGreaterThanOrEqual(6); } },
  cross_arms: { script: [{ do: "cross_arms" }], check: (f, b) => { const q = f[90]!; for (const s of ["l", "r"] as const) { const h = hand(q, s, b); expect(h[0], "the hand stays at the chest").toBeLessThan(0.27); expect(h[1]).toBeGreaterThan(0.2); expect(q.channels[`arm_${s}_twist`]!).toBeGreaterThan(50); } } },
  shrug: { script: [{ do: "shrug" }], check: (f) => { expect(Math.max(...ch(f, "shoulder_r_raise"))).toBeGreaterThan(0.95); expect(Math.abs(f.at(-1)!.channels.shoulder_r_raise!)).toBeLessThan(0.02); } },
  nod: { script: [{ do: "nod" }], check: (f) => expect(swings(ch(f, "head_pitch"), 6)).toBeGreaterThanOrEqual(3) },
  talk: { script: [{ do: "talk", sec: 8 }], check: (f) => { expect(swings(ch(f, "arm_r_lower"), 6)).toBeGreaterThanOrEqual(5); const s = strokes(60, 3).map((q) => q.is); for (let i = 2; i < s.length; i++) expect([s[i - 1], s[i - 2]]).not.toContain(s[i]); expect(new Set(s).size).toBeGreaterThanOrEqual(5); } },
  react: { script: [{ do: "react", feeling: "happy" }], check: (_, b) => {
    const mid = (feeling: "happy" | "sad" | "surprised" | "angry" | "afraid"): MotionFrame => act([{ do: "react", feeling, sec: 3 }], b).frames[85]!; const h = mid("happy"), s = mid("sad"), u = mid("surprised"), a = mid("angry"), r = mid("afraid");
    expect(hand(h, "r", b)[1], "joy: hands up").toBeGreaterThan(0.95); expect(s.channels.head_pitch, "sadness: head down").toBeGreaterThan(14); expect(s.channels.spine_bend).toBeGreaterThan(8); expect(u.channels.spine_bend, "surprise: leans back").toBeLessThan(-5); expect(a.channels.hand_r_curl, "anger: fists").toBeGreaterThan(0.9); expect(a.channels.spine_bend).toBeGreaterThan(4); expect(r.root.y, "fear: makes itself small").toBeLessThan(s.root.y - 0.03); expect(r.channels.shoulder_r_raise).toBeGreaterThan(0.8);
  } },
  dance: { script: [{ do: "dance", sec: 12, bpm: 120 }], check: (f) => { const y = f.slice(60, 660).map((q) => q.root.y); const n = swings(y, 0.02) / 2; expect(n, "one dip a beat").toBeGreaterThan(15); expect(n).toBeLessThan(24); const m = Array.from({ length: 12 }, (_, i) => dance(i * 4 + 2, 9).move); for (let i = 1; i < m.length; i++) expect(m[i]).not.toBe(m[i - 1]); expect(Math.max(...f.map((q) => Math.max(q.sole.l[1], q.sole.r[1])))).toBeLessThan(0.2); } },
  // ---- level 1
  show: { script: [{ do: "show", sec: 3 }], check: (f, b) => { const h = f.slice(40, 140).map((q) => hand(q, "r", b)); for (const p of h) expect(p[1]).toBeGreaterThan(b.arm!.shoulder[1] - 0.05); expect(Math.max(...h.map((p) => p[1])) - Math.min(...h.map((p) => p[1]))).toBeLessThan(0.12); } },
  raise_hand: { script: [{ do: "raise_hand" }], check: (f, b) => expect(hand(f[70]!, "r", b)[1]).toBeGreaterThan(b.arm!.shoulder[1] + 0.35) },
  lower_hand: { script: [{ do: "raise_hand", keep: true }, { do: "go", x: 2 }, { do: "lower_hand" }, { do: "idle", sec: 0.4 }], check: (f, b) => { const w = f.filter((q) => q.skill.startsWith("walk")); expect(w.length).toBeGreaterThan(30); for (const q of w) expect(hand(q, "r", b)[1], "stays up while walking").toBeGreaterThan(b.arm!.shoulder[1] + 0.2); expect(hand(f.at(-1)!, "r", b)[1]).toBeLessThan(0.2); } },
  open_arms: { script: [{ do: "open_arms" }], check: (f, b) => { for (const s of ["l", "r"] as const) expect(hand(f[70]!, s, b)[0]).toBeGreaterThan(0.4); } },
  hands_on_hips: { script: [{ do: "hands_on_hips" }], check: (f, b) => { const q = f[80]!; for (const s of ["l", "r"] as const) expect(dist(hand(q, s, b), [0, 0.13]), "hand at the hip").toBeLessThan(0.06); expect(q.channels.arm_r_upper, "elbow back").toBeLessThan(-20); } },
  shake_fist: { script: [{ do: "shake_fist" }], check: (f) => { expect(Math.max(...ch(f, "hand_r_curl"))).toBeGreaterThan(0.95); expect(swings(ch(f, "arm_r_lower"), 12)).toBeGreaterThanOrEqual(5); } },
  snap_fingers: { script: [{ do: "snap_fingers" }], check: (f) => expect(swings(ch(f, "wrist_r_bend"), 15)).toBeGreaterThanOrEqual(3) },
  beckon: { script: [{ do: "beckon" }], check: (f) => expect(swings(ch(f, "arm_r_lower"), 25)).toBeGreaterThanOrEqual(4) },
  reach_forward: { script: [{ do: "reach_forward" }], check: (f, b) => expect(hand(f[65]!, "r", b)[0]).toBeGreaterThan(0.58) },
  reach_back: { script: [{ do: "reach_back" }], check: (f, b) => expect(hand(f[65]!, "r", b)[0]).toBeLessThan(-0.45) },
  push: { script: [{ do: "push" }], check: (f, b) => { expect(hand(f[80]!, "r", b)[0] - hand(f[30]!, "r", b)[0]).toBeGreaterThan(0.2); expect(f[80]!.channels.spine_bend).toBeGreaterThan(13); } },
  pull: { script: [{ do: "pull" }], check: (f, b) => { expect(hand(f[35]!, "r", b)[0] - hand(f[90]!, "r", b)[0]).toBeGreaterThan(0.2); expect(f[90]!.channels.spine_bend).toBeLessThan(-5); } },
  head_drop: { script: [{ do: "head_drop" }], check: (f) => { expect(Math.max(...ch(f, "head_pitch"))).toBeGreaterThan(20); expect(Math.abs(f.at(-1)!.channels.head_pitch!)).toBeLessThan(6); } },
  head_raise: { script: [{ do: "head_raise" }], check: (f) => expect(Math.min(...ch(f, "head_pitch"))).toBeLessThan(-17) },
  head_recoil: { script: [{ do: "idle", sec: 0.5 }, { do: "head_recoil" }], check: (f) => { const h = ch(f, "head_pitch"); expect(h.indexOf(Math.min(...h)) / 60, "quick").toBeLessThan(0.5 + 0.3); expect(Math.min(...h)).toBeLessThan(-12); } },
  look_side: { script: [{ do: "look_side" }], check: (f) => { expect(f[60]!.channels.head_yaw).toBeLessThan(-40); expect(Math.abs(f.at(-1)!.channels.head_yaw!)).toBeLessThan(2); } },
  look_at_camera: { script: [{ do: "look_at_camera" }], check: (f) => expect(f[70]!.channels.body_yaw! + f[70]!.channels.head_yaw!, "0 = to the front").toBeCloseTo(0, -1) },
  look_ahead: { script: [{ do: "look_at_camera", keep: true }, { do: "talk", sec: 3 }, { do: "wave" }, { do: "look_ahead" }, { do: "idle", sec: 0.4 }], check: (f) => { for (const q of f.filter((k) => k.skill.startsWith("talk") || k.skill.startsWith("wave"))) expect(q.channels.head_yaw, "stays with the camera while talking").toBeLessThan(-75); expect(Math.abs(f.at(-1)!.channels.head_yaw!)).toBeLessThan(3); } },
  face_viewer: { script: [{ do: "face_viewer" }, { do: "talk", sec: 4 }], check: (f) => { const q = f.slice(30); for (const k of q) expect(k.channels.body_yaw).toBe(45); expect(Math.max(...ch(q, "x_arm_r_out")), "the hands open beside the body").toBeGreaterThan(14); expect(Math.abs(q[10]!.channels.body_yaw! + q[10]!.channels.head_yaw!), "the face looks at the viewer").toBeLessThan(1); } },
  face_side: { script: [{ do: "face_viewer" }, { do: "wave" }, { do: "face_side" }, { do: "idle", sec: 0.3 }], check: (f) => { expect(f.at(-1)!.channels.body_yaw).toBe(90); expect(f.at(-1)!.channels.x_arm_r_out).toBeUndefined(); } },
  shake_head: { script: [{ do: "shake_head" }], check: (f) => { expect(swings(ch(f, "head_yaw"), 40)).toBeGreaterThanOrEqual(5); expect(Math.abs(f[60]!.root.x - f[0]!.root.x)).toBeLessThan(0.05); } },
  tilt_head: { script: [{ do: "tilt_head" }], check: (f) => expect(f[70]!.channels.head_roll).toBeGreaterThan(9) },
  look_over_shoulder: { script: [{ do: "look_over_shoulder" }], check: (f) => expect(f[80]!.channels.head_yaw).toBeLessThan(-120) },
  dodge: { script: [{ do: "dodge" }], check: (f) => { const y = f.map((q) => q.root.y); expect(y[0]! - Math.min(...y)).toBeGreaterThan(0.2); expect(y.indexOf(Math.min(...y)) / 60).toBeLessThan(0.6); expect(y.at(-1)).toBeGreaterThan(1.08); } },
  flail: { script: [{ do: "flail" }], check: (f) => expect(swings(ch(f, "arm_l_upper"), 20)).toBeGreaterThanOrEqual(3) },
  excited: { script: [{ do: "excited" }], check: (f) => expect(swings(f.map((q) => q.root.y), 0.02)).toBeGreaterThanOrEqual(8) },
  frustrated: { script: [{ do: "frustrated" }], check: (f, b) => { expect(hand(f[45]!, "r", b)[1], "hands up first").toBeGreaterThan(0.8); expect(hand(f[105]!, "r", b)[1], "then thrown down").toBeLessThan(0.25); expect(f[105]!.channels.head_pitch).toBeGreaterThan(8); } },
  nervous: { script: [{ do: "nervous" }], check: (f) => { expect(swings(ch(f, "head_pitch"), 6)).toBeGreaterThanOrEqual(3); expect(f[90]!.channels.shoulder_r_raise).toBeGreaterThan(0.4); } },
  confused: { script: [{ do: "confused" }], check: (f, b) => { const h = f.slice(50, 100).map((q) => hand(q, "r", b)); for (const p of h) expect(p[1], "hand at the neck").toBeGreaterThan(b.arm!.shoulder[1] + 0.1); expect(swings(h.map((p) => p[1]), 0.008), "scratches").toBeGreaterThanOrEqual(3); } },
  confident: { script: [{ do: "confident" }], check: (f) => { expect(Math.min(...ch(f, "spine_bend"))).toBeLessThan(-6); expect(Math.min(...ch(f, "shoulder_r_raise"))).toBeLessThan(-0.4); } },
  disappointed: { script: [{ do: "disappointed" }], check: (f) => { expect(f[85]!.channels.spine_bend! - f[30]!.channels.spine_bend!).toBeGreaterThan(9); expect(Math.max(...ch(f, "head_pitch"))).toBeGreaterThan(14); } },
  exhausted: { script: [{ do: "exhausted" }], check: (f) => { const m = f.slice(60, 170); expect(Math.min(...ch(m, "spine_bend"))).toBeGreaterThan(20); expect(swings(ch(m, "spine_bend"), 3), "breathes heavily").toBeGreaterThanOrEqual(2); } },
  curious: { script: [{ do: "curious" }], check: (f, b) => { expect(f[90]!.channels.spine_bend).toBeGreaterThan(12); expect(hand(f[90]!, "r", b)[1]).toBeGreaterThan(0.55); } },
  relieved: { script: [{ do: "relieved" }], check: (f) => { expect(f[42]!.channels.shoulder_r_raise, "breathes in").toBeGreaterThan(0.5); expect(f[92]!.channels.shoulder_r_raise, "and out").toBeLessThan(-0.4); } },
  play: { script: [{ do: "play", move: "wipe_forehead" }], check: (f, b) => { const h = hand(f[60]!, "r", b); expect(h[1], "hand at the forehead").toBeGreaterThan(b.mouth![1] + 0.1); expect(h[0]).toBeGreaterThan(0); } },
  think: { script: [{ do: "think" }], check: (f, b) => { const q = f[70]!; const h = hand(q, "r", b); expect(dist(h, [b.mouth![0], b.mouth![1] - 0.12]), "hand at the chin").toBeLessThan(0.09); } },
  listen: { script: [{ do: "listen" }], check: (f) => expect(swings(ch(f, "head_pitch"), 5)).toBeGreaterThanOrEqual(4) },
  apologize: { script: [{ do: "apologize" }], check: (f, b) => { expect(f[60]!.channels.spine_bend).toBeGreaterThan(14); const p = hand({ ...f[60]!, channels: { ...f[60]!.channels, spine_bend: 0, arm_r_upper: f[60]!.channels.arm_r_upper! } }, "r", b); expect(dist(p, [0.085, b.arm!.shoulder[1] * 0.74]), "hand on the heart").toBeLessThan(0.06); } },
  call_out: { script: [{ do: "call_out" }], check: (f, b) => expect(dist(hand(f[70]!, "r", b), [b.mouth![0] + 0.1, b.mouth![1] - 0.06])).toBeLessThan(0.14) },
  wait: { script: [{ do: "wait" }], check: (f) => { const h = ch(f, "head_pitch"); expect(Math.min(...h)).toBeLessThan(-9); expect(Math.max(...h)).toBeGreaterThan(9); } },
  step: { script: [{ do: "step", by: -0.6 }, { do: "step", by: 0.3 }], check: (f) => { const x = f.map((q) => q.root.x); expect(Math.min(...x)).toBeCloseTo(-0.6, 1); expect(x.at(-1)).toBeCloseTo(-0.3, 1); expect(f.at(-1)!.channels.body_yaw).toBe(90); } },
  drink: { script: [{ do: "pick_up", id: "glass" }, { do: "drink", times: 2 }], check: (f, b) => { const q = f.filter((k) => k.skill === "drink"); const tip = q.map((k) => Math.abs(k.props.glass!.a)); expect(swings(tip, 30), "two sips: tipped, back, tipped, back").toBe(3); const k = q[tip.indexOf(Math.max(...tip))]!; const g = k.props.glass!; expect(Math.max(...tip)).toBeGreaterThan(50); expect(Math.hypot(g.x - k.root.x - b.mouth![0], g.y - k.root.y - b.mouth![1]), "the glass is at the mouth").toBeLessThan(0.2); expect(Math.abs(f.at(-1)!.props.glass!.a), "upright again").toBeLessThan(3); expect(f.at(-1)!.props.glass!.held).toBe(true); } },
  eat: { script: [{ do: "pick_up", id: "glass" }, { do: "eat", times: 2 }], check: (f, b) => { const d = f.filter((k) => k.skill === "eat").map((k) => Math.hypot(k.props.glass!.x - k.root.x - b.mouth![0], k.props.glass!.y - k.root.y - b.mouth![1])); expect(Math.min(...d)).toBeLessThan(0.12); } },
  drop: { script: [{ do: "pick_up", id: "glass" }, { do: "drop" }], check: (f) => { const g = f.map((q) => q.props.glass!); const i = g.findLastIndex((q) => q.held); expect(g[i]!.y).toBeGreaterThan(0.4); for (let k = i + 1; k < g.length; k++) { expect(g[k]!.y).toBeGreaterThanOrEqual(0); expect(Math.hypot(g[k]!.x - g[k - 1]!.x, g[k]!.y - g[k - 1]!.y), "falls, does not jump").toBeLessThan(0.08); } expect(g.at(-1)!.y).toBe(0); } },
  throw: { script: [{ do: "pick_up", id: "glass" }, { do: "throw", x: 5, y: 1.2, at: 7 }, { do: "idle", sec: 1.5 }], check: (f) => { const g = f.map((q) => q.props.glass!); const i = g.findLastIndex((q) => q.held); expect(Math.hypot(g[i + 1]!.x - g[i]!.x, g[i + 1]!.y - g[i]!.y), "leaves the hand without a jump").toBeLessThan(0.12); const p = g[Math.round(7 * 60) - 1]!; expect(Math.hypot(p.x - 5, p.y - 1.2), "is there at the moment").toBeLessThan(0.12); expect(g.at(-1)!.y).toBe(0); } },
  catch: { script: [{ do: "idle", sec: 0.3 }], check: (_, b) => { const e = new MotionEngine(b, lib, 9), x = 4, y = 1.3, at = 7; const r = e.perform([{ do: "idle", sec: 3 }, { do: "catch", id: "glass", x, y, at }], x + e.stoop(y, 0.058, 42).ahead - 0.02, "left", props); expect(r.ok).toBe(true); const t = new MotionEngine(ARTA, lib, 7).perform([{ do: "pick_up", id: "glass" }, { do: "throw", x, y, at }, { do: "idle", sec: 1 }], 0, "right", props); expect(t.ok).toBe(true); smoothly(r.frames); smoothly(t.frames); const i = r.frames.findIndex((q) => q.props.glass!.held); expect(Math.abs(i / 60 - at)).toBeLessThan(0.03); const p = t.frames[i]!.props.glass!, q = r.frames[i]!.props.glass!; expect(Math.hypot(p.x - q.x, p.y - q.y), "the hand is where the object is").toBeLessThan(0.05); } },
  greet: { script: [{ do: "greet" }], check: (_, _b, r) => expect(r.map((o) => o.do)).toEqual(["wave", "nod"]) },
  farewell: { script: [{ do: "farewell", x: 3 }], check: (f, _, r) => { expect(r.map((o) => o.do)).toEqual(["nod", "wave", "go"]); expect(f.at(-1)!.root.x).toBeGreaterThan(2.6); } },
  explain: { script: [{ do: "explain", sec: 5 }], check: (f, _, r) => { expect(r.map((o) => o.do)).toEqual(["talk", "open_arms", "talk"]); expect(f.length / 60).toBeGreaterThan(4.5); } },
  argue: { script: [{ do: "argue" }], check: (f, _, r) => { expect(r.map((o) => o.do)).toContain("shake_fist"); expect(Math.max(...ch(f, "hand_r_curl"))).toBeGreaterThan(0.95); } },
  celebrate: { script: [{ do: "celebrate" }], check: (f) => expect(Math.max(...f.map((q) => Math.min(q.sole.l[1], q.sole.r[1])))).toBeGreaterThan(0.15) },
  be_shocked: { script: [{ do: "be_shocked" }], check: (f) => { expect(f.at(-1)!.root.x, "draws back").toBeLessThan(-0.24); expect(Math.min(...ch(f, "head_pitch"))).toBeLessThan(-10); } },
  hop: { script: [{ do: "hop" }], check: (f) => { const h = Math.max(...f.map((q) => Math.min(q.sole.l[1], q.sole.r[1]))); expect(h).toBeGreaterThan(0.05); expect(h).toBeLessThan(0.3); } },
  double_jump: { script: [{ do: "double_jump" }], check: (f) => { const air = f.map((q) => (Math.min(q.sole.l[1], q.sole.r[1]) > 0.06 ? 1 : 0)); expect(swings(air, 0.5), "up, down, up, down").toBeGreaterThanOrEqual(3); } },
  stumble: { script: [{ do: "stumble" }], check: (f) => { expect(f.at(-1)!.root.x).toBeGreaterThan(0.65); expect(Math.max(...ch(f, "spine_bend"))).toBeGreaterThan(18); expect(Math.abs(f.at(-1)!.channels.spine_bend!), "catches itself").toBeLessThan(5); } },
  trip: { script: [{ do: "trip", x: 3 }], check: (f) => expect(f.at(-1)!.root.x).toBeGreaterThan(3.3) },
  handshake: { script: [{ do: "handshake", x: 1.2, y: 1.28, at: 2.5 }], check: () => { /* two people: below */ } },
  hug: { script: [{ do: "hug", x: 0.6, at: 2.5 }], check: () => { /* two people: below */ } },
};
const able = (Object.keys(SKILLS) as SkillName[]).filter((n) => ["tested", "partial"].includes(SKILLS[n].status));

describe("the register", () => {
  it("calls nothing tested or partial without a test of its own", () => { expect(able.filter((n) => !SAMPLES[n])).toEqual([]); });
  it("gives a reason for everything that is not tested", () => { for (const n of Object.keys(SKILLS)) if (skill(n)!.status !== "tested") expect(skill(n)!.why, n).toBeTruthy(); });
  it("is as documented in SKILLS.md", () => { const doc = readFileSync(new URL("../SKILLS.md", import.meta.url), "utf8"); for (const [n, s] of Object.entries(SKILLS)) expect(doc, `${n}: run "npm run register"`).toMatch(new RegExp(`\\| \`${n}\` \\| ${s.status} \\|`)); });
  it("answers the whole Level 1 list: 80 movements, each with a status", () => { const l = JSON.parse(readFileSync(new URL("../library/level1.json", import.meta.url), "utf8")) as Record<string, Array<[string, string]>>; const all = Object.values(l).flat(); expect(all.length).toBe(80); for (const [n, k] of all) expect(skill(k), n).toBeDefined(); });
  it("lowers a skill for a character without the drawing, and drops object skills without arm measures", () => {
    const c = skillsOf({ body: ARTA, shapes: ["grip", "fist"] }); expect(c.wave.status).toBe("partial"); expect(c.pick_up.status).toBe("tested"); expect(c.cross_arms.status).toBe("tested");
    const { arm: _, ...bare } = ARTA; expect(skillsOf({ body: bare, shapes: ["grip", "open", "point"] }).pick_up.status).toBe("impossible");
  });
});

describe("each skill by itself", () => {
  for (const [bn, b] of Object.entries(BODIES)) for (const n of able)
    it(`${n} / ${bn}`, () => {
      const s = SAMPLES[n]!; const r = act(s.script, b); expect(r.report.every((o) => o.status === "done" || (o.of === "double_jump" && o.status === "cut")), JSON.stringify(r.report)).toBe(true); expect(r.report.length).toBeGreaterThanOrEqual(s.script.length); expect(r.ok).toBe(true); smoothly(r.frames, n); s.check(r.frames, b, r.report);
      for (const [k, v] of Object.entries(r.frames[Math.floor(r.frames.length / 2)]!.channels)) { expect(isHumanoidChannel(k), k).toBe(true); expect(Number.isFinite(v)).toBe(true); }
    });
});

describe("dance", { timeout: 60000 }, () => {
  const BPM = 118; type Side = "l" | "r"; const near = (f: MotionFrame): Side => (f.channels.body_yaw! > 0 ? "r" : "l"); const far = (f: MotionFrame): Side => (near(f) === "r" ? "l" : "r");
  const film = (b: Body, move: (typeof DANCES)[number] | undefined, facing: "left" | "right" = "right", sec = 8, seed = 7) => { const r = act([{ do: "idle", sec: 0.6 }, { do: "dance", sec, bpm: BPM, ...(move ? { move } : {}) }, { do: "idle", sec: 0.8 }], b, seed, "stop", 0, facing); expect(r.ok).toBe(true); return r.frames; };
  /** Every film: both bodies, both directions, each move alone and the mix. */
  const all = (check: (f: MotionFrame[], b: Body, what: string, move: string) => void): void => { for (const [n, b] of Object.entries(BODIES)) for (const d of ["left", "right"] as const) for (const m of [...DANCES, undefined]) check(film(b, m, d, m ? 8 : 16), b, `${n} ${d} ${m ?? "mix"}`, m ?? "mix"); };
  const leg = (f: MotionFrame, s: Side, b: Body): { knee: [number, number]; ankle: [number, number] } => { const h = f.channels[`leg_${s}_upper`]! * D, k = h - f.channels[`leg_${s}_lower`]! * D; const knee: [number, number] = [b.thigh * Math.sin(h), -b.thigh * Math.cos(h)]; return { knee, ankle: [knee[0] + b.shin * Math.sin(k), knee[1] - b.shin * Math.cos(k)] }; };
  /** Centre of mass ahead of the hip, from the usual shares of the body's weight. */
  const mass = (f: MotionFrame, b: Body): number => { const c = f.channels, a = b.arm!, q = c.spine_bend! * D; const sx = a.shoulder[0] * Math.cos(q) + a.shoulder[1] * Math.sin(q); let m = 0.51, x = 0.43 * sx * 0.5 + 0.08 * sx * 1.35; for (const s of ["l", "r"] as const) { const L = leg(f, s, b), h = hand(f, s, b); x += 0.1 * L.knee[0] / 2 + 0.06 * (L.knee[0] + L.ankle[0]) / 2 + 0.05 * (sx + h[0]) / 2; m += 0.21; } return x / m; };
  it("the hands never go above the head, nor in front of the eyes for long: no arm leaves the picture", () => { all((f, b, what) => { const top = Math.max(...f.flatMap((q) => (["l", "r"] as const).map((s) => hand(q, s, b)[1] + 0.1))); expect(top, what).toBeLessThan(b.arm!.shoulder[1] + 0.52); }); });
  it("a raised hand stays in front of the face", () => { all((f, b, what) => { for (const q of f) for (const s of ["l", "r"] as const) { const h = hand(q, s, b); if (h[1] > b.arm!.shoulder[1] + 0.12) expect(h[0] - mass(q, b), `${what} ${q.t.toFixed(2)}`).toBeGreaterThan(0.2); } }); });
  it("the arm opposite to the leg goes forward, whichever way the character faces", () => {
    for (const [n, b] of Object.entries(BODIES)) for (const d of ["left", "right"] as const) for (const m of ["bounce", "step"] as const) {
      const f = film(b, m, d).slice(150, 420); const arms = f.map((q) => q.channels[`arm_${near(q)}_upper`]! - q.channels[`arm_${far(q)}_upper`]!), part = m === "step" ? "ankle" : "knee", legs = f.map((q) => leg(q, near(q), b)[part][0] - leg(q, far(q), b)[part][0]); const av = (v: number[]): number => v.reduce((p, q) => p + q, 0) / v.length, ma = av(arms), ml = av(legs);
      expect(av(arms.map((v, i) => (v - ma) * (legs[i]! - ml))) / Math.sqrt(av(arms.map((v) => (v - ma) ** 2)) * av(legs.map((v) => (v - ml) ** 2))), `${n} ${d} ${m}`).toBeLessThan(-0.6);
    }
  });
  it("keeps its balance: the weight is over the feet on the floor in every frame", () => { all((f, b, what) => { for (const q of f) {
    let lo = 9, hi = -9; for (const s of ["l", "r"] as const) if (q.sole[s][1] < 0.012) { const x = leg(q, s, b).ankle[0]; lo = Math.min(lo, x + b.sole[q.channels[`ankle_${s}`]! < -4 ? 1 : 0]![0]); hi = Math.max(hi, x + b.sole[2]![0]); }
    const x = mass(q, b); expect(x, `${what} falls back at ${q.t.toFixed(2)}`).toBeGreaterThan(lo); expect(x, `${what} falls forward at ${q.t.toFixed(2)}`).toBeLessThan(hi);
  } }); });
  it("a planted foot does not slide, and both feet are home at the end", () => { all((f, _, what) => { let slide = 0; for (let i = 1; i < f.length; i++) for (const s of ["l", "r"] as const) { const a = f[i - 1]!, q = f[i]!; if (a.contact[s] && q.contact[s] && a.sole[s][2] === q.sole[s][2]) slide = Math.max(slide, Math.abs(a.sole[s][0] - q.sole[s][0])); } expect(slide, what).toBeLessThan(0.004); expect(Math.abs(f.at(-1)!.sole.l[0] - f[0]!.sole.l[0]), what).toBeLessThan(0.01); expect(Math.abs(f.at(-1)!.sole.r[0] - f[0]!.sole.r[0]), what).toBeLessThan(0.01); }); });
  it("is down on the beat and nearly straight between beats", () => { for (const b of Object.values(BODIES)) for (const m of DANCES) { const f = film(b, m); const y = (beat: number): number => f[Math.round((0.6 + (beat * 60) / BPM) * 60)]!.root.y; for (let k = 3; k < 11; k++) { expect(y(k), `${m} beat ${k}`).toBeLessThan(y(k + 0.5) - 0.03); expect(y(k + 0.5)).toBeGreaterThan(1.08); } } });
  it("comes in and goes out softly, from and into anything", () => {
    const others: Goal[] = [{ do: "idle", sec: 0.6 }, { do: "go", x: 2 }, { do: "clap" }, { do: "react", feeling: "happy" }, { do: "talk", sec: 2 }, { do: "jump", height: 0.2, travel: 0 }];
    for (const [n, b] of Object.entries(BODIES)) for (const m of DANCES) for (const o of others) for (const sec of [2, 3.3, 5.1]) { const next: Goal = o.do === "go" ? { do: "go", x: 5 } : o; const r = act([o, { do: "dance", sec, bpm: BPM, move: m }, next], b); expect(r.ok).toBe(true); const w = r.report[1]!; const q = r.frames.filter((k) => (k.t > w.from! - 0.1 && k.t < w.from! + 0.9) || (k.t > w.to! - 1.1 && k.t < w.to! + 0.4)); for (let i = 1; i < q.length; i++) if (q[i]!.t - q[i - 1]!.t < 0.02 && q[i]!.skill === "dance") for (const c of ["arm_l_upper", "arm_r_upper", "arm_l_lower", "arm_r_lower", "spine_bend"]) expect(Math.abs(q[i]!.channels[c]! - q[i - 1]!.channels[c]!), `${n} ${o.do} <-> ${m} ${c}@${q[i]!.t.toFixed(2)}`).toBeLessThan(o.do === "react" ? 12 : 8.5); /* from joy the hands come down from above the head */ }
  });
});

describe("nothing is skipped in silence", () => {
  const no = (goal: unknown): Outcome => { const r = act([{ do: "idle", sec: 0.5 }, goal as Goal, { do: "idle", sec: 0.5 }]); expect(r.ok).toBe(false); return r.report.find((o) => o.index === 1)!; };
  it("a missing, an impossible and an unknown movement: nothing is played, and the reason is said", () => {
    for (const [n, s] of Object.entries(SKILLS)) if (s.status === "missing" || s.status === "impossible") { const o = no({ do: n }); expect([o.status, o.code], n).toEqual(["failed", s.status.toUpperCase()]); expect(o.message).toContain(n); }
    expect(no({ do: "teleport" }).code).toBe("UNKNOWN"); expect(no({ do: "toString" }).code).toBe("UNKNOWN");
    const r = act([{ do: "idle", sec: 0.5 }, { do: "open_door" } as unknown as Goal]); expect(r.frames).toEqual([]); expect(r.report[0]!.status).toBe("not_started"); expect(() => new MotionEngine(ARTA, lib).run([{ do: "open_door" } as unknown as Goal])).toThrow(/open_door/);
  });
  it("can skip on request, and still says so", () => { const r = act([{ do: "wave" }, { do: "phone" } as unknown as Goal, { do: "nod" }], ARTA, 7, "skip"); expect(r.report.map((o) => o.status)).toEqual(["done", "failed", "done"]); expect(r.ok).toBe(false); expect(r.frames.length).toBeGreaterThan(100); });
  it("refuses values that make no sense", () => { for (const g of [{ do: "go", x: NaN }, { do: "idle", sec: -1 }, { do: "jump", height: 3, travel: 0 }, { do: "move", gait: "fly", sec: 1 }, { do: "react", feeling: "neutral" }, { do: "wave", sec: 0.2 }, { do: "sit", x: 1, height: 0.1, facing: "right", sec: 1 }, { do: "go", x: 2, with: { do: "jump" } }, { do: "pick_up", id: "glass", with: { do: "wave" } }]) expect(["BAD_VALUE", "NOT_OVER"], JSON.stringify(g)).toContain(no(g).code); });
  it("hands: full, empty, and out of reach", () => {
    const code = (s: Script): string | undefined => act(s).report.find((o) => o.status === "failed")?.code; const take: Goal = { do: "pick_up", id: "glass" };
    for (const g of [{ do: "clap" }, { do: "cross_arms" }, { do: "dance", sec: 3 }, { do: "hug", x: 4, at: 9 }, take] as Goal[]) expect(code([take, g]), g.do).toBe("HAND_FULL");
    expect(code([{ do: "give", x: 2, y: 1.2, at: 5 }])).toBe("HANDS_EMPTY"); expect(code([{ do: "pick_up", id: "ring" }])).toBe("NO_SUCH_OBJECT"); expect(code([take, { do: "put_down", x: 3, y: 2.6 }])).toBe("OUT_OF_REACH"); expect(code([{ do: "receive", id: "glass", x: 3, y: 1.2, at: 3 }])).toBe("OUT_OF_REACH");
  });
  it("a head without the drawings does not turn, and nobody looks away from the camera unseen", () => { const { head_views: _, ...b } = MAN; for (const n of ["look_side", "shake_head", "look_at_camera"] as const) expect(act([{ do: n }], b).report[0]!.code).toBe("NEEDS_VIEW"); expect(skillsOf({ body: b, shapes: [] }).shake_head.status).toBe("impossible"); const o = act([{ do: "look_side", to: "left" }]).report[0]!; expect([o.code, o.message]).toEqual(["IMPOSSIBLE", expect.stringContaining("away from the camera")]); expect(act([{ do: "look_side", to: "left" }], ARTA, 7, "stop", 0, "left").ok).toBe(true); });
  it("too late for a meeting is not called done", () => { const o = act([{ do: "handshake", x: 5, y: 1.28, at: 1 }]).report[0]!; expect([o.status, o.code]).toEqual(["partial", "LATE"]); });
  it("a gesture over a movement that ends too early is reported", () => { const r = act([{ do: "idle", sec: 0.5, with: { do: "wave", after: 2 } }]); expect(r.report.find((o) => o.over)!.code).toBe("NO_MORE_TIME"); expect(r.ok).toBe(false); });
  it("cut on purpose is called cut, not done", () => { expect(act([{ do: "wave", cut: 0.6 }, { do: "idle", sec: 1 }]).report.map((o) => o.status)).toEqual(["cut", "done"]); });
});

const NEW = (Object.keys(GESTURES) as string[]).filter((n) => isPlain(n) && !["wave", "clap", "cross_arms", "shrug", "nod"].includes(n)).map((n) => ({ do: n }) as Goal);
const ALONE: Goal[] = [...NEW, { do: "wave" }, { do: "clap" }, { do: "cross_arms" }, { do: "shrug" }, { do: "nod" }, { do: "talk", sec: 2.4 }, ...(["happy", "sad", "surprised", "angry", "afraid"] as const).map((feeling): Goal => ({ do: "react", feeling })), { do: "dance", sec: 3 }];
const MOVES: Goal[] = [{ do: "go", x: 9 }, { do: "turn", to: "left" }, { do: "jump", height: 0.2, travel: 0 }, { do: "sit", x: 1.2, height: 0.68, facing: "right", sec: 0.6 }, { do: "point", x: 3, y: 1, sec: 1.4 }, { do: "pick_up", id: "glass" }];
const nm = (g: Goal): string => (g.do === "react" ? g.feeling : g.do);

describe("transitions", { timeout: 60000 }, () => {
  it(`every gesture after every other one (${ALONE.length ** 2} pairs)`, () => { for (const a of ALONE) for (const b of ALONE) { const r = act([a, b, { do: "idle", sec: 0.3 }]); expect(r.ok).toBe(true); smoothly(r.frames, `${nm(a)} -> ${nm(b)}:`); } });
  it("gestures into body movements and back", () => { for (const a of ALONE) for (const m of MOVES) { const back = m.do === "pick_up" ? { do: "nod" } as Goal : a; const r = act([a, m, back]); expect(r.ok, JSON.stringify(r.report)).toBe(true); smoothly(r.frames, `${nm(a)} -> ${m.do} -> ${nm(back)}:`); } });
  it("every gesture cut at any moment by a walk, a jump or another gesture", () => { for (const a of ALONE) for (const cut of [0.1, 0.3, 0.55, 0.9, 1.3]) for (const n of [{ do: "go", x: 3 }, { do: "jump", height: 0.15, travel: 0 }, { do: "clap" }] as Goal[]) { const r = act([{ do: "idle", sec: 0.2 }, { ...a, cut }, n]); smoothly(r.frames, `${nm(a)} cut at ${cut} -> ${n.do}:`); } });
  it("over walking, running, jumping and sitting", () => {
    const over: Accompany[] = [{ do: "wave" }, { do: "clap" }, { do: "nod" }, { do: "shrug" }, { do: "cross_arms" }, { do: "talk", sec: 2 }, { do: "react", feeling: "happy" }, { do: "react", feeling: "sad" }];
    for (const w of over) for (const b of [{ do: "go", x: 6 }, { do: "move", gait: "run", sec: 3 }, { do: "jump", height: 0.2, travel: 0.4 }, { do: "sit", x: 1.2, height: 0.68, facing: "right", sec: 2.5 }] as Goal[]) { const r = act([{ ...b, with: { ...w, after: 0.3 } }, { do: "idle", sec: 0.6 }]); expect(r.ok, JSON.stringify(r.report)).toBe(true); smoothly(r.frames, `${b.do} with ${w.do}:`); }
  });
  it("walks exactly as before while it waves: the legs do not know", () => { const a = act([{ do: "go", x: 5 }]).frames, b = act([{ do: "go", x: 5, with: { do: "wave", after: 0.4 } }]).frames; a.forEach((q, i) => { for (const c of ["leg_l_upper", "leg_r_lower", "ankle_l"]) expect(b[i]!.channels[c]).toBeCloseTo(q.channels[c]!, 6); }); });
  it("gestures while seated stay seated; dancing stands up first", () => { const r = act([{ do: "sit", x: 1, height: 0.68, facing: "right", sec: 0.5 }, { do: "talk", sec: 3 }, { do: "wave" }, { do: "idle", sec: 1 }]); expect(r.ok).toBe(true); expect(Math.max(...r.frames.slice(-200).map((q) => q.root.y))).toBeLessThan(0.7); const d = act([{ do: "sit", x: 1, height: 0.68, facing: "right", sec: 0.5 }, { do: "dance", sec: 3 }]); expect(d.frames.some((q) => q.skill === "stand_up")).toBe(true); smoothly(d.frames); });
  it("holding a glass it waves and talks with the other hand, and the glass stays upright", () => { const r = act([{ do: "pick_up", id: "glass" }, { do: "wave" }, { do: "talk", sec: 3 }, { do: "go", x: 4, with: { do: "wave" } }]); expect(r.ok).toBe(true); smoothly(r.frames); for (const q of r.frames) if (q.props.glass!.held) expect(Math.abs(q.props.glass!.a)).toBeLessThan(8); expect(Math.max(...ch(r.frames.slice(-300), "arm_l_upper"))).toBeGreaterThan(80); });
  it("a long mixed scene, both bodies, three seeds, facing both ways", () => {
    const s: Script = [{ do: "go", x: 4, with: { do: "wave", after: 0.8 } }, { do: "talk", sec: 4 }, { do: "shrug" }, { do: "nod" }, { do: "react", feeling: "surprised" }, { do: "react", feeling: "happy" }, { do: "jump", height: 0.2, travel: 0 }, { do: "dance", sec: 6 }, { do: "clap" }, { do: "sit", x: 6, height: 0.68, facing: "left", sec: 1 }, { do: "talk", sec: 3 }, { do: "react", feeling: "sad" }, { do: "cross_arms" }, { do: "stand_up" }, { do: "go", x: 0 }, { do: "react", feeling: "angry" }, { do: "react", feeling: "afraid" }, { do: "idle", sec: 0.5 }];
    for (const [n, b] of Object.entries(BODIES)) for (const seed of [1, 7, 23]) { const r = act(s, b, seed); expect(r.ok, JSON.stringify(r.report)).toBe(true); smoothly(r.frames, `${n}/${seed}`); }
  });
  it("is deterministic, and another seed gestures differently", () => { const s: Script = [{ do: "talk", sec: 5 }, { do: "dance", sec: 5 }]; expect(act(s).frames).toEqual(act(s).frames); expect(act(s, ARTA, 8).frames).not.toEqual(act(s).frames); });
  it("words that are stressed get the gesture", () => { const s = strokes(6, 4, [0.8, 1.1, 2.4, 4]); expect(s.map((q) => q.t)).toEqual([0.8, 2.4, 4]); });
});

describe("turned to the viewer", { timeout: 60000 }, () => {
  it("every gesture after every other one, without a jump, and the look at the camera points at it", () => { for (const a of ALONE.filter((g) => !["dance", "push", "pull", "dodge", "flail"].includes(g.do))) for (const b of ALONE.filter((g) => ["wave", "clap", "talk", "hands_on_hips", "react", "think"].includes(g.do))) { const r = act([{ do: "face_viewer" }, a, b, { do: "idle", sec: 0.3 }]); expect(r.ok, JSON.stringify(r.report)).toBe(true); smoothly(r.frames, `open: ${nm(a)} -> ${nm(b)}`); } const q = act([{ do: "face_viewer" }, { do: "look_at_camera", keep: true }, { do: "talk", sec: 3 }]).frames.at(-60)!; expect(Math.abs(q.channels.body_yaw! + q.channels.head_yaw!)).toBeLessThan(5); });
  it("walking, sitting, taking and dancing turn back to the side first", () => { for (const g of [{ do: "go", x: 3 }, { do: "sit", x: 1.2, height: 0.68, facing: "right", sec: 0.5 }, { do: "pick_up", id: "glass" }, { do: "dance", sec: 3 }, { do: "jump", height: 0.2, travel: 0 }] as Goal[]) { const r = act([{ do: "face_viewer" }, { do: "talk", sec: 2 }, g]); expect(r.ok).toBe(true); smoothly(r.frames, g.do); for (const f of r.frames) if (!["face_viewer", "talk", "face_side", "idle"].some((n) => f.skill.startsWith(n))) expect(f.channels.body_yaw, f.skill).toBe(90); } });
  it("a body drawn nearer to the front turns that far, stands still while it talks, and comes back to the side", () => {
    const b = { ...MAN, body_views: [0, 45, 68] }; const f = act([{ do: "face_viewer" }, { do: "talk", sec: 3 }, { do: "clap" }, { do: "face_side" }, { do: "idle", sec: 0.3 }], b).frames; const yaw = f.map((q) => q.channels.body_yaw!);
    expect(Math.min(...yaw)).toBeCloseTo(22, 5); expect(yaw[90]).toBeCloseTo(22, 5); expect(yaw.at(-1)).toBe(90); for (let i = 1; i < yaw.length; i++) expect(Math.abs(yaw[i]! - yaw[i - 1]!)).toBeLessThan(10);
  });
  it("a character without that body refuses", () => { const { body_views: _, ...b } = MAN; expect(act([{ do: "face_viewer" }], b).report[0]!.code).toBe("NEEDS_VIEW"); });
});

describe("composition", () => {
  it("unfolds into parts, reports each one, and stops when a part cannot be done", () => {
    const r = act([{ do: "greet" }, { do: "nod" }]); expect(r.report.map((o) => [o.index, o.of ?? null, o.do])).toEqual([[0, "greet", "wave"], [0, "greet", "nod"], [1, null, "nod"]]);
    const full = act([{ do: "pick_up", id: "glass" }, { do: "celebrate" }]); expect(full.ok).toBe(false); expect(full.report.find((o) => o.status === "failed")).toMatchObject({ of: "celebrate", code: "HAND_FULL" });
  });
  it("walk, stop, turn, raise the hand, wave: one sequence without a break", () => { for (const b of Object.values(BODIES)) { const r = act([{ do: "move", gait: "walk", sec: 2 }, { do: "stop" }, { do: "turn", to: "left" }, { do: "raise_hand", keep: true }, { do: "wave" }, { do: "lower_hand" }, { do: "idle", sec: 0.5 }], b); expect(r.ok).toBe(true); smoothly(r.frames); } });
  it("a kept pose comes back after another gesture, and nothing to lower is an error", () => { const r = act([{ do: "cross_arms", keep: true }, { do: "wave" }, { do: "idle", sec: 1.2 }]); expect(r.ok).toBe(true); smoothly(r.frames); expect(r.frames.at(-1)!.channels.arm_r_twist).toBeGreaterThan(50); expect(act([{ do: "lower_hand" }]).report[0]!.code).toBe("NOTHING_KEPT"); });
  it("a body that does not say where its mouth is cannot drink or think", () => { const { mouth: _, ...b } = ARTA; expect(act([{ do: "think" }], b).report[0]!.code).toBe("NEEDS_HEAD"); expect(act([{ do: "nod" }], b).ok).toBe(true); });
});

describe("two people", () => {
  const P = { arta: 1, man: 1.05 }; // world units: the same leg for the test, places are shared
  it("shake hands: one point, one moment, one rhythm", () => {
    const a = new MotionEngine(ARTA, lib, 7), b = new MotionEngine(MAN, lib, 3); const y = 1.28, at = 4; void P;
    const ra = a.perform([{ do: "handshake", x: 3, y, at }], 0, "right"), rb = b.perform([{ do: "handshake", x: 3, y, at }], 5.5, "left"); expect([ra.ok, rb.ok]).toEqual([true, true]); smoothly(ra.frames); smoothly(rb.frames);
    const w = (f: MotionFrame, s: "l" | "r", q: Body, d: number): [number, number] => { const h = hand(f, s, q); return [f.root.x + d * h[0], f.root.y + h[1]]; };
    let worst = 0; const ys: number[] = []; for (let t = at + 0.05; t < at + 1.2; t += 1 / 60) { const i = Math.round(t * 60); const p = w(ra.frames[i]!, "r", ARTA, 1), q = w(rb.frames[i]!, "l", MAN, -1); worst = Math.max(worst, dist(p, q)); ys.push(p[1]); } expect(worst, "hands come apart").toBeLessThan(0.03); expect(swings(ys, 0.03), "goes up and down").toBeGreaterThanOrEqual(3);
    expect(rb.frames[250]!.root.x - ra.frames[250]!.root.x, "room between them").toBeGreaterThan(0.6);
  });
  it("hug: they meet, hold and let go, without passing through each other", () => {
    const at = 4; const ra = new MotionEngine(ARTA, lib, 7).perform([{ do: "hug", x: 3, at, sec: 1.6 }, { do: "idle", sec: 0.4 }], 0, "right"), rb = new MotionEngine(MAN, lib, 3).perform([{ do: "hug", x: 3, at, sec: 1.6 }, { do: "idle", sec: 0.4 }], 5.5, "left"); expect([ra.ok, rb.ok]).toEqual([true, true]); smoothly(ra.frames); smoothly(rb.frames);
    const gap = (t: number): number => rb.frames[Math.round(t * 60)]!.root.x - ra.frames[Math.round(t * 60)]!.root.x; expect(gap(at + 0.8)).toBeGreaterThan(0.22); expect(gap(at + 0.8)).toBeLessThan(0.42); expect(gap(at + 2.6)).toBeGreaterThan(0.36);
    const h = hand(ra.frames[(at + 0.8) * 60]!, "r", ARTA); expect(h[0], "the hand gets behind the other one").toBeGreaterThan(gap(at + 0.8)); expect(Math.abs(ra.frames.at(-1)!.channels.arm_r_twist!)).toBeLessThan(3);
  });
});
