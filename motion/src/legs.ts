/**
 * Down on one knee: where the hips and the back foot are, for these legs. The front foot never moves, the other one
 * steps back, comes down on its toes and stays there while the knee goes to the floor. The movement engine puts the legs
 * there; `moves.ts` asks the same function where the shoe is, so the hand finds it.
 */
import { D, clamp } from "./math.ts";
import type { Body } from "./types.ts";

/** Everything forward of the ankle of the front foot (in legs), and above the floor. */
export interface Down { hip: [number, number]; back: { x: number; y: number; a: number }; /** The back foot is in the air. */ air: boolean }
/** Ankle height at which a foot pitched by `a` just touches the floor. */
const lowest = (b: Body, a: number): number => -Math.min(...b.sole.map(([x, y]) => x * Math.sin(a * D) + y * Math.cos(a * D)));
const TIP = -78, STEP = 0.9;
/** `k` comes already eased; `k` = 0 standing .. 1 the knee on the floor; `hip` and `back` = where the hips and the ankle of the other foot are while standing. */
export const kneeling = (b: Body, k: number, hip: readonly [number, number], back: number): Down => {
  const ground = 0.095, y1 = ground + b.thigh * 0.985, x1 = -Math.sqrt(Math.max(0.05, b.thigh ** 2 - (b.shin + lowest(b, 0) - y1) ** 2)) * 0.96; // the shin in front stands upright, the thigh behind hangs down to the knee
  const [tx, ty] = b.sole.at(-1)!; const toe = (a: number): number => tx * Math.cos(a * D) - ty * Math.sin(a * D); const ease = (v: number): number => { const u = clamp(v); return u * u * (3 - 2 * u); }; const a = TIP * ease(k / 0.95); const calf = Math.sqrt(Math.max(0.05, (b.shin * 0.985) ** 2 - (lowest(b, TIP) - ground) ** 2)); const end = x1 - 0.03 - calf + toe(TIP);
  const go = ease(k / STEP), x = back + toe(0) + (end - back - toe(0)) * go - toe(a), y = lowest(b, a) + 0.075 * Math.sin(Math.PI * go) ** 2;
  const soon = clamp(k * 6), m = 0.0004 + 0.0196 * soon; /* standing legs are straight: they unlock little by little */ const hx = hip[0] + (x1 - hip[0]) * k; const reach = (fx: number, fy: number): number => fy + Math.sqrt(Math.max(0.02, (0.9986 - 0.0066 * soon) ** 2 - (hx - fx) ** 2)); let hy = hip[1] + (y1 - hip[1]) * k;
  if (k > 0) for (const cap of [reach(0, lowest(b, 0)), reach(x, y)]) { const over = hy - cap + m; if (over > 0) hy -= over < 2 * m ? (over * over) / (4 * m) : over - m; } // no leg is longer than it is
  return { hip: [hx, hy], back: { x, y, a }, air: go > 0.001 && go < 0.999 };
};
/** The knee of the front leg for hips at `hip` (from the ankle of that foot). */
export const kneeOf = (b: Body, hip: readonly [number, number]): [number, number] => { const dx = -hip[0], dy = hip[1] - lowest(b, 0), d = clamp(Math.hypot(dx, dy), Math.abs(b.thigh - b.shin) + 1e-3, 0.9999 * (b.thigh + b.shin)); const u = Math.atan2(dx, dy) + Math.acos(clamp((b.thigh ** 2 + d * d - b.shin ** 2) / (2 * b.thigh * d), -1, 1)); return [hip[0] + b.thigh * Math.sin(u), hip[1] - b.thigh * Math.cos(u)]; };
export const standing = (b: Body): number => lowest(b, 0) + Math.sqrt(0.9985 ** 2 - 0.03 ** 2);
