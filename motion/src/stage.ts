/**
 * The stage: where a place in the world is seen. One camera, a flat floor and one number for depth give everything that
 * makes 2.5D: size, height on the floor, speed across the picture, order, and how layers slide against each other.
 * Lengths are in legs; z = 0 is the plane on which a leg is `leg` pixels long.
 */
import { D, clamp, lerp } from "./math.ts";
import type { Body, MotionFrame } from "./types.ts";

export interface Camera { /** Place it looks at, sideways. */ x: number; /** Distance from the plane z = 0. */ far: number; /** Height of the eye above the floor. */ eye: number; /** Pixels of one leg at z = 0. */ leg: number; /** Middle of the picture and height of the horizon, in pixels. */ cx: number; horizon: number }
export interface Seen { x: number; y: number; /** Size against z = 0. */ scale: number }
/** Nothing nearer than this fraction of the camera's distance is shown. */
const NEAR = 0.12;
export const scaleAt = (c: Camera, z: number): number => c.far / Math.max(c.far + z, c.far * NEAR);
export const see = (c: Camera, x: number, y: number, z: number): Seen => { const scale = scaleAt(c, z); return { x: c.cx + (x - c.x) * c.leg * scale, y: c.horizon + (c.eye - y) * c.leg * scale, scale }; };
/** Who is drawn first: the furthest. Equal distance keeps the given order. */
export const order = <T extends { z: number }>(all: readonly T[]): T[] => all.map((v, i) => ({ v, i })).sort((p, q) => q.v.z - p.v.z || p.i - q.i).map((q) => q.v);

/**
 * A body on the stage: where its hips are seen and leg angles that put each foot on the very spot of the floor where the
 * camera sees it. The skills walk on a line; here the line may lead into the picture, so a step looks shorter and the
 * nearer foot stands lower.
 */
export function stand(c: Camera, body: Body, f: MotionFrame): { hip: Seen; drop: number; channels: Record<string, number> } {
  if (seenFrom(f)) return { hip: see(c, f.root.x, f.root.y, f.root.z ?? 0), drop: 0, channels: f.channels }; // its legs are drawn by `strides`
  const z = f.root.z ?? 0, way = f.root.way ?? 0; const side = (f.channels.body_yaw ?? 90) >= 0 ? 1 : -1; const hip = see(c, f.root.x, f.root.y, z); if (Math.abs(way) < 1e-6) return { hip, drop: 0, channels: f.channels };
  const cs = Math.cos(way * D), sn = Math.sin(way * D), full = (body.thigh + body.shin) * 0.9995; const u = c.leg * hip.scale;
  const want = (["l", "r"] as const).map((k) => {
    const a = f.channels[`leg_${k}_upper`]! * D, b = (f.channels[`leg_${k}_upper`]! - f.channels[`leg_${k}_lower`]!) * D; const fx = body.thigh * Math.sin(a) + body.shin * Math.sin(b), fy = body.thigh * Math.cos(a) + body.shin * Math.cos(b); // ankle: ahead of and below the hip, on the line
    const p = see(c, f.root.x + side * fx * cs, f.root.y - fy, z + fx * sn); return { k, x: ((p.x - hip.x) / u) * side, y: (p.y - hip.y) / u };
  });
  // the nearer foot may be out of reach by a little: then the hips come down
  const drop = Math.max(0, ...want.map((w) => w.y - Math.sqrt(Math.max(0.01, full * full - w.x * w.x)))); const channels = { ...f.channels };
  for (const w of want) {
    const y = w.y - drop; const d = clamp(Math.hypot(w.x, y), Math.abs(body.thigh - body.shin) + 1e-3, full); const base = Math.atan2(w.x, y);
    const A = Math.acos(clamp((body.thigh ** 2 + d * d - body.shin ** 2) / (2 * body.thigh * d), -1, 1)), B = Math.acos(clamp((body.shin ** 2 + d * d - body.thigh ** 2) / (2 * body.shin * d), -1, 1));
    channels[`leg_${w.k}_upper`] = (base + A) / D; channels[`leg_${w.k}_lower`] = (A + B) / D;
  }
  return { hip: { ...hip, y: hip.y + drop * u }, drop, channels };
}

/** Is the body seen from the front, from behind, or from the side (null)? */
export const seenFrom = (f: MotionFrame): "front" | "back" | null => { const yaw = Math.abs(f.channels.body_yaw ?? 90); return f.root.z === undefined ? null : yaw <= 14 ? "front" : yaw >= 135 ? "back" : null; };
/** One leg on the picture: places relative to the seen hip in seen legs (right and down positive), and size against the hip. `foot`: the ankle, and how far below it heel and toe tip are seen. */
export interface Stride { knee: Seen; ankle: Seen; heel: number; toe: number; pitch: number; /** Nearer than the other one. */ near: boolean }
/** Half the distance of the knees and of the feet: walking straight on, and standing. */
const KNEES = [0.105, 0.085] as const, FEET = [0.1, 0.062] as const;
/**
 * The legs of someone who walks towards the viewer or away. Everything is a place in the world that the camera sees, so
 * a foot that stands keeps its spot of the floor while the body comes nearer and grows.
 */
export function strides(c: Camera, body: Body, f: MotionFrame, /** 0 = stands with the feet apart, 1 = walks. */ going = 1): { l: Stride; r: Stride } {
  const knees = lerp(...KNEES, clamp(going)), feet = lerp(...FEET, clamp(going));
  const z = f.root.z ?? 0, side = (f.channels.body_yaw ?? 90) >= 0 ? 1 : -1, way = (f.root.way ?? 0) * D; const hx = side * Math.cos(way), hz = Math.sin(way); const hip = see(c, f.root.x, f.root.y, z), u = c.leg * hip.scale;
  const at = (ahead: number, down: number, out: number): Seen => { const p = see(c, f.root.x + hx * ahead + Math.sign(hz) * out, f.root.y - down, z + hz * ahead); return { x: (p.x - hip.x) / u, y: (p.y - hip.y) / u, scale: p.scale / hip.scale }; };
  const one = (k: "l" | "r"): Stride & { ahead: number } => {
    const o = k === "r" ? 1 : -1; const a = f.channels[`leg_${k}_upper`]! * D, b = a - f.channels[`leg_${k}_lower`]! * D, g = f.channels[`ankle_${k}`]! * D; const kx = body.thigh * Math.sin(a), ky = body.thigh * Math.cos(a), ax = kx + body.shin * Math.sin(b), ay = ky + body.shin * Math.cos(b);
    const ankle = at(ax, ay, o * feet); const low = ([x, y]: readonly [number, number]): number => at(ax + x * Math.cos(g) - y * Math.sin(g), ay - x * Math.sin(g) - y * Math.cos(g), o * feet).y - ankle.y; return { knee: at(kx, ky, o * knees), ankle, heel: low(body.sole[0]!), toe: low(body.sole[2]!), pitch: f.channels[`ankle_${k}`]!, near: false, ahead: ax };
  };
  const { ahead: al, ...l } = one("l"), { ahead: ar, ...r } = one("r"); const front = hz < 0 ? 1 : -1; l.near = al * front > ar * front; r.near = !l.near; return { l, r };
}
