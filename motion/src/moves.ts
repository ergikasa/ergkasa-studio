/**
 * Movements that are not in the library: somebody (a person or an AI) describes a few key poses as data, the engine does
 * the rest. A pose says where the hands ARE ("on the forehead, on the other side"), not joint angles, so the same move
 * fits every body, seen from the side or turned to the viewer.
 *
 *   key poses -> arms solved for this body -> one flowing curve through them -> checks -> a gesture like any other
 *
 * What can be put right is put right and said (`repairs`): too fast is slowed down, a body out of balance shifts its
 * hips. What cannot is refused with the number of the pose.
 */
import type { Asked } from "./gestures.ts";
import { kneeOf, kneeling, standing } from "./legs.ts";
import { D, clamp } from "./math.ts";
import { Refusal } from "./skills.ts";
import type { Body } from "./types.ts";

/** Places on the body a hand can go to. */
export const SPOTS = ["forehead", "eyes", "mouth", "chin", "ear", "head", "chest", "belly", "hip", "shoulder", "pocket", "knee", "shoe", "floor"] as const;
/** Places down there: only from the side, and only reached by whoever gets down far enough. The knee, the laces of the front foot, the floor before it. */
const LOW: ReadonlySet<string> = new Set(["knee", "shoe", "floor"]);
export type Spot = (typeof SPOTS)[number];
/**
 * Where a hand is. `at`: on the body; `side` moves it along the body, in legs: positive towards its own side, negative
 * across. `reach`: in the air, seen from the shoulder in lengths of the arm: forward, up, to its own side.
 * Absent: it hangs.
 */
export type HandAt = ({ at: Spot; side?: number; up?: number; /** Off the body, in legs. */ off?: number } | { reach: readonly [number, number, number] }) & { /** Wrist bend in degrees. */ wrist?: number; /** Where the elbow points when the body faces the viewer: 0 down, 90 to the side. */ elbow?: number };
export const SHAPES = ["relaxed", "open", "fist", "point"] as const;
export interface KeyPose {
  /** Seconds from the start; the first one is how long the way there takes. Two equal poses in a row are a hold. */
  t: number;
  /** The hand on the viewer's side and the other one. */
  lead?: HandAt; other?: HandAt; hand?: (typeof SHAPES)[number];
  /** Degrees: back forward, head down, head towards the camera, head to a shoulder. */
  lean?: number; nod?: number; turn?: number; tilt?: number;
  /** -1 dropped .. 1 pulled up. */
  shoulders?: number;
  /** Hips down and forward, in legs. */
  crouch?: number; shift?: number;
  /** 0 standing .. 1 down on one knee: the foot on the viewer's side stays, the other one steps back. */
  kneel?: number;
}
export interface Move {
  name: string; /** What was asked for, in words. */ says?: string;
  /** What people write in the braces of a text to have it done, first the usual word: "ties her shoe", "lidh këpucët". */
  calls?: { en: readonly string[]; sq: readonly string[] };
  poses: KeyPose[];
  /** Plays the poses from..to (counted from 0) again so many times. */
  again?: { from: number; to: number; times: number };
  /** Where the eyes go, in seconds from the start; 1 = the way the body would face from the side. Only for a face that has these drawings. */
  glance?: Array<{ t: number; sec: number; to: 1 | -1 }>;
  /** Seconds back to rest. */
  back?: number;
  sitting?: boolean;
  /** Set when a person has looked at it and said yes. */
  approved?: boolean;
}
export interface Made { move: Move; hands: 0 | 1 | 2; in: number; out: number; sec: number; ask: (t: number) => Asked; repairs: string[]; /** Highest speed of each kind, degrees per second. */ fastest: Record<string, number>; /** From when to when a hand is in the pocket: from the pose above it to the pose above it. */ pocket: Array<{ k: "lead" | "other"; from: number; to: number }>; /** Kneels or reaches down: is drawn from the side only and not done over something else. */ low: boolean }

