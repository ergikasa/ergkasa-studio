/**
 * The body, its feet, its hands and the things they touch, solved together and for the whole action at once.
 *
 * Nothing in here knows what the action is. It gets, for every moment, what has to hold (this hand is on that handle, the
 * head of the tool is at this place, that foot stands) and looks for the calmest movement of a body with weight that does
 * it: joints stay in their range, the weight stays over the feet also while it is moving, and because it sees the whole
 * action, the hips start before the hand has to be there.
 *
 * Lengths in legs, angles in radians, y up, x forward. One frame is `H.n` numbers.
 */
import type { Body } from "../types.ts";

export type P2 = readonly [number, number];
export const FPS = 30;
const G = 10.9; // of gravity, in legs per second squared
export const turnBy = (p: P2, a: number): [number, number] => [p[0] * Math.cos(a) - p[1] * Math.sin(a), p[0] * Math.sin(a) + p[1] * Math.cos(a)];
/** A point that belongs to a thing (`of` = its number), to the world (`of` = -1) or to the trunk of the person (`of` = -2: from the hips, forward and up), with the direction of what is there. */
export interface Spot { of: number; at: P2; dir?: number }
export interface Pin { spot: Spot; /** Where it has to be. */ to: Spot; w: number; /** Sideways, when that matters less than the height. */ wx?: number; /** Also in this direction (`spot.dir` along `to.dir` + `turn`). */ along?: number; turn?: number }
export interface FootAsk { /** "kneel": the tip of the foot stays, the knee goes to the ground (`k`: how strictly, 0..1). "heel" and "ball": the foot rolls over that point. "path": it is in the air, on its way. */ kind: "stand" | "heel" | "ball" | "on" | "free" | "path" | "kneel"; x: number; y?: number; /** Its angle, and how strictly. */ a?: number; k?: number; /** For "on": what the sole presses. */ spot?: Spot; /** For "free": how high it should be, at least. */ up?: number }
export interface Moment {
  /** Where the hands are: near hand, far hand. null = it hangs. */ hands: [Spot | null, Spot | null];
  /** Weight of the grip: grows while the hand arrives. */ grip: [number, number];
  feet: [FootAsk, FootAsk]; pins: Pin[]; /** What must not go into the floor. */ clear?: Spot[]; /** Things nobody holds: they stay where they are. */ still: Array<readonly [number, number, number] | null>;
  /** How much each thing weighs in the hands, as a share of the body. */ load: number[];
  /** What the work pushes back with, as a share of the body's weight, and how high. */ push: P2; high: number;
  /** 1 = calm; small = the movement may be sudden here. */ calm: number; /** How far the back likes to lean now. */ lean: number; /** How deep the knees like to bend now, in legs. */ sink: number;
  /** Sitting and kneeling: where the hips are, how much the legs are let off carrying (0..1), whether the seat carries, and how much the hands lie on the lap. */ hips?: { x: number; y: number; w: number; wx: number }; sit?: number; seat?: boolean; lap?: number; /** A thing is at the head: the trunk stays upright, the hand may come close. */ own?: boolean;
  /** Things that nobody holds are elsewhere from this moment on, because the person has turned. */ jump?: ReadonlySet<number>;
  /** While walking: where the hips like to be, how far the near arm is in front (-1..1), and how much of a walk it is (0..1). */ walk?: { hips: number; high: number; swing: number; pace: number };
}
export interface Solved { q: Float64Array; n: number; frames: number; cost: number; /** Largest miss of anything that had to hold, in legs. */ miss: number; at: number }

