/**
 * From a solved plan to what a drawn character does: joints as channels of `erkasa.character/1`, eyes that go ahead of the
 * hand, a face that shows the effort, breath and blinking. The contacts are not touched here any more.
 */
import { clamp, drift, hash01 } from "../math.ts";
import type { Look } from "../drawn.ts";
import type { Body } from "../types.ts";
import { FPS, arm, type P2 } from "./solve.ts";
import type { Plan } from "./program.ts";

export interface ActFrame { root: { x: number; y: number }; channels: Record<string, number>; /** Things: place and turn. */ things: Array<readonly [number, number, number]>; hands: [P2, P2]; strain: number; /** Which way the body and the head are turned: 1 = right, -1 = left, between them while turning. */ face: number; head: number; /** How far the neck is in front of the hips: the head turns around it. */ neck: number; /** Things that are seen in a mirror: `turn` is counted before mirroring. */ mirror: readonly boolean[] }
/** How much of the breadth is seen, that many frames from the moment of turning. */
const BREADTH = [0.5, 0.82, 0.96] as const;
const D = Math.PI / 180;

export function act(p: Plan, b: Body, look: Look, opt: { seed?: number; mood?: string; /** What the face shows, frame by frame. */ feel?: readonly string[] } = {}): ActFrame[] {
  const { q, n, frames } = p.solved, out: ActFrame[] = [], seed = opt.seed ?? 1; let head = 0, speed = 0, strain = 0; const up = look.side.up, low = look.side.low, hands = look.side.hands; const pick = (l: readonly string[], ...names: string[]): number => { for (const s of names) if (l.includes(s)) return l.indexOf(s); return 0; };
  const eye = (o: number): [number, number] => { const m = b.mouth!, l = q[o + 2]!; const y = m[1] + 0.1, x = m[0] - 0.05; return [q[o]! + x * Math.cos(l) + y * Math.sin(l), q[o + 1]! - x * Math.sin(l) + y * Math.cos(l)]; }; const hits = p.beats.filter((v) => v.what === "hit").map((v) => v.t);
  for (let f = 0; f < frames; f++) {
    const o = f * n, lean = q[o + 2]!, hip: P2 = [q[o]!, q[o + 1]!], t = f / FPS; const c: Record<string, number> = { body_yaw: 90, spine_bend: lean / D, breath: Math.sin(2 * Math.PI * t * (0.27 + 0.2 * strain)) * (0.7 + 0.3 * strain), x_squeeze: 1, x_shoulders: clamp(0.9 * strain, -1, 1.5) };
    // the eyes are there before the hand: they look at what comes in a moment
    const g = Math.min(frames - 1, f + 6), to = p.look[g] ?? null, e = eye(o); const want = to ? Math.atan2(e[1] - to[1], Math.max(0.25, to[0] - e[0])) / D * 0.72 : 2 + 3 * drift(seed, 3, t * 0.5); const own = p.gaze[f]; const aim = own !== null && own !== undefined ? own : clamp(want - lean / D * (to ? 1 : 0.55), -34, 36); if (f === 0) head = aim; const acc = (aim - head) * 95 - speed * 17; speed += acc / FPS; head += speed / FPS; c.head_pitch = head + 0.8 * drift(seed, 9, t * 0.8);
    (["r", "l"] as const).forEach((k, h) => { const i = o + 9 + 3 * h, J = arm(b, hip, lean, [q[i]!, q[i + 1]!], q[i + 2]!, h === 1); c[`arm_${k}_upper`] = (J.up + lean) / D; c[`arm_${k}_lower`] = J.el / D; let w = q[i + 2]! - J.fore; w -= 2 * Math.PI * Math.round(w / (2 * Math.PI)); c[`wrist_${k}_bend`] = clamp(w / D, -95, 95); c[`x_fore_${k}_len`] = 1; c[`x_side_hand_${k}`] = Math.max(0, hands.indexOf(p.shape[f]![h]!)); });
    (["r", "l"] as const).forEach((k, i) => { const j = o + 3 + 3 * i, dx = q[j]! - hip[0], dy = hip[1] - q[j + 1]!, d = clamp(Math.hypot(dx, dy), Math.abs(b.thigh - b.shin) + 1e-3, 0.9995 * (b.thigh + b.shin)), base = Math.atan2(dx, dy); const A = Math.acos(clamp((b.thigh ** 2 + d * d - b.shin ** 2) / (2 * b.thigh * d), -1, 1)), B = Math.acos(clamp((b.shin ** 2 + d * d - b.thigh ** 2) / (2 * b.shin * d), -1, 1)); c[`leg_${k}_upper`] = (base + A) / D; c[`leg_${k}_lower`] = (A + B) / D; c[`ankle_${k}`] = q[j + 2]! / D; });
    strain += (p.effort[f]! - strain) * 0.2; const hit = hits.some((v) => f >= v - 1 && f <= v + 2); const cyc = Math.floor(t / 2.9), at = (cyc + 0.2 + 0.6 * hash01(seed + 77, cyc)) * 2.9; const blink = t >= at && t < at + 0.12; const hard = strain > 0.5; const feel = opt.feel?.[f]; const FACE: Record<string, [string, string]> = { glad: ["smile", "smile"], sad: ["sad", "sad"], worried: ["sad", "neutral"], annoyed: ["angry", "neutral"], surprised: ["surprised", "surprised"] }; const shown = feel ? FACE[feel] ?? ["neutral", "neutral"] : null; const u = shown && !hard ? pick(up, shown[0]) : hard ? pick(up, "angry") : opt.mood === "glad" && !to ? pick(up, "smile") : 0;
    c.x_side_up = u; c.x_side_shut = blink || (hit && hard) ? u : -1; c.x_side_low = shown && !hard ? pick(low, shown[1]) : hard ? pick(low, "angry") : opt.mood === "glad" && f > frames - 0.8 * FPS ? pick(low, "smile") : 0;
    const F = p.fold[f]!, side = (d: number): number => { let v: number = F.s; for (const z of p.flips) { const k = f - (z - d); if (k >= -3 && k <= 2) { const after = p.fold[z]!.s; return (k < 0 ? -after : after) * BREADTH[k < 0 ? -k - 1 : k]!; } if (d && k > 2 && f < z) v = p.fold[z]!.s; } return v; }; const X = (x: number): number => (x - F.t) / F.s;
    const things = Array.from({ length: (n - 15) / 3 }, (_, k) => [X(q[o + 15 + 3 * k]!), q[o + 16 + 3 * k]!, F.s * q[o + 17 + 3 * k]!] as const); out.push({ root: { x: X(hip[0]), y: hip[1] }, channels: c, things, hands: [[X(q[o + 9]!), q[o + 10]!], [X(q[o + 12]!), q[o + 13]!]], strain, face: side(0), head: side(3), neck: b.arm!.shoulder[0] * Math.cos(lean) + (b.arm!.shoulder[1] + 0.12) * Math.sin(lean) + 0.03, mirror: F.mirror.map((v) => v !== (F.s < 0)) });
  }
  return out;
}
