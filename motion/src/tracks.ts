/**
 * From motion to a film of ERKASA: the frames of the engine written as tracks of `erkasa.render/1`, the way the Character
 * Runtime reads them (`channel.<id>`, `root.x`, `root.y`, `root.scale`). One value for every frame of the film, never in between.
 *
 * A character can do what its package says. A channel it does not have is left out and named in `lost`, with how far it
 * would have moved; a value outside its range is an error of the character or of the movement, so it is refused, not bent.
 */
import { see, type Camera } from "./stage.ts";
import type { MotionFrame } from "./types.ts";

/** One channel of a character package (`controls`). */
export interface Control { channel: string; range: readonly [number, number]; rest: number }
export interface Sampled { kind: "samples"; target: { kind: "actor"; id: string }; channel: string; start: number; rate: number; values: number[] }
export interface Placing { /** Name of the actor in the scene. */ actor: string; /** Units of the package for one leg. */ leg: number; /** Height of the hips above the floor when the character stands, in legs. */ hips: number; /** World place of x = 0, and of the floor. */ x: number; floor: number; /** World units for a unit of the package. */ scale: number; /** Seconds of the film at which the motion starts. */ start?: number; fps?: number; /** The camera of a place with a way into the depth, in legs of this body: then it says where somebody is seen and how big, and `x`, `floor` and `scale` are not used. */ view?: Camera }
export interface Lost { channel: string; /** Furthest from rest that was asked for. */ most: number }

const round = (v: number): number => { const r = Math.round(v * 1e4) / 1e4; return r === 0 ? 0 : r; };

export function toTracks(frames: readonly MotionFrame[], controls: readonly Control[], p: Placing): { tracks: Sampled[]; lost: Lost[] } {
  const fps = p.fps ?? 30, start = p.start ?? 0, step = 60 / fps; if (!Number.isInteger(step)) throw new Error(`the engine makes 60 frames a second; ${fps} does not divide them`); if (Math.abs(start * fps - Math.round(start * fps)) > 1e-6) throw new Error(`the motion must start on a frame, not at ${start}`);
  const f = frames.filter((_, i) => i % step === 0); if (!f.length) throw new Error("no frames"); if (!p.view && f.some((q) => q.root.z !== undefined && Math.abs(q.root.z) > 1e-6)) throw new Error("the motion goes into the depth: a place with a camera (`view`) is needed");
  const track = (channel: string, values: number[]): Sampled => ({ kind: "samples", target: { kind: "actor", id: p.actor }, channel, start, rate: fps, values: values.map(round) }); const u = p.leg * p.scale;
  // the package stands on its origin; the camera sees the hips, and the size there is the size of the whole body
  const at = f.map((q) => { if (!p.view) return { x: p.x + q.root.x * u, y: p.floor - (q.root.y - p.hips) * u, k: p.scale }; const s = see(p.view, q.root.x, q.root.y, q.root.z ?? 0), k = (p.view.leg * s.scale) / p.leg; return { x: s.x, y: s.y + p.hips * p.leg * k, k }; });
  const tracks = [track("root.x", at.map((q) => q.x)), track("root.y", at.map((q) => q.y)), track("root.scale", at.map((q) => q.k))]; const lost: Lost[] = [];
  const by = new Map(controls.map((c) => [c.channel, c])); const names = [...new Set(f.flatMap((q) => Object.keys(q.channels)))].sort();
  for (const n of names) {
    const c = by.get(n), v = f.map((q) => q.channels[n] ?? c?.rest ?? 0); if (!c) { const most = v.reduce((a, b) => (Math.abs(b) > Math.abs(a) ? b : a), 0); if (Math.abs(most) > 1e-3) lost.push({ channel: n, most: round(most) }); continue; }
    const bad = v.findIndex((x) => x < c.range[0] - 1e-6 || x > c.range[1] + 1e-6); if (bad >= 0) throw new Error(`${n}: ${round(v[bad]!)} at ${(start + bad / fps).toFixed(2)} s, but the character goes from ${c.range[0]} to ${c.range[1]}`); tracks.push(track(`channel.${n}`, v));
  }
  return { tracks, lost };
}