const HX = 0, HY = 1, LEAN = 2, FOOT = 3, HAND = 9, THING = 15;
export const layout = (things: number) => ({ n: THING + 3 * things, HX, HY, LEAN, FOOT, HAND, THING });
export interface Joints { shoulder: [number, number]; elbow: [number, number]; wrist: [number, number]; up: number; el: number; fore: number; stretch: number }
/** Two bones to the wrist; the elbow points back and down. */
export function arm(b: Body, hip: P2, lean: number, hand: P2, phi: number, far: boolean): Joints {
  const a = b.arm!, s = a.shoulder, sx = s[0] + (far ? 0.0135 : 0), sy = s[1] + (far ? 0.004 : 0); const S: [number, number] = [hip[0] + sx * Math.cos(lean) + sy * Math.sin(lean), hip[1] - sx * Math.sin(lean) + sy * Math.cos(lean)];
  const g = turnBy(a.grip, phi), W: [number, number] = [hand[0] - g[0], hand[1] - g[1]]; const dx = W[0] - S[0], dy = W[1] - S[1], full = a.upper + a.fore, raw = Math.hypot(dx, dy), d = Math.min(Math.max(raw, Math.abs(a.upper - a.fore) + 0.03), full * 0.9985);
  const A = Math.acos(Math.min(1, Math.max(-1, (a.upper ** 2 + d * d - a.fore ** 2) / (2 * a.upper * d)))), C = Math.acos(Math.min(1, Math.max(-1, (a.fore ** 2 + d * d - a.upper ** 2) / (2 * a.fore * d)))); const base = Math.atan2(dx, -dy), up = base - A, el = A + C;
  return { shoulder: S, elbow: [S[0] + a.upper * Math.sin(up), S[1] - a.upper * Math.cos(up)], wrist: W, up, el, fore: up + el, stretch: raw / full };
}
const near = (v: number): number => v - 2 * Math.PI * Math.round(v / (2 * Math.PI));
const over = (v: number, lo: number, hi: number): number => (v < lo ? v - lo : v > hi ? v - hi : 0);
export const where = (q: Float64Array, o: number, s: Spot): [number, number] => { if (s.of === -1) return [s.at[0], s.at[1]]; if (s.of === -2) { const r = turnBy(s.at, -q[o + LEAN]!); return [q[o]! + r[0], q[o + 1]! + r[1]]; } const k = o + THING + 3 * s.of, r = turnBy(s.at, q[k + 2]!); return [q[k]! + r[0], q[k + 1]! + r[1]]; };
const heading = (q: Float64Array, o: number, s: Spot): number => (s.dir ?? 0) + (s.of === -1 ? 0 : s.of === -2 ? -q[o + LEAN]! : q[o + THING + 3 * s.of + 2]!);

/** How far the knee is from the ground when it carries, and the hips from what one sits on. */
export const KNEE = 0.075, SEAT = 0.115;
export const knee = (b: Body, hip: P2, foot: P2): [number, number] => { const dx = foot[0] - hip[0], dy = hip[1] - foot[1], d = Math.min(Math.max(Math.hypot(dx, dy), Math.abs(b.thigh - b.shin) + 1e-3), 0.9995 * (b.thigh + b.shin)); const w = Math.atan2(dx, dy) + Math.acos(Math.min(1, Math.max(-1, (b.thigh ** 2 + d * d - b.shin ** 2) / (2 * b.thigh * d)))); return [hip[0] + b.thigh * Math.sin(w), hip[1] - b.thigh * Math.cos(w)]; };