/** The widest a joint goes, and the fastest it should (degrees, degrees per second). */
const RANGE = { up: [-65, 185], el: [0, 152], out: [-40, 130], wr: [-60, 60], lean: [-22, 74], nod: [-28, 32], turn: [0, 90], tilt: [-18, 18] } as const;
const FAST = { arm: 620, lean: 150, nod: 190, turn: 240, tilt: 120, kneel: 1.5 } as const;
/** Hanging arm: from the side (up, el, wr, tw) and turned to the viewer (up, el, wr, tw, out). */
const HANG = [0, 9, 4, 0], HANG_OPEN = [0, 9, 4, 0, 7];

type V3 = [number, number, number];
/** Fritsch-Carlson: a curve through all points that never overshoots them; equal neighbours are a real hold. */
export const flow = (t: readonly number[], v: readonly number[]): ((q: number) => number) => {
  const n = t.length; const d = t.slice(1).map((q, i) => (v[i + 1]! - v[i]!) / (q - t[i]!));
  const m = v.map((_, i) => { if (i === 0 || i === n - 1) return 0; const a = d[i - 1]!, b = d[i]!; if (a * b <= 0) return 0; const h0 = t[i]! - t[i - 1]!, h1 = t[i + 1]! - t[i]!, w1 = 2 * h1 + h0, w2 = h1 + 2 * h0; return (w1 + w2) / (w1 / a + w2 / b); });
  return (q) => { if (n === 1 || q <= t[0]!) return v[0]!; if (q >= t[n - 1]!) return v[n - 1]!; let i = 0; while (q > t[i + 1]!) i++; const h = t[i + 1]! - t[i]!, u = (q - t[i]!) / h, u2 = u * u, u3 = u2 * u; return v[i]! * (2 * u3 - 3 * u2 + 1) + m[i]! * h * (u3 - 2 * u2 + u) + v[i + 1]! * (3 * u2 - 2 * u3) + m[i + 1]! * h * (u3 - u2); };
};
/** Seen from the side: [forward, up] from the hip joint. The head is round, so away from the middle a point lies further back. */
type Stand = Pick<KeyPose, "lean" | "crouch" | "shift" | "kneel">;
const spot = (b: Body, q: Extract<HandAt, { at: Spot }>, w: Stand = {}): [number, number] => {
  if (LOW.has(q.at)) { // seen from the hips, which are somewhere above it, and then from a back that leans
    const h = kneeling(b, w.kneel ?? 0, [0, standing(b)], 0).hip; const hip: [number, number] = [h[0] + (w.shift ?? 0), h[1] - (w.crouch ?? 0)], k = kneeOf(b, hip), sole = b.sole[0]![1]; const p = q.at === "knee" ? [k[0] - 0.045, k[1] + 0.075] : q.at === "shoe" ? [0.125, -sole - 0.035] : [0.4, 0.05];
    const x = p[0]! - hip[0] + (q.off ?? 0), y = p[1]! - hip[1] + (q.up ?? 0), l = (w.lean ?? 0) * D; return [x * Math.cos(l) - y * Math.sin(l), x * Math.sin(l) + y * Math.cos(l)];
  }
  const m = b.mouth!, s = b.arm!.shoulder; const side = q.side ?? 0, off = q.off ?? 0; const round = 0.16 * (1 - Math.sqrt(1 - Math.min(0.95, (side / 0.13) ** 2)));
  const p: Record<Spot, [number, number]> = { forehead: [m[0] - 0.005 - round, m[1] + 0.2], eyes: [m[0] + 0.005 - round, m[1] + 0.1], mouth: [m[0] + 0.02 - round, m[1]], chin: [m[0] + 0.012 - round, m[1] - 0.09], ear: [m[0] - 0.17, m[1] + 0.05], head: [m[0] - 0.15, m[1] + 0.27], chest: [0.12, s[1] * 0.8], belly: [0.125, s[1] * 0.45], hip: [0, 0.13], shoulder: [0.19, s[1] - 0.02], pocket: [0.1, 0.03], knee: [0, 0], shoe: [0, 0], floor: [0, 0] };
  const [x, y] = p[q.at]; return [x + off, y + (q.up ?? 0)];
};
/** Turned to the viewer: [to its own side, up, towards the camera]. */
const spotOpen = (b: Body, q: Extract<HandAt, { at: Spot }>): V3 => {
  const f = b.front!, m = f.mouth, s = f.shoulder; const p: Record<Spot, V3> = { forehead: [0, m + 0.165, 0.14], eyes: [0, m + 0.095, 0.15], mouth: [0, m, 0.15], chin: [0, m - 0.07, 0.13], ear: [0.12, m + 0.05, 0.02], head: [0.03, m + 0.29, 0.02], chest: [0.02, s[1] * 0.8, 0.13], belly: [0.04, s[1] * 0.45, 0.13], hip: [0.17, 0.13, 0.03], pocket: [0.125, 0.03, 0.05], shoulder: [-s[0] + 0.02, s[1], 0.1], knee: [0, 0, 0], shoe: [0, 0, 0], floor: [0, 0, 0] };
  const [x, y, z] = p[q.at]; return [x + (q.side ?? 0), y + (q.up ?? 0), z + (q.off ?? 0)];
};
/** Two bones: the upper arm, and the forearm with the hand, which may be bent at the wrist. `A` and `C` = angles at the shoulder and at the hand, `w` = what the wrist takes off the elbow. */
const bones = (upper: number, fore: number, hand: number, wrist: number, dist: number, what: string, of = ""): { d: number; A: number; C: number; L: number; w: number } => {
  const L = Math.sqrt(fore ** 2 + hand ** 2 + 2 * fore * hand * Math.cos(wrist * D)), w = Math.atan2(hand * Math.sin(wrist * D), fore + hand * Math.cos(wrist * D)), full = upper + L; if (dist > full * 1.04) throw new Refusal("OUT_OF_REACH", `${what}: the hand would have to be ${Math.max(1, 100 * (dist / full - 1)).toFixed(0)}% further than the arm is long${of}`);
  const d = clamp(dist, Math.abs(upper - L) + 0.012, full * 0.992); return { d, L, w, A: Math.acos(clamp((upper ** 2 + d * d - L * L) / (2 * upper * d), -1, 1)), C: Math.acos(clamp((L * L + d * d - upper ** 2) / (2 * L * d), -1, 1)) };
};
const sideArm = (b: Body, q: HandAt | undefined, what: string, w0: Stand = {}, of = ""): number[] => {
  if (!q) return [...HANG]; const a = b.arm!, grip = Math.hypot(...a.grip); let x: number, y: number;
  if ("at" in q) { const p = spot(b, q, w0); x = p[0] - a.shoulder[0]; y = p[1] - a.shoulder[1]; } else { const R = a.upper + a.fore + grip; x = q.reach[0] * R; y = q.reach[1] * R; const z = q.reach[2] * R; if (Math.hypot(x, y, z) > R * 1.04) throw new Refusal("OUT_OF_REACH", `${what}: the hand is further than the arm is long`); }
  const wrist = q.wrist ?? ("at" in q && q.at === "forehead" ? 52 : 0); const { A, C, w } = bones(a.upper, a.fore, grip, wrist + Math.atan2(a.grip[0], -a.grip[1]) / D, Math.hypot(x, y), what, of); // from the side a straight hand would hide the whole face
  let base = Math.atan2(x, -y) / D; if (base < -90) base += 360; const flat = [base - A / D, (A + C - w) / D, wrist, 0]; if (flat[0]! >= -50 && flat[1]! <= 148) return flat;
  // too close to bend to in the plane of the picture: the forearm comes in front of the body and looks shorter
  const dist = Math.hypot(x, y); for (const tw of [25, 45, 60, 72]) for (let el = 40, was = 9; el <= 148; el += 0.25) { const e1 = Math.atan2(Math.sin(el * D) * Math.cos(tw * D), Math.cos(el * D)), k = Math.hypot(Math.cos(el * D), Math.sin(el * D) * Math.cos(tw * D)) * a.fore, h = e1 + wrist * D + Math.atan2(a.grip[0], -a.grip[1]); const px = k * Math.sin(e1) + grip * Math.sin(h), py = a.upper + k * Math.cos(e1) + grip * Math.cos(h), gap = Math.hypot(px, py) - dist; if (gap <= 0 && was > 0) { const up = base - Math.atan2(px, py) / D; if (up >= -50) return [up, el, wrist, tw]; } was = gap; }
  return flat;
};
const openArm = (b: Body, q: HandAt | undefined, near: boolean, what: string): number[] => {
  if (!q) return [...HANG_OPEN]; const f = b.front!, R = f.upper + f.fore + f.hand; const k = near ? -1 : 1; // near = the left of the picture
  let p: V3; if ("at" in q) { const s = spotOpen(b, q); p = [s[0] - f.shoulder[0], s[1] - f.shoulder[1], s[2]]; } else p = [q.reach[2] * R, q.reach[1] * R, q.reach[0] * R];
  const dist = Math.hypot(...p); const { d, A, C, L, w: bent } = bones(f.upper, f.fore, f.hand, q.wrist ?? 0, dist, what); const a = p.map((v) => v / Math.max(dist, 1e-6)) as V3;
  const g = (q.elbow ?? 35) * D; let e: V3 = [Math.sin(g), -Math.cos(g), -0.35]; const dot = e[0] * a[0] + e[1] * a[1] + e[2] * a[2]; e = [e[0] - dot * a[0], e[1] - dot * a[1], e[2] - dot * a[2]]; const n = Math.hypot(...e); e = e.map((v) => v / n) as V3;
  const up = a.map((v, i) => v * Math.cos(A) + e[i]! * Math.sin(A)) as V3, lo = a.map((v, i) => (v * d - up[i]! * f.upper) / L) as V3;
  // from the picture into the body, which is turned a little away from it: forward, out, down
  const s = Math.sin(f.yaw * D), c = Math.cos(f.yaw * D); const inBody = (v: V3): V3 => { const x = k * v[0]; return [s * x + c * v[2], k * (c * x - s * v[2]), -v[1]]; }; const U = inBody(up), F = inBody(lo);
  const out = Math.asin(clamp(U[1], -1, 1)), fwd = Math.atan2(U[0], U[2]), el = A + C; const w = F.map((v, i) => (v - Math.cos(el) * U[i]!) / Math.max(Math.sin(el), 1e-6)) as V3; const P: V3 = [Math.cos(fwd), 0, -Math.sin(fwd)], M: V3 = [Math.sin(fwd) * Math.sin(out), -Math.cos(out), Math.cos(fwd) * Math.sin(out)];
  return [fwd / D, (el - bent) / D, q.wrist ?? 0, Math.atan2(w[0] * M[0] + w[1] * M[1] + w[2] * M[2], w[0] * P[0] + w[2] * P[2]) / D, out / D];
};
const near360 = (v: number, to: number): number => v + 360 * Math.round((to - v) / 360);
const between = (a: HandAt | undefined, b: HandAt | undefined, u: number): HandAt | undefined => {
  if (!a || !b || !("at" in a) || !("at" in b) || a.at !== b.at) return undefined; const m = (k: "side" | "up" | "off" | "wrist"): number => (a[k] ?? 0) + ((b[k] ?? 0) - (a[k] ?? 0)) * u; return { at: a.at, side: m("side"), up: m("up"), off: m("off"), ...(a.wrist === undefined && b.wrist === undefined ? {} : { wrist: m("wrist") }), elbow: (a.elbow ?? 35) + ((b.elbow ?? 35) - (a.elbow ?? 35)) * u };
};
const NUM = { lean: RANGE.lean, nod: RANGE.nod, turn: RANGE.turn, tilt: RANGE.tilt, shoulders: [-1, 1], crouch: [0, 0.25], shift: [-0.15, 0.15], kneel: [0, 1] } as const;
type Num = keyof typeof NUM;

