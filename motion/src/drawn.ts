/**
 * From what a body does to what is drawn of it. The engine says how arms, legs and head stand in space and how somebody
 * feels; a drawn character has a few drawings and needs to be told which one, and where its joints are seen in the picture.
 * This is a decision, so it is taken here and written into the tracks: the Character Runtime only carries it out.
 *
 * Angles in the picture: 0 hangs down, + is forward for whoever is seen from the side, + is to the right for whoever faces the
 * viewer (looking right). A drawing is named by its number in the lists of `Look`, which comes with the character.
 */
import { clamp } from "./math.ts";
import { seenFrom, strides, type Camera } from "./stage.ts";
import type { Body, MotionFrame } from "./types.ts";

/** What a character is drawn like: made together with its package. */
export interface Look {
  /** Units of the package for one leg, and the height of the hips in legs. */ leg: number; hips: number;
  /** Rest angles of the drawn leg. */ knee: readonly [number, number]; /** Thigh and shin in units. */ legs: readonly [number, number];
  side: { heads: readonly number[]; up: readonly string[]; low: readonly string[]; hands: readonly string[] };
  /** Seen from the front: how far the body is turned, how far the arms stand away from it, how far the shoulders hang, units of the package for a pixel of that drawing, its hands. */
  front?: { yaw: number; away: number; drop: number; scale: number; up: readonly string[]; low: readonly string[]; hands: readonly string[]; /** Pixels of the drawing for one leg when it walks towards the viewer. */ stride: number; /** Angle of the hanging arm in the drawing; turns of the sleeve and bends of the elbow that have a picture. */ hang: number; sleeves: readonly number[]; elbows: readonly number[]; /** Pictures that let the near hand hold a thing up, or go into a pocket (made with the package). */ hold?: unknown };
  back?: true; half?: true;
}
export type Drawn = Record<string, number>;

const D = Math.PI / 180, smooth = (v: number, a: number, b: number): number => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const most = (o: Record<string, number>): string => { let n = "neutral", m = -1; for (const [k, v] of Object.entries(o)) if (v > m + 1e-9) { m = v; n = k; } return n; };

/** Which drawing of eyes with brows, and which of the mouth, says what the face channels ask for. */
export function faces(c: Drawn, have: ReadonlySet<string>): { up: string; low: string } {
  const q = (n: string): number => c[n] ?? 0, sh = (v: number): number => smooth(v, 0.25, 0.75); let up: Record<string, number> = { surprised: sh(q("au05")) };
  up.sad = sh(q("au01")) * (1 - up.surprised!); up.smile = sh(q("au12")) * (1 - up.sad) * (1 - up.surprised!); up.angry = sh(q("au04")) * (1 - up.surprised! - up.sad - up.smile); up.neutral = 1 - up.surprised! - up.sad - up.smile - up.angry;
  const o = Math.max(q("viseme_oh"), q("viseme_ou"), q("au05") > 0.3 ? Math.min(q("au26") * 1.3, 1) : 0), mid = Math.max(...["e", "ih", "dd", "kk", "ch", "rr", "nn", "th", "ss"].map((v) => q(`viseme_${v}`)));
  let low: Record<string, number> = { surprised: sh(o) }; low.ah = sh(q("viseme_aa")) * (1 - low.surprised!); low.talk = sh(mid * 1.15) * (1 - low.surprised! - low.ah); const rest = 1 - low.surprised! - low.ah - low.talk, sm = sh(q("au12")), sd = sh(q("au15")), sg = sh(q("au23")); low.smile = rest * sm; low.sad = rest * (1 - sm) * sd; low.angry = rest * (1 - sm) * (1 - sd) * sg; low.neutral = rest * (1 - sm) * (1 - sd) * (1 - sg);
  const fine: Record<string, number> = { look_ahead: sh(q("x_look")), look_back: sh(-q("x_look")), confused: sh(q("x_mouth_side")), curious: sh(q("x_brow_one")), worried: sh(q("au24")) * sh(q("au01")), proud: sh(q("au07")) * sh(q("au12")) }; const speaks = Object.entries(c).some(([k, v]) => k.startsWith("viseme_") && v > 0.05); let left = 1;
  for (const [n, w0] of Object.entries(fine)) { // the finer faces, for a character that has them; the first ones win
    const w = have.has(n) ? Math.min(w0, left) : 0; if (w <= 0) continue; left -= w; up = Object.fromEntries(Object.entries(up).map(([k, v]) => [k, v * (1 - w)])); up[n] = (up[n] ?? 0) + w; if (n.startsWith("look")) continue;
    const talks = new Set(["surprised", "ah", "talk"]); const take = w * (1 - (low.surprised ?? 0) - (low.ah ?? 0) - (low.talk ?? 0)); low = Object.fromEntries(Object.entries(low).map(([k, v]) => [k, talks.has(k) ? v : v * (1 - w)])); const m = n === "confused" && speaks ? "neutral" : n; low[m] = (low[m] ?? 0) + take;
  }
  for (const d of [up, low]) for (const n of Object.keys(d)) if (!have.has(n)) { d.neutral = (d.neutral ?? 0) + d[n]!; delete d[n]; } // no drawing: the calm face
  return { up: most(up), low: (() => { // one mouth at a time, and no wide open one for a quiet word
    if (have.has("o") && low.surprised && q("viseme_ou") + q("viseme_oh") > 0.3) { low.o = low.surprised; delete low.surprised; } const n = most(low), wide = Math.max(low.ah ?? 0, low.surprised ?? 0); return have.has("o") && ((n === "ah" && q("jaw_open") < 0.8) || (!["surprised", "o", "ah", "talk"].includes(n) && wide > 0.12)) ? "talk" : n; })() };
}