export const HARD = 260;
/** At the beginning of the search the contacts pull softly, so that the body finds its way to them. */
let pull = 1;
/** What one moment alone asks for. Returns how many numbers it wrote; `hold` marks those that are not a matter of taste. */
function asks(b: Body, m: Moment, q: Float64Array, o: number, r: Float64Array): number {
  let k = 0; const sit = m.sit ?? 0; const hx = q[o]!, hy = q[o + 1]!, lean = q[o + 2]!; const things = m.still.length;
  for (let f = 0; f < 2; f++) {
    const i = o + FOOT + 3 * f, x = q[i]!, y = q[i + 1]!, a = q[i + 2]!, ask = m.feet[f]!; const ground = -Math.min(...b.sole.map((s) => s[1])), ball = b.sole[1]!;
    if (ask.kind === "stand") { r[k++] = (x - ask.x) * HARD * pull; r[k++] = (y - ground) * HARD * pull; r[k++] = a * 60; }
    else if (ask.kind === "ball") { const toe = b.sole[2]!, p = turnBy(toe, a); /* the shoe is drawn stiff: with the heel up it stands on its tip */ r[k++] = (x + p[0] - ask.x - toe[0]) * HARD * pull; r[k++] = (y + p[1] - toe[1] - ground) * HARD * pull; r[k++] = (a - (ask.a ?? 0)) * (ask.k ?? 1.6) + over(a, -0.75, 0) * 60; }
    else if (ask.kind === "heel") { const heel = b.sole[0]!, p = turnBy(heel, a); r[k++] = (x + p[0] - ask.x - heel[0]) * HARD * pull; r[k++] = (y + p[1] - heel[1] - ground) * HARD * pull; r[k++] = (a - ask.a!) * 42; }
    else if (ask.kind === "kneel") { const toe = b.sole[2]!, p = turnBy(toe, a), w = ask.k ?? 1; r[k++] = (x + p[0] - ask.x - toe[0]) * HARD * pull; r[k++] = (y + p[1] - toe[1] - ground) * HARD * pull; r[k++] = (a + 0.35 + 0.8 * w) * 3 + over(a, -1.35, 0) * 60; const n = knee(b, [hx, hy], [x, y])[1] - KNEE; r[k++] = (w >= 1 ? n : Math.min(0, n)) * HARD * pull; r[k++] = w < 1 ? n * 9 * w * w : 0; }
    else if (ask.kind === "path") { r[k++] = (x - ask.x) * 70; r[k++] = (y - ask.y!) * 70; r[k++] = (a - ask.a!) * 25; }
    else if (ask.kind === "on") { const p = turnBy([ball[0] - 0.03, ball[1]], a), w = where(q, o, ask.spot!); r[k++] = (x + p[0] - w[0]) * HARD * pull; r[k++] = (y + p[1] - w[1]) * HARD * pull; r[k++] = (a + 0.12) * 4; }
    else { let low = 9; for (const s of b.sole) low = Math.min(low, y + turnBy(s, a)[1]); r[k++] = (x - ask.x) * 0.6; r[k++] = Math.min(0, low - (ask.up ?? 0)) * 90; r[k++] = (a + 0.1) * 1.4; }
    const d = Math.hypot(x - hx, y - hy); r[k++] = Math.max(0, d - 0.9965) * 420; r[k++] = ask.kind === "path" || (m.walk && ask.a !== undefined && ask.a < 0) ? 0 : (d - 0.988 + (ask.kind === "ball" ? 0.012 : 0) + m.sink * (ask.kind === "on" ? 0 : 1)) * 5 * (1 - sit); r[k++] = Math.min(0, d - 0.55 + 0.27 * sit) * 60;
  }
  if (m.hips) { r[k++] = (hx - m.hips.x) * m.hips.wx * (m.hips.wx >= 50 ? pull : 1); r[k++] = (hy - m.hips.y) * m.hips.w * (m.hips.w >= 50 ? pull : 1); }
  r[k++] = m.walk ? (hx - m.walk.hips) * 2.5 * m.walk.pace : 0; r[k++] = m.walk ? (hy - m.walk.high) * 45 * m.walk.pace : 0; r[k++] = (lean - m.lean) * (m.own ? 9 : m.walk ? 1.5 + 2.5 * m.walk.pace : 1.5); r[k++] = over(lean, -0.25, 1.12) * 60;
  const rest = b.arm!.upper + b.arm!.fore;
  for (let h = 0; h < 2; h++) {
    const i = o + HAND + 3 * h, x = q[i]!, y = q[i + 1]!, phi = q[i + 2]!; const J = arm(b, [hx, hy], lean, [x, y], phi, h === 1); const spot = m.hands[h], w = m.grip[h]!;
    if (spot && w > 0) { const p = where(q, o, spot); r[k++] = (x - p[0]) * HARD * pull * w; r[k++] = (y - p[1]) * HARD * pull * w; r[k++] = spot.dir === undefined ? 0 : Math.sin(phi - heading(q, o, spot)) * (m.own ? 0.4 : 1.1) * Math.min(1, w); } else { r[k++] = 0; r[k++] = 0; r[k++] = 0; }
    const lazy = spot ? 1 - Math.min(1, w) : 1; const W = m.walk?.pace ?? 0, sw = (h === 0 ? 1 : -1) * (m.walk?.swing ?? 0); /* the arms swing against the legs, less with something in the hand */ const psi = (0.42 * sw - 0.03) * (0.4 + 0.6 * lazy) + 0.22 * (1 - lazy), full = (rest + 0.13) * (0.972 - 0.022 * Math.max(0, sw) - 0.1 * (1 - lazy)); const hx1 = (J.shoulder[0] + 0.1 + 0.02 * h) * (1 - W) + (J.shoulder[0] + 0.03 + full * Math.sin(psi)) * W, hy1 = (J.shoulder[1] - rest * 0.965 - 0.13) * (1 - W) + (J.shoulder[1] - full * Math.cos(psi)) * W; const lap = m.lap ?? 0; const home = 2.6 * Math.max(lazy, 0.55 * W) * (1 + 0.8 * W * lazy); r[k++] = (x - hx1 - lap * (hx + 0.33 - 0.05 * h - hx1)) * home; r[k++] = (y - hy1 - lap * (hy + 0.13 - hy1)) * home;
    const wrist = near(phi - J.fore); r[k++] = wrist * (0.55 + 0.6 * lazy); r[k++] = over(wrist, -0.95, 0.95) * 45; r[k++] = Math.max(0, J.stretch - 0.975) * 340; r[k++] = Math.max(0, 0.3 - J.stretch) * 40;
    r[k++] = (J.el - 0.95) * 0.32 * (1 - lazy); r[k++] = over(J.el, 0.13, 2.5) * 40; r[k++] = over(near(J.up + lean - 0.6), -1.75, 2.2) * 30; r[k++] = near(J.up + lean - 0.35) * 0.22 * (1 - lazy);
    // the hand and the wrist stay out of the chest: they pass in front of it
    const c = Math.cos(lean), s = Math.sin(lean), tx = (J.wrist[0] - hx) * c - (J.wrist[1] - hy) * s, ty = (J.wrist[0] - hx) * s + (J.wrist[1] - hy) * c; r[k++] = spot && ty > -0.22 && ty < (m.own ? 0.45 : 0.75) ? Math.min(0, tx - 0.15) * 14 * Math.min(1, w) : 0;
  }
  for (let t = 0; t < things; t++) { const s = m.still[t]; const i = o + THING + 3 * t; if (s) { r[k++] = (q[i]! - s[0]) * HARD * pull; r[k++] = (q[i + 1]! - s[1]) * HARD * pull; r[k++] = (q[i + 2]! - s[2]) * 120; } else { r[k++] = 0; r[k++] = 0; r[k++] = 0; } }
  if (m.clear) for (const c of m.clear) r[k++] = Math.min(0, where(q, o, c)[1] - 0.004) * 150;
  for (const p of m.pins) { const a = where(q, o, p.spot), z = where(q, o, p.to); r[k++] = (a[0] - z[0]) * (p.wx ?? (p.w >= 50 ? p.w * pull : p.w)); r[k++] = (a[1] - z[1]) * (p.w >= 50 ? p.w * pull : p.w); r[k++] = p.along === undefined ? 0 : near(heading(q, o, p.spot) - heading(q, o, p.to) - (p.turn ?? 0)) * p.along; }
  return k;
}
/** The middle of all weight, with what the hands carry. */
function mass(b: Body, m: Moment, q: Float64Array, o: number): [number, number, number] {
  const hx = q[o]!, hy = q[o + 1]!, l = q[o + 2]!; let x = 0, y = 0, w = 0; const add = (v: number, a: number, c: number): void => { x += v * a; y += v * c; w += v; }; const s = b.arm!.shoulder[1];
  add(0.5, hx + 0.03 * Math.cos(l) + s * 0.62 * Math.sin(l), hy + s * 0.62 * Math.cos(l)); add(0.08, hx + (s + 0.25) * Math.sin(l), hy + (s + 0.25) * Math.cos(l)); for (let f = 0; f < 2; f++) add(0.16, (hx * 1.15 + q[o + FOOT + 3 * f]! * 0.85) / 2, (hy + q[o + FOOT + 3 * f + 1]!) / 2);
  for (let h = 0; h < 2; h++) add(0.05, (q[o + HAND + 3 * h]! + hx + s * Math.sin(l)) / 2, (q[o + HAND + 3 * h + 1]! + hy + s * Math.cos(l)) / 2); m.load.forEach((v, t) => { if (v > 0) add(v, q[o + THING + 3 * t]!, q[o + THING + 3 * t + 1]!); }); return [x / w, y / w, w];
}
/** Where the ground has to carry the body: it moves away from the feet when the body is thrown forward or back. */
function carried(b: Body, m: readonly [Moment, Moment, Moment], q: Float64Array, o: number, n: number): [number, number] {
  const A = mass(b, m[1], q, o - n), B = mass(b, m[1], q, o), C = mass(b, m[1], q, o + n); const ax = (A[0] - 2 * B[0] + C[0]) * FPS * FPS; const x = B[0] - (B[1] / G) * ax * 0.8 - (m[1].push[0] * m[1].high) / B[2];
  const f = [0, 1].map((k) => { const kind = m[1].feet[k]!.kind; return kind === "free" || kind === "path" ? null : q[o + FOOT + 3 * k]!; }); const on = f.filter((v): v is number => v !== null); if (m[1].seat) on.push(q[o]! - 0.1); const lo = Math.min(...on) - 0.07, hi = Math.max(...on) + b.sole[2]![0] * 0.75; return [(x - (lo + hi) / 2 - 0.02) * 2.4, over(x, lo, hi) * 34];
}
/** How unwilling each number is to change its speed, and how much more to jerk. */
const weights = (n: number, things: number): Float64Array => { const w = new Float64Array(n); w[HX] = 0.2; w[HY] = 0.2; w[LEAN] = 0.12; for (let f = 0; f < 2; f++) { w[FOOT + 3 * f] = 0.05; w[FOOT + 3 * f + 1] = 0.05; w[FOOT + 3 * f + 2] = 0.012; } for (let h = 0; h < 2; h++) { w[HAND + 3 * h] = 0.045; w[HAND + 3 * h + 1] = 0.045; w[HAND + 3 * h + 2] = 0.014; } for (let t = 0; t < things; t++) { w[THING + 3 * t] = 0.02; w[THING + 3 * t + 1] = 0.02; w[THING + 3 * t + 2] = 0.012; } return w; };