/** Is this a move at all? For data that comes from outside. Says everything that is wrong at the first problem. */
export const readMove = (x: unknown): Move => {
  const no = (m: string): never => { throw new Refusal("BAD_VALUE", m); }; const m = x as Move; const num = (v: unknown, lo: number, hi: number, n: string): void => { if (typeof v !== "number" || !Number.isFinite(v) || v < lo || v > hi) no(`${n} must be a number from ${lo} to ${hi}, not ${String(v)}`); };
  if (!m || typeof m !== "object" || typeof m.name !== "string" || !/^[a-z][a-z0-9_]{1,40}$/.test(m.name)) return no("a move needs a name like wipe_forehead"); if (!Array.isArray(m.poses) || m.poses.length < 1 || m.poses.length > 12) return no("a move needs 1 to 12 poses");
  const keys = new Set(["t", "lead", "other", "hand", ...Object.keys(NUM)]), hk = new Set(["at", "side", "up", "off", "reach", "wrist", "elbow"]);
  m.poses.forEach((p, i) => {
    const w = `pose ${i + 1}`; num(p?.t, 0.1, 60, `${w}: t`); if (i && p.t - m.poses[i - 1]!.t < 0.05) no(`${w}: comes less than 0.05 s after the one before`); for (const k of Object.keys(p)) if (!keys.has(k)) no(`${w}: "${k}" is not known`);
    for (const k of Object.keys(NUM) as Num[]) if (p[k] !== undefined) num(p[k], NUM[k][0], NUM[k][1], `${w}: ${k}`); if (p.hand !== undefined && !SHAPES.includes(p.hand)) no(`${w}: hand must be one of ${SHAPES.join(", ")}`);
    for (const k of ["lead", "other"] as const) { const h = p[k] as Record<string, unknown> | undefined; if (h === undefined) continue; for (const q of Object.keys(h)) if (!hk.has(q)) no(`${w}: ${k}.${q} is not known`); if (("at" in h) === ("reach" in h)) no(`${w}: ${k} needs either "at" or "reach"`); if ("at" in h && !SPOTS.includes(h.at as Spot)) no(`${w}: ${k}.at must be one of ${SPOTS.join(", ")}`); if ("reach" in h) { if (!Array.isArray(h.reach) || h.reach.length !== 3) no(`${w}: ${k}.reach needs forward, up, side`); (h.reach as unknown[]).forEach((v) => num(v, -1.05, 1.05, `${w}: ${k}.reach`)); } for (const [q, r] of [["side", 0.3], ["up", 0.4], ["off", 0.5], ["wrist", 60], ["elbow", 120]] as const) if (h[q] !== undefined) num(h[q], -r, r, `${w}: ${k}.${q}`); }
  });
  if (m.calls !== undefined) for (const k of ["en", "sq"] as const) { const c = m.calls?.[k]; if (!Array.isArray(c) || !c.length || c.some((w) => typeof w !== "string" || !/^[^,{}()[\]\n]{2,40}$/.test(w))) no(`calls.${k} needs at least one short text without brackets or commas`); }
  if (m.sitting && m.poses.some((p) => p.kneel)) no("nobody kneels while sitting");
  if (m.glance !== undefined) { if (!Array.isArray(m.glance)) no("glance must be a list"); m.glance.forEach((g, i) => { num(g?.t, 0, 60, `glance ${i + 1}: t`); num(g.sec, 0.1, 10, `glance ${i + 1}: sec`); if (g.to !== 1 && g.to !== -1) no(`glance ${i + 1}: to must be 1 or -1`); }); }
  if (m.back !== undefined) num(m.back, 0.2, 5, "back"); if (m.again) { num(m.again.from, 0, m.poses.length - 1, "again.from"); num(m.again.to, m.again.from + 1, m.poses.length - 1, "again.to"); num(m.again.times, 1, 20, "again.times"); } return m;
};