/** Which drawing of the hand. */
function handOf(c: Drawn, k: "l" | "r", skill: string, have: readonly string[]): string {
  const want = (c[`finger_${k}_middle_curl`] ?? 0) > 0.45 ? "point" : (c[`hand_${k}_curl`] ?? 0) > 0.5 ? (skill.includes("carry") || ["pick_up", "put_down", "give", "receive", "handshake"].includes(skill.split(" +")[0]!) ? "grip" : "fist") : (c[`hand_${k}_spread`] ?? 0) > 0.5 ? "open" : "relaxed";
  return have.includes(want) ? want : want === "fist" && have.includes("grip") ? "grip" : "relaxed";
}

/** An arm in space seen by somebody who stands `yaw` degrees beside the direction it faces: angles in the picture and how much of each part is seen. */
export function armSeen(yaw: number, up: number, out: number, bend: number, twist: number, wrist: number, near: boolean, least: readonly [number, number], turn: number): { upper: number; lower: number; hand: number; upperLen: number; lowerLen: number } {
  const [a, b, e, t, w] = [up * D, out * D, bend * D, twist * D, wrist * D]; const sa = Math.sin(a), ca = Math.cos(a), sb = Math.sin(b), cb = Math.cos(b); type V = readonly [number, number, number]; const mix = (x: V, s: number, y: V, r: number): V => [x[0] * s + y[0] * r, x[1] * s + y[1] * r, x[2] * s + y[2] * r];
  const d: V = [sa * cb, sb, ca * cb], p: V = [ca, 0, -sa], m: V = [sa * sb, -cb, ca * sb]; const n = mix(p, Math.cos(t), m, Math.sin(t)), f = mix(d, Math.cos(e), n, Math.sin(e)), q = mix(d, -Math.sin(e), n, Math.cos(e)), h = mix(f, Math.cos(w), q, Math.sin(w)); const sy = Math.sin(yaw * D), cy = Math.cos(yaw * D);
  const see = (v: V): [number, number] => { const x = sy * v[0] - (near ? 1 : -1) * cy * v[1]; return [Math.atan2(x, v[2]) / D, Math.hypot(x, v[2])]; }; const fix = (x: number, y: number): number => y + 360 * Math.round((x - y) / 360); const [u, lu] = see(d), [f0, lf] = see(f), [h0, lh] = see(h); const lower = fix(u, f0), hand = lh > 0.25 ? fix(lower, h0) : lower;
  return { upper: u, lower, hand: lower + clamp(hand - lower, -turn, turn), upperLen: Math.max(lu, least[0]), lowerLen: Math.max(lf, least[1]) };
}