/** Solves all moments. `q0`: a first guess, frame by frame; its first and last frame are kept when asked. */
export function solve(b: Body, M: readonly Moment[], q0: Float64Array, keep: { first: boolean; last: boolean }, rounds = 40, warm = false): Solved {
  pull = 1;
  const T = M.length, things = M[0]!.still.length, n = THING + 3 * things, N = T * n, B = 4 * n; const q = Float64Array.from(q0); const W = weights(n, things); const R = 92 + 12 * things + Math.max(...M.map((m) => (m.clear?.length ?? 0) + 3 * m.pins.length)), r0 = new Float64Array(R), r1 = new Float64Array(R);
  const D2 = FPS * FPS, D3 = D2 * FPS; const calm = M.map((m) => m.calm); const cut = (t: number, i: number, last: number): boolean => { if (i < THING) return false; for (let u = t; u <= last; u++) if (M[u]!.jump?.has(Math.floor((i - THING) / 3))) return true; return false; };
  const total = (v: Float64Array): number => { let c = 0; for (let t = 0; t < T; t++) { const k = asks(b, M[t]!, v, t * n, r0); for (let i = 0; i < k; i++) c += r0[i]! ** 2; if (t > 0 && t < T - 1) { const z = carried(b, [M[t - 1]!, M[t]!, M[t + 1]!], v, t * n, n); c += z[0] ** 2 + z[1] ** 2; } } for (let t = 1; t < T - 1; t++) for (let i = 0; i < n; i++) { if (cut(t, i, t + 1)) continue; const a = (v[(t - 1) * n + i]! - 2 * v[t * n + i]! + v[(t + 1) * n + i]!) * D2 * W[i]! * calm[t]!; c += a * a; } for (let t = 1; t < T - 2; t++) for (let i = 0; i < n; i++) { if (cut(t, i, t + 2)) continue; const a = (-v[(t - 1) * n + i]! + 3 * v[t * n + i]! - 3 * v[(t + 1) * n + i]! + v[(t + 2) * n + i]!) * D3 * W[i]! * 0.055 * calm[t]! * calm[t + 1]!; c += a * a; } return c; };
  const H = new Float64Array(N * (B + 1)), g = new Float64Array(N), J = new Float64Array(R * n); let mu = 1e-3, cost = total(q); const e = 1e-5;
  const put = (i: number, j: number, v: number): void => { if (i >= j) H[i * (B + 1) + (i - j)]! += v; };
  for (let round = 0; round < rounds; round++) {
    const soft = warm ? 1 : round < 6 ? 0.06 : round < 10 ? 0.25 : 1; if (soft !== pull) { pull = soft; cost = total(q); mu = Math.max(mu, 1e-4); }
    H.fill(0); g.fill(0);
    for (let t = 0; t < T; t++) {
      const o = t * n, k = asks(b, M[t]!, q, o, r0); for (let i = 0; i < n; i++) { const s = q[o + i]!; q[o + i] = s + e; asks(b, M[t]!, q, o, r1); q[o + i] = s; for (let j = 0; j < k; j++) J[j * n + i] = (r1[j]! - r0[j]!) / e; }
      for (let j = 0; j < k; j++) { const v = r0[j]!; for (let i = 0; i < n; i++) { const a = J[j * n + i]!; if (a === 0) continue; g[o + i]! += a * v; for (let l = 0; l <= i; l++) { const c = J[j * n + l]!; if (c !== 0) H[(o + i) * (B + 1) + (i - l)]! += a * c; } } }
      if (t > 0 && t < T - 1) { const mm = [M[t - 1]!, M[t]!, M[t + 1]!] as const, z = carried(b, mm, q, o, n), w = 3 * n, a = o - n; const K = [new Float64Array(w), new Float64Array(w)]; for (let i = 0; i < w; i++) { const s = q[a + i]!; q[a + i] = s + e; const y = carried(b, mm, q, o, n); q[a + i] = s; K[0]![i] = (y[0] - z[0]) / e; K[1]![i] = (y[1] - z[1]) / e; } for (let j = 0; j < 2; j++) for (let i = 0; i < w; i++) { const u = K[j]![i]!; if (u === 0) continue; g[a + i]! += u * z[j]!; for (let l = 0; l <= i; l++) { const c = K[j]![l]!; if (c !== 0) put(a + i, a + l, u * c); } } }
    }
    const stiff = (at: number[], c: number[], w: number): void => { let v = 0; for (let i = 0; i < at.length; i++) v += c[i]! * q[at[i]!]!; for (let i = 0; i < at.length; i++) { g[at[i]!]! += w * c[i]! * v; for (let j = 0; j <= i; j++) put(at[i]!, at[j]!, w * c[i]! * c[j]!); } };
    for (let i = 0; i < n; i++) { for (let t = 1; t < T - 1; t++) if (!cut(t, i, t + 1)) stiff([(t - 1) * n + i, t * n + i, (t + 1) * n + i], [1, -2, 1], (D2 * W[i]! * calm[t]!) ** 2); for (let t = 1; t < T - 2; t++) if (!cut(t, i, t + 2)) stiff([(t - 1) * n + i, t * n + i, (t + 1) * n + i, (t + 2) * n + i], [-1, 3, -3, 1], (D3 * W[i]! * 0.055 * calm[t]! * calm[t + 1]!) ** 2); }
    const fixed = (i: number): boolean => (keep.first && i < n) || (keep.last && i >= N - n); let better = false, gain = 0;
    for (let tries = 0; tries < 8 && !better; tries++) {
      const L = Float64Array.from(H), x = new Float64Array(N); for (let i = 0; i < N; i++) { L[i * (B + 1)]! += mu * (1 + H[i * (B + 1)]!); if (fixed(i)) L[i * (B + 1)]! += 1e14; x[i] = fixed(i) ? 0 : -g[i]!; }
      let ok = true; for (let i = 0; i < N && ok; i++) for (let j = Math.max(0, i - B); j <= i; j++) { let s = L[i * (B + 1) + i - j]!; for (let k = Math.max(0, i - B, j - B); k < j; k++) s -= L[i * (B + 1) + i - k]! * L[j * (B + 1) + j - k]!; if (i === j) { if (s <= 0) { ok = false; break; } L[i * (B + 1)] = Math.sqrt(s); } else L[i * (B + 1) + i - j] = s / L[j * (B + 1)]!; }
      if (ok) { for (let i = 0; i < N; i++) { let s = x[i]!; for (let k = Math.max(0, i - B); k < i; k++) s -= L[i * (B + 1) + i - k]! * x[k]!; x[i] = s / L[i * (B + 1)]!; } for (let i = N - 1; i >= 0; i--) { let s = x[i]!; for (let k = i + 1; k <= Math.min(N - 1, i + B); k++) s -= L[k * (B + 1) + k - i]! * x[k]!; x[i] = s / L[i * (B + 1)]!; } const v = new Float64Array(N); for (let i = 0; i < N; i++) v[i] = q[i]! + x[i]!; const c = total(v); if (c < cost) { gain = cost - c; cost = c; q.set(v); better = true; mu = Math.max(1e-7, mu * 0.25); } }
      if (!better) mu *= 6;
    }
    if ((!better || gain < 1e-4 * cost) && pull === 1) break;
  }
  pull = 1; let miss = 0, at = 0; const note = (v: number, t: number): void => { if (v > miss) { miss = v; at = t; } };
  for (let t = 0; t < T; t++) { const o = t * n, m = M[t]!; if (m.hips && m.hips.w >= HARD) note(Math.abs(q[o + 1]! - m.hips.y), t); for (let h = 0; h < 2; h++) { const s = m.hands[h]; const i = o + HAND + 3 * h; if (s && m.grip[h]! >= 1) { const p = where(q, o, s); note(Math.hypot(q[i]! - p[0], q[i + 1]! - p[1]), t); } const J2 = arm(b, [q[o]!, q[o + 1]!], q[o + 2]!, [q[i]!, q[i + 1]!], q[i + 2]!, h === 1); note(Math.max(0, J2.stretch - 0.9985) * (b.arm!.upper + b.arm!.fore), t); } for (const p of m.pins) if (p.w >= HARD && p.wx === undefined) { const a = where(q, o, p.spot), z = where(q, o, p.to); note(Math.hypot(a[0] - z[0], a[1] - z[1]), t); } }
  return { q, n, frames: T, cost, miss, at };
}