/** Makes a move for one body. Throws a Refusal when this body cannot do it. */
export const makeMove = (x: Move, body: Body): Made => {
  const move = readMove(x); if (!body.arm) throw new Refusal("NEEDS_ARMS", `${move.name}: this body has no arm measures`); if (!body.mouth) throw new Refusal("NEEDS_HEAD", `${move.name}: this body does not say where the mouth is`);
  let P = move.poses.map((p) => ({ ...p })); const repairs: string[] = [];
  if (move.again) { const { from, to, times } = move.again; const part = P.slice(from + 1, to + 1), len = P[to]!.t - P[from]!.t; if (part.length < 2) throw new Refusal("BAD_VALUE", `${move.name}: "again" needs at least three poses, the last like the first`); const tail = P.slice(to + 1); P = P.slice(0, to + 1); for (let i = 1; i <= times; i++) P.push(...part.map((p) => ({ ...p, t: p.t + len * i }))); P.push(...tail.map((p) => ({ ...p, t: p.t + len * times }))); }
  const uses = (k: "lead" | "other"): boolean => P.some((p) => p[k]); const hands = (Number(uses("lead")) + Number(uses("other"))) as 0 | 1 | 2; const sides = (["lead", "other"] as const).filter(uses);
  const low = P.some((p) => (p.kneel ?? 0) > 0 || (["lead", "other"] as const).some((k) => { const h = p[k]; return !!h && "at" in h && LOW.has(h.at); }));
  const at = (i: number): string => `${move.name}, pose ${(move.again && i > move.again.to ? "after a repeat, " : "") + (i + 1)}`;
  // a hand that slides along the body stays on it: extra points in between
  const Q: Array<KeyPose & { key: number }> = []; P.forEach((p, i) => { const b = P[i - 1]; if (b) for (const h of [0.25, 0.42, 0.58, 0.75]) { const u = h * h * (3 - 2 * h); const l = between(b.lead, p.lead, u), o = between(b.other, p.other, u); if ((l || !uses("lead")) && (o || !uses("other")) && hands) { const n = Object.fromEntries((Object.keys(NUM) as Num[]).map((k) => [k, (b[k] ?? 0) + ((p[k] ?? 0) - (b[k] ?? 0)) * u])); Q.push({ t: b.t + (p.t - b.t) * h, ...n, ...(l ? { lead: l } : {}), ...(o ? { other: o } : {}), hand: u < 0.5 ? b.hand : p.hand, key: i } as KeyPose & { key: number }); } } Q.push({ ...p, key: i }); });
  const arms = Object.fromEntries(sides.map((k) => { const s = Q.map((p) => sideArm(body, p[k], at(p.key), p, ` (${k} hand)`)), o = body.front && !low ? Q.map((p) => openArm(body, p[k], k === "lead", at(p.key))) : null; if (o) for (let i = 1; i < o.length; i++) { o[i]![0] = near360(o[i]![0]!, o[i - 1]![0]!); o[i]![3] = near360(o[i]![3]!, o[i - 1]![3]!); }
    // a hanging arm has no opinion on the twist: it takes the one of its neighbour
    if (o) Q.forEach((p, i) => { if (!p[k]) { const j = Q.findIndex((q, n) => n > i && q[k]); const from = j >= 0 && (i === 0 || Q[i - 1]![k] === undefined) ? j : i - 1; if (from >= 0) o[i]![3] = o[from]![3]!; } }); return [k, { s, o }]; }));
  for (const k of sides) Q.forEach((p, i) => { const v = arms[k]!.s[i]!; for (const [j, n] of [[0, "up"], [1, "el"]] as const) { const [lo, hi] = RANGE[n]; if (v[j]! < lo - 1 || v[j]! > hi + 1) throw new Refusal("OUT_OF_REACH", `${at(p.key)}: the ${n === "up" ? "shoulder" : "elbow"} would have to bend to ${v[j]!.toFixed(0)} degrees (${lo} to ${hi} is possible)${v[j]! < lo && n === "up" ? "; the place is too close to the shoulder" : ""} (${k} hand)`); } });
  const num = (k: Num): number[] => Q.map((p) => p[k] ?? 0); const N = Object.fromEntries((Object.keys(NUM) as Num[]).map((k) => [k, num(k)])) as Record<Num, number[]>;
  // balance: the weight over the feet, measured from the side; the hips give way
  const a = body.arm, foot = [body.sole[0]![0] + 0.02, body.sole[1]![0] + 0.03] as const; let gave = 0;
  if (!move.sitting) Q.forEach((p, i) => {
    if (N.kneel[i]! > 0.25) return; // three points on the floor, a long way apart
    const q = N.lean[i]! * D, sx = a.shoulder[0] * Math.cos(q) + a.shoulder[1] * Math.sin(q); let m = 0.08 * sx * 1.35 + 0.43 * sx * 0.5; for (const k of ["lead", "other"] as const) { const v = arms[k]?.s[i] ?? HANG; const u = v[0]! * D - q, e = u + v[1]! * D; m += 0.05 * (sx + (a.upper * Math.sin(u) + a.fore * Math.sin(e)) * 0.7); }
    const c = m + N.shift[i]! * 0.8; const want = c > foot[1] ? foot[1] - c : c < foot[0] ? foot[0] - c : 0; if (want) { N.shift[i] = clamp(N.shift[i]! + want / 0.8, -0.2, 0.2); gave = Math.max(gave, Math.abs(want)); if (Math.abs(m + N.shift[i]! * 0.8 - clamp(m + N.shift[i]! * 0.8, foot[0], foot[1])) > 0.01) throw new Refusal("NOT_REACHED", `${at(p.key)}: the body would fall over`); }
  });
  if (gave) repairs.push(`balance: the hips move up to ${gave.toFixed(2)} legs against the lean`);
  if (gave && low) for (const k of sides) Q.forEach((p, i) => { arms[k]!.s[i] = sideArm(body, p[k], at(p.key), { ...p, shift: N.shift[i]! }); }); // the hips have moved, the shoe has not
  // speed: every stretch gets the time its fastest joint needs
  const T = Q.map((p) => p.t); const T0 = T.at(-1)!; const lines = (): Array<[string, number, (q: number) => number]> => [...sides.flatMap((k) => [...[0, 1].map((j) => [`${k} arm`, FAST.arm, flow(T, arms[k]!.s.map((v) => v[j]!))] as [string, number, (q: number) => number]), ...(arms[k]!.o ? [0, 1, 4].map((j) => [`${k} arm`, FAST.arm, flow(T, arms[k]!.o!.map((v) => v[j]!))] as [string, number, (q: number) => number]) : [])]), ...(["lean", "nod", "turn", "tilt", "kneel"] as const).map((k) => [k, FAST[k], flow(T, N[k])] as [string, number, (q: number) => number])];
  let first = 1; for (const k of sides) for (const [j, h] of [[0, 0], [1, 9]] as const) first = Math.max(first, (Math.abs(arms[k]!.s[0]![j]! - h) * 1.875) / T[0]! / FAST.arm); for (const k of ["lean", "nod", "turn", "kneel"] as const) first = Math.max(first, (Math.abs(N[k][0]!) * 1.875) / T[0]! / FAST[k]); if (first > 1) { const by = T[0]! * (first - 1); T.forEach((_, i) => { T[i]! += by; }); }
  const peak = (f: (q: number) => number, x0: number, x1: number): number => { let m = 0; const n = Math.max(8, Math.ceil((x1 - x0) * 120)); for (let i = 0; i < n; i++) m = Math.max(m, Math.abs(f(x0 + ((x1 - x0) * (i + 1)) / n) - f(x0 + ((x1 - x0) * i) / n)) / ((x1 - x0) / n)); return m; };
  const fastest: Record<string, number> = {}; for (let pass = 0; pass < 6; pass++) { const L = lines(); let slow = false; for (const k of Object.keys(fastest)) delete fastest[k]; for (let i = 1; i < T.length; i++) { let over = 1; for (const [n, lim, f] of L) { const v = peak(f, T[i - 1]!, T[i]!); fastest[n] = Math.max(fastest[n] ?? 0, n === "kneel" ? Math.round(v * 100) / 100 : Math.round(v)); over = Math.max(over, v / lim); } if (over > 1.005) { const by = (T[i]! - T[i - 1]!) * (over * 1.02 - 1); for (let j = i; j < T.length; j++) T[j]! += by; slow = true; } } if (!slow) break; }
  if (T.at(-1)! > T0 + 0.02) repairs.push(`speed: ${T0.toFixed(2)} s became ${T.at(-1)!.toFixed(2)} s, a joint was faster than a person`);
  const c = (v: number[]) => flow(T, v); const F = Object.fromEntries((Object.keys(NUM) as Num[]).map((k) => [k, c(N[k])])) as Record<Num, (t: number) => number>;
  const side = Object.fromEntries(sides.map((k) => [k, { s: [0, 1, 2, 3].map((j) => c(arms[k]!.s.map((v) => v[j]!))), o: arms[k]!.o ? [0, 1, 2, 3, 4].map((j) => c(arms[k]!.o!.map((v) => v[j]! - (j === 4 ? body.front!.away ?? 0 : 0)))) : null }]));
  const shape = (n: string) => c(Q.map((p) => (p.hand === n ? 1 : 0))), curl = shape("fist"), spread = shape("open"), index = shape("point");
  // the hand does not go through the head on its way: only from the side, where it would be seen
  const m = body.mouth, o: [number, number] = [m[0] - 0.14, m[1] + 0.11]; for (const k of sides) for (let t = T[0]!; t <= T.at(-1)!; t += 0.02) { const i = T.findIndex((q) => q >= t - 1e-9); const on = (p?: KeyPose): boolean => { const h = p?.[k]; return !!h && "at" in h && !["chest", "belly", "hip", "shoulder", "pocket", "knee", "shoe", "floor"].includes(h.at); }; if (on(Q[i]) || on(Q[i - 1])) continue; const [u, e] = side[k]!.s.map((f) => f(t)); const g = Math.hypot(...a.grip), hx = a.shoulder[0] + a.upper * Math.sin(u! * D) + (a.fore + g) * Math.sin((u! + e!) * D), hy = a.shoulder[1] - a.upper * Math.cos(u! * D) - (a.fore + g) * Math.cos((u! + e!) * D); if (Math.hypot(hx - o[0], hy - o[1]) < 0.09) throw new Refusal("NOT_REACHED", `${at(Q[i]!.key)}: the hand would go through the head on its way there; add a pose in front of the face`); }
  // a hand goes into a pocket from above and comes out above it: there it can be hidden and shown without a jump
  const pocket: Made["pocket"] = []; for (const k of sides) { const inside = (p?: KeyPose): boolean => { const h = p?.[k]; return !!h && "at" in h && h.at === "pocket"; }; for (let i = 0; i < Q.length; i++) if (inside(Q[i]) && !inside(Q[i - 1])) { let j = i; while (inside(Q[j + 1])) j++; for (const e of [i, j]) if (((Q[e]![k] as { up?: number }).up ?? 0) < 0.2) throw new Refusal("BAD_VALUE", `${at(Q[e]!.key)}: a hand goes in and out of a pocket from above it ("up" at least 0.2)`); pocket.push({ k, from: T[i]!, to: T[j]! }); } }
  const rise = N.kneel.at(-1)! * 1.3, out = Math.max(move.back ?? 0.5, rise); if (rise > (move.back ?? 0.5) + 0.02) repairs.push(`speed: getting up at the end takes ${out.toFixed(2)} s`); const get = (k: "lead" | "other", w: "s" | "o", t: number): number[] | null => side[k]?.[w]?.map((f) => f(t)) ?? null;
  return { move, hands, in: T[0]!, out, sec: T.at(-1)! + out, repairs, fastest, pocket, low, ask: (t) => ({ ...(pocket.length ? { inside: (["lead", "other"] as const).map((k) => pocket.some((q) => q.k === k && t >= q.from && t <= q.to)) as [boolean, boolean] } : {}), lead: get("lead", "s", t), other: get("other", "s", t), ...(body.front ? { open: [get("lead", "o", t), get("other", "o", t)] as [number[] | null, number[] | null] } : {}), spine: F.lean(t), head: F.nod(t), turn: F.turn(t), roll: F.tilt(t), shrug: F.shoulders(t), dip: F.crouch(t), sway: F.shift(t), ...(low ? { kneel: clamp(F.kneel(t)) } : {}), curl: curl(t), spread: spread(t), index: index(t) }) };
};

/** The same move with its last pose held for some seconds more: a thing taken out stays up while somebody speaks. */
export const holding = (move: Move, sec: number, name = move.name): Move => { const l = move.poses.at(-1)!; return { ...move, name, poses: sec > 0.05 ? [...move.poses, { ...l, t: l.t + sec }] : move.poses }; };