/** The channels of the drawn character for one frame. `before`: the same body 8 and 5 frames earlier, for hair that lags behind. */
export function drawn(f: MotionFrame, body: Body, look: Look, before: { eight?: MotionFrame; five?: MotionFrame } = {}, stage?: { camera: Camera; going: number; sway: number }): Drawn {
  const c = f.channels, yaw = c.body_yaw ?? 90, side = yaw >= 0 ? 1 : -1, near = side > 0 ? "r" : "l"; const v = Math.abs(yaw), o: Drawn = { body_yaw: yaw, breath: c.breath ?? 0, x_shoulders: c.shoulder_r_raise ?? 0 }; const get = (n: string): number => c[n] ?? 0; const lean = get("spine_bend"), head = get("head_pitch");
  const turn = 90 - side * (yaw + get("head_yaw")), roll = get("head_roll") * side; const shut = Math.max(get("lid_l"), get("lid_r")) > 0.5 ? 1 : 0; // the drawings of a head: which one, and in it eyes, mouth and closed eyes; -1 is none
  const say = (p: string, h: number, heads?: { up: readonly string[]; low: readonly string[] }): void => { const w = heads && faces(c, new Set([...heads.up, ...heads.low])), up = w ? Math.max(0, heads.up.indexOf(w.up)) : -1; o[`x_${p}_up`] = up; o[`x_${p}_low`] = w ? Math.max(0, heads.low.indexOf(w.low)) : -1; o[`x_${p}_shut`] = w && shut ? up : -1; if (p !== "side") o[`x_${p}_look`] = h <= 0 ? -1 : h * 10 + (w ? 0 : shut + (get("au12") > 0.5 ? 2 : 0)); };
  const front = look.front && v < 45, half = !front && look.half && v < 67.5, back = look.back && v >= 135; const nearest = (a: number, from: readonly number[]): number => from.reduce((p, q) => (Math.abs(q - a) < Math.abs(p - a) ? q : p)); const spin = (a: number, h: number): number => clamp(a - h, -26, 26);
  const legs = (["l", "r"] as const).map((k) => [get(`leg_${k}_upper`) - look.knee[0], get(`leg_${k}_lower`) - look.knee[0] + look.knee[1]] as const);
  if (front || half || back) {
    const F = look.front!, walks = f.root.z !== undefined && seenFrom(f) !== null && stage; const psi = half ? 45 : back || walks ? 0 : F.yaw, sy = Math.sin(psi * D); o.spine_bend = lean; const h = nearest(turn, look.side.heads.filter((q) => q > 0));
    const kind = half ? "half" : back ? "back" : walks || v < 14 ? "walk" : "front"; o.x_face_turn = spin(turn, h); o.x_nod = clamp(walks || back ? head : head * Math.sin(clamp(turn, 45, 90) * D), -28, 28); o.x_shrink = 0.12 * smooth(Math.abs(lean), 6, 40); o.head_roll = clamp(lean * sy * 0.35 + roll, -40, 40); if (!back) say(kind, look.side.heads.indexOf(h), h === 90 ? F : undefined);
    for (const k of ["l", "r"] as const) {
      const n = (k === near) !== Boolean(back), a = armSeen(psi, get(`arm_${k}_upper`) - lean * 0.5, get(`x_arm_${k}_out`) + (half ? 0 : F.away), get(`arm_${k}_lower`), get(`arm_${k}_twist`) + (walks || back ? (back ? 4 : 24) : 0), get(`wrist_${k}_bend`), n, half ? [0.3, 0.42] : [0.4, 0.5], half ? 55 : 50);
      const rest = (n ? 1 : -1) * F.hang, rise0 = ((((a.upper - rest + 180) % 360) + 360) % 360) - 180; // how far the arm is from where it hangs in the drawing: the sleeve has a picture for each part of the way
      o[`arm_${k}_upper`] = rest + rise0; o[`arm_${k}_lower`] = a.lower - a.upper; const slot = (v: number, list: readonly number[]): number => list.reduce((p, q, i) => (Math.abs(q - v) < Math.abs(list[p]! - v) ? i : p), 0); if (!half) { o[`x_${kind}_sleeve_${k}`] = slot(rise0 * (n ? 1 : -1), F.sleeves); const bend = o[`arm_${k}_lower`]! * (n ? 1 : -1); o[`x_${kind}_elbow_${k}`] = slot(bend, F.elbows); } o[`wrist_${k}_bend`] = a.hand - a.lower; o[`x_arm_${k}_len`] = a.upperLen; o[`x_fore_${k}_len`] = a.lowerLen;
      const up = Math.abs(((a.upper + 540) % 360) - 180); o[`x_rise_${k}`] = 5 * smooth(up, 70, 140) - F.drop * (1 - smooth(up, 8, 50)); const w = handOf(c, k, f.skill, F.hands), g = (((a.lower + 540) % 360) - 180) * (n ? 1 : -1); const palm = w === "open" ? g > -40 && g < 155 : g > 5 && g < 155; o[`x_${kind}_hand_${k}`] = half ? F.hands.indexOf(w) : F.hands.indexOf(w) * 2 + (palm ? 1 : 0);
    }
    if (walks) { // each leg goes through the joints that the camera sees
      const s = strides(stage.camera, body, f, stage.going), U = F.stride, sway = stage.sway * U; for (const k of ["l", "r"] as const) { const p = s[k], q = s[k === "l" ? "r" : "l"]; o[`x_knee_${k}_x`] = p.knee.x * U * side - sway * 0.55; o[`x_knee_${k}_y`] = p.knee.y * U; o[`x_knee_${k}_size`] = p.knee.scale; o[`x_foot_${k}_x`] = p.ankle.x * U * side - sway; o[`x_foot_${k}_y`] = p.ankle.y * U; o[`x_foot_${k}_size`] = p.ankle.scale; o[`x_foot_${k}_low`] = Math.max(p.heel, p.toe) * U; o[`x_foot_${k}_heel`] = Math.min(p.heel * U - 34, 8); o[`x_shoe_${k}`] = back ? (p.pitch < -19 ? 3 : 0) : p.pitch < -24 ? 1 : p.pitch > 15.5 ? 2 : 0; o[`x_leg_${k}_shade`] = smooth(q.ankle.scale - p.ankle.scale, 0, 0.05); if ((k === near) !== Boolean(back)) o.x_near_leg = p.near ? 1 : 0; }
         } else (["l", "r"] as const).forEach((k, i) => { const [h1, kn] = legs[i]!, th = h1 * D, sh = (h1 - kn) * D, [l1, l2] = look.legs; if (half) { const see = (a: number): [number, number] => [Math.atan2(Math.SQRT1_2 * Math.sin(a), Math.cos(a)) / D, Math.hypot(Math.SQRT1_2 * Math.sin(a), Math.cos(a))]; const [a1] = see(th), [a2] = see(sh); o[`leg_${k}_upper`] = a1 + look.knee[0]; o[`leg_${k}_lower`] = a1 - a2 + look.knee[0] - look.knee[1]; o[`ankle_${k}`] = get(`ankle_${k}`) * Math.SQRT1_2; return; } o[`x_leg_${k}_x`] = (l1 * Math.sin(th) + l2 * Math.sin(sh)) * sy; o[`x_leg_${k}_y`] = l1 * Math.cos(th) + l2 * Math.cos(sh) - l1 - l2; o[`x_leg_${k}_bend`] = clamp(kn, 0, 60); });
    o.x_squeeze = half ? 0.9 + 0.1 * Math.min(1, (67.5 - v) / 20) : back ? 0.66 + 0.34 * clamp((v - 135) / 38) : 1; return o;
  }
  o.spine_bend = lean; o.x_squeeze = 0.7 + 0.3 * Math.min(1, (v - 36) / 50) - 0.34 * clamp((v - 90) / 45); const h = look.side.heads.length > 1 && turn > 4 ? turn < 25.5 ? 0 : turn < 67.5 ? 45 : turn < 112.5 ? 90 : 135 : 0; const q = look.side.heads.length > 1 && turn > 4 ? Math.sin(Math.min(turn, 90) * D) : 0;
  o.x_face_turn = h ? spin(turn, h) : 0; o.x_nod = h ? clamp(head * q, -28, 28) : 0; o.head_pitch = head * (1 - q); o.head_roll = h ? clamp(roll - lean * 0.6 * q, -40, 40) : 0; say("side", 0, h ? undefined : look.side); if (look.side.heads.length > 1) say("turned", look.side.heads.indexOf(h), h === 90 ? look.front : undefined);
  const ago = before.eight ? (f.root.x - before.eight.root.x) * side : 0, rise = before.five ? f.root.y - before.five.root.y : 0; o.hair_wind = -clamp(ago * HAIR * 0.35, -10, 34); o.x_hair_lift = clamp(rise * HAIR * 1.4, -30, 30);
  for (const k of ["l", "r"] as const) {
    const e = get(`arm_${k}_lower`) * D, t = get(`arm_${k}_twist`) * D, w = Math.abs(t) > 0.01 * D; const l = w ? Math.max(Math.hypot(Math.cos(e), Math.sin(e) * Math.cos(t)), 0.3) : 1; o[`arm_${k}_upper`] = get(`arm_${k}_upper`); o[`arm_${k}_lower`] = w ? Math.atan2(Math.sin(e) * Math.cos(t), Math.cos(e)) / D : get(`arm_${k}_lower`); o[`x_fore_${k}_len`] = l; o[`wrist_${k}_bend`] = get(`wrist_${k}_bend`);
    const n = handOf(c, k, f.skill, look.side.hands); o[`x_side_hand_${k}`] = Math.max(0, look.side.hands.indexOf(n)); o[`leg_${k}_upper`] = get(`leg_${k}_upper`); o[`leg_${k}_lower`] = get(`leg_${k}_lower`); o[`ankle_${k}`] = get(`ankle_${k}`);
  }
  return o;
}
/** Pixels of a leg for which the lag of the hair was tuned. */
const HAIR = 576;

