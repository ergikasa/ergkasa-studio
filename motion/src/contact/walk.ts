/**
 * Walking as contacts with the ground: which foot stands where and when, how it rolls from the heel to the tip, and how
 * the free foot travels. It says nothing about the hips and the hands beyond a wish; `solve` finds them together with
 * everything else, so a hand can reach for a handle while the last step is still landing.
 *
 * The rhythm and the roll of the foot are those of `library/gaits.json` ("walk"); the length of the steps comes from the way.
 */
import { clamp, lerp, smooth } from "../math.ts";
import type { Body } from "../types.ts";
import { FPS, turnBy, type FootAsk } from "./solve.ts";

export interface Walk { frames: number; /** For each frame: near foot, far foot, where the hips like to be, how far the near arm swings forward (-1..1), the feet that carry. */ at: Array<{ feet: [FootAsk, FootAsk]; hips: number; swing: number; pace: number; /** How high the hips are: up when they pass over the standing foot, down when both feet carry. */ high: number }>; /** Frames at which a foot lands, for steps that are heard. */ lands: number[] }
const D = Math.PI / 180;
/** How much of a leg the hips rise and fall in a long step. */
const BOB = 0.042;
/** The longest calm step, in legs, and its time in seconds. */
const LONG = 0.7, TIME = 0.55, AIR = 0.78;
const quint = (u: number): number => { const v = clamp(u); return v * v * v * (10 - 15 * v + 6 * v * v); };

/** Where the near and the far foot stand; the near one is behind. */
export type Stance = readonly [near: number, far: number];
/** From one stance to the next. The way goes forward. */
export function walk(b: Body, from: Stance, to: Stance): Walk {
  const heel = b.sole[0]!, ball = b.sole[2]!, floor = -Math.min(...b.sole.map((s) => s[1])); const way = to[0] - from[1]; let pairs = 1; while (way / (2 * pairs - 1) > LONG) pairs++;
  const n = 2 * pairs, one = way / (n - 1), big = clamp(Math.abs(one) / LONG, 0.35, 1), T = TIME * (0.86 + 0.14 * big), lead = 0.3;
  const holds: Array<{ foot: 0 | 1; x: number; down: number; up: number; soft: number }> = [{ foot: 0, x: from[0], down: -9, up: lead, soft: 0 }, { foot: 1, x: from[1], down: -9, up: lead + T, soft: 0 }];
  for (let k = 0; k < n; k++) { const x = k === n - 1 ? to[1] : k === n - 2 ? to[0] : from[1] + one * (k + 1); holds.push({ foot: (k % 2) as 0 | 1, x, down: lead + (k + AIR) * T, up: k + 2 < n ? lead + (k + 2) * T : 99, soft: k === n - 1 ? clamp((to[1] - to[0]) / LONG, 0.3, 1) : big }); }
  const end = lead + (n - 1 + AIR) * T, frames = Math.round((end + 0.12) * FPS); const strike = 19 * D, off = -40 * D * big;
  const onHeel = (x: number, a: number): [number, number] => { const p = turnBy(heel, a); return [x + heel[0] - p[0], floor + heel[1] - p[1]]; }, onBall = (x: number, a: number): [number, number] => { const p = turnBy(ball, a); return [x + ball[0] - p[0], floor + ball[1] - p[1]]; };
  const turnOff = (h: (typeof holds)[number]): number => h.up > 90 ? 0 : off; const place = (foot: 0 | 1, t: number): { ask: FootAsk; x: number } => {
    const mine = holds.filter((h) => h.foot === foot); const h = mine.findLast((q) => q.down <= t)!, i = mine.indexOf(h);
    if (t <= h.up) { const a = h.up < 90 ? turnOff(h) * smooth((t - (h.up - 0.42 * T)) / (0.42 * T)) ** 1.4 : 0, first = h.soft * strike * (1 - smooth((t - h.down) / (0.24 * T))); if (first > 0.004) return { ask: { kind: "heel", x: h.x, a: first }, x: h.x }; if (a < -0.004) return { ask: { kind: "ball", x: h.x, a, k: h.down < 0 ? 1.6 + 40 * smooth((t - h.up + 0.42 * T) / (0.3 * T)) : 42 }, x: h.x }; if (h.up > 90 && foot === 0) return { ask: { kind: "ball", x: h.x }, x: h.x }; return { ask: h.down < 0 && foot === 0 ? { kind: "ball", x: h.x } : { kind: "stand", x: h.x }, x: h.x }; }
    const z = mine[i + 1]!, u = (t - h.up) / (z.down - h.up), P = onBall(h.x, off), Q = onHeel(z.x, z.soft * strike); const pitch = u < 0.62 ? lerp(off, 6 * D, smooth(u / 0.62) ** 1.25) : lerp(6 * D, z.soft * strike, smooth((u - 0.62) / 0.38)); const x = lerp(P[0], Q[0], 0.35 * smooth(u) + 0.65 * quint(u)); let y = lerp(P[1], Q[1], smooth(u)) + 0.035 * big * Math.sin(Math.PI * u) ** 2; let low = 9; for (const s of b.sole) low = Math.min(low, turnBy(s, pitch)[1]); const need = 0.022 * Math.sin(Math.PI * u); y = Math.max(y, need - low); return { ask: { kind: "path", x, y, a: pitch }, x };
  };
  const at: Walk["at"] = []; const mid = (from[0] + from[1]) / 2; const mids = [[0, mid], [lead * 0.6, mid + 0.02], ...holds.slice(2).map((h, k) => [h.down + 0.1 * T, (h.x + (k === 0 ? from[1] : holds[k + 1]!.x)) / 2])] as Array<[number, number]>;
  for (let f = 0; f < frames; f++) { const t = f / FPS, near = place(0, t), far = place(1, t); const j = mids.findIndex((m) => m[0] > t), A = mids[Math.max(0, (j < 0 ? mids.length : j) - 1)]!, B = j < 0 ? A : mids[j]!; const pace = smooth(t / 0.45) * smooth((end - t) / 0.4); const over = 0.5 - 0.5 * Math.cos((2 * Math.PI * (t - lead - (AIR + 0.11 - 1) * T)) / T); at.push({ high: floor + 0.984 - BOB * big * (1 - over), feet: [near.ask, far.ask], hips: A === B ? A[1] : lerp(A[1], B[1], (t - A[0]) / (B[0] - A[0])), swing: clamp((far.x - near.x) / LONG, -1, 1) * pace, pace }); }
  return { frames, at, lands: holds.slice(2).map((h) => Math.round(h.down * FPS)) };
}