/** All frames, with what one frame alone does not show: hair that follows, the weight that goes from foot to foot. `camera`: for whoever walks towards the viewer. */
export function drawAll(frames: readonly MotionFrame[], body: Body, look: Look, camera?: Camera): MotionFrame[] {
  const at = (i: number): MotionFrame => frames[Math.max(0, Math.min(frames.length - 1, i))]!; const bell = Array.from({ length: 21 }, (_, j) => Math.exp(-(((j * 2 - 20) / 9) ** 2) / 2)), sum = bell.reduce((a, b) => a + b, 0);
  return frames.map((f, i) => {
    let stage: { camera: Camera; going: number; sway: number } | undefined; const side = (f.channels.body_yaw ?? 90) >= 0 ? 1 : -1, near = side > 0 ? "r" : "l", far = side > 0 ? "l" : "r", turned = Math.abs(f.channels.body_yaw ?? 90) >= 90;
    if (camera && f.root.z !== undefined && seenFrom(f)) { let go = 0; for (let j = -14; j <= 14; j++) go += /walk|stop/.test(at(i + j).skill) ? 1 / 29 : 0; const w = (k: "l" | "r"): number => bell.reduce((a, b, j) => a + (b / sum) * Number(at(i + j * 2 - 20).contact[k]), 0); stage = { camera, going: go * go * (3 - 2 * go), sway: (turned ? w(near) - w(far) : w(far) - w(near)) * 0.032 }; }
    const c = drawn(f, body, look, { eight: at(i - 8), five: at(i - 5) }, stage); return { ...f, channels: c, ...(stage ? { root: { ...f.root, x: f.root.x + side * stage.sway } } : {}) }; // the body goes over the foot that carries it
  });
}
