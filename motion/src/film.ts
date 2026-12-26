/**
 * A planned short, ready for the stager of ERKASA: for everybody the tracks of the whole film in the units of the place, the
 * words with their moments, and which shot shows whom how close. What a shot looks like (the camera, the layers, the
 * captions on the screen) is decided by the stager; nothing here knows a file, an asset or a package format of films.
 */
import type { Lang } from "./face.ts";
import { drawAll, type Look } from "./drawn.ts";
import type { ScenePlan } from "./scene.ts";
import { lasts, type ShortPlan } from "./short.ts";
import { scaleAt, see, type Camera } from "./stage.ts";
import { toTracks, type Control, type Lost } from "./tracks.ts";
import type { Body, MotionFrame } from "./types.ts";

/** How people stand in a place (`place.json`): with a way into the depth, or on a line. */
export type Stage = { kind: "perspective"; far: number; eye: number; leg: number; cx: number; horizon: number } | { kind: "flat"; leg: number; cx: number; floor: number };
/** Somebody of the plan and the character that plays it. `leg`: the length of this leg in legs of the scene. */
export interface Role { id: string; /** `id@version` of the character package. */ character: string; body: Body; look: Look; controls: readonly Control[]; frames: readonly MotionFrame[]; leg?: number }
export interface ActedTrack { channel: string; values: number[] }
export interface ActedCast { id: string; character: string; /** One value for every frame of the film. */ tracks: ActedTrack[]; /** Where this body stands on the floor, and how long a leg is seen there. */ ground: { x: number[]; y: number[]; leg: number[] } }
export interface ActedShort { schema: "erkasa.acted/1"; fps: number; frames: number; place: string; cast: ActedCast[]; words: Array<{ line: number; word: string; start: number; end: number }>; shots: Array<{ from: number; to: number; size: "walk" | "wide" | "mid" | "close" | "two"; /** Index in the cast; null: everybody. */ who: number | null; line: number }>; /** What somebody holds up, and hands that are in a pocket: frames [from, to). `along`: it goes with the hand until it stands upright. */ things: ActedThing[]; pockets: Array<{ who: number; hand: "l" | "r"; from: number; to: number }> }
export interface ActedThing { is: string; who: number; hand: "l" | "r"; from: number; to: number; along: boolean }
/** Which drawing of the hand holds what: the fist closes around it, on the open hand it lies. */
const HELD: Record<string, "open" | "fist"> = { notebook: "open", open_notebook: "open", phone: "open", pencil: "fist" };

/** The camera of a place in legs of a body that is `leg` legs of the scene tall in the leg. Without depth nothing gets smaller. */
export const cameraOf = (s: Stage, leg = 1): Camera => (s.kind === "flat" ? { x: 0, far: 1e9, eye: 0, leg: s.leg * leg, cx: s.cx, horizon: s.floor } : { x: 0, far: s.far / leg, eye: s.eye / leg, leg: s.leg * leg, cx: s.cx, horizon: s.horizon });
/** When each word of a sentence is said that begins at `start`. */
export function wordsOf(text: string, start: number, lang: Lang): Array<{ word: string; start: number; end: number }> {
  const words = text.split(/\s+/).filter(Boolean); const till = words.map((_, i) => lasts(words.slice(0, i + 1).join(" ").replace(/[.,;:!?…]+$/, ""), lang)); till[till.length - 1] = lasts(text, lang);
  for (let i = 1; i < till.length; i++) till[i] = Math.max(till[i]!, till[i - 1]! + 0.04); return words.map((word, i) => ({ word, start: start + (i ? till[i - 1]! : 0), end: start + till[i]! }));
}

export function toFilm(plan: Pick<ShortPlan | ScenePlan, "sec" | "starts" | "things"> & { shots: ReadonlyArray<{ from: number; to: number; size: string; who?: number | null; line: number }> }, lines: ReadonlyArray<{ text: string }>, lang: Lang, place: { id: string; stage: Stage }, cast: readonly Role[], fps = 30): { film: ActedShort; lost: Record<string, Lost[]> } {
  const step = 60 / fps, n = Math.min(...cast.map((c) => Math.ceil(c.frames.length / step))); const lost: Record<string, Lost[]> = {};
  const people = cast.map((c): ActedCast => {
    const own = cameraOf(place.stage, c.leg ?? 1); const deep = place.stage.kind === "perspective"; const f = drawAll(c.frames, c.body, c.look, deep ? own : undefined); const flat = deep ? f : f.map((q) => ({ ...q, root: { x: q.root.x, y: q.root.y } }));
    const r = toTracks(flat, c.controls, { actor: c.id, leg: c.look.leg, hips: c.look.hips, x: 0, floor: 0, scale: 1, view: own, fps }); if (r.lost.length) lost[c.id] = r.lost;
    const feet = c.frames.filter((_, i) => i % step === 0).slice(0, n).map((q) => ({ ...see(own, q.root.x, 0, q.root.z ?? 0), leg: own.leg * scaleAt(own, q.root.z ?? 0) })); const r2 = (v: number): number => Math.round(v * 1e3) / 1e3;
    return { id: c.id, character: c.character, tracks: r.tracks.map((t) => ({ channel: t.channel, values: t.values.slice(0, n) })), ground: { x: feet.map((q) => r2(q.x)), y: feet.map((q) => r2(q.y)), leg: feet.map((q) => r2(q.leg)) } };
  });
  // shots change on a frame of the film, one after the other without a gap
  const at = (t: number): number => Math.max(0, Math.min(n, Math.round(t * fps))); const shots = plan.shots.map((s, i) => ({ from: i ? at(s.from) : 0, to: i === plan.shots.length - 1 ? n : at(plan.shots[i + 1]!.from), size: s.size as ActedShort["shots"][number]["size"], who: s.size === "two" ? null : (s.who ?? (cast.length === 1 ? 0 : null)), line: s.line })).filter((s) => s.to > s.from);
  // things and pockets: only where the drawings for it are, in the hand nearer to the viewer of somebody seen from the front
  const run = (yes: (k: number) => boolean): Array<{ from: number; to: number }> => { const r: Array<{ from: number; to: number }> = []; for (let k = 0; k < n; k++) if (yes(k)) { if (r.at(-1)?.to === k) r.at(-1)!.to = k + 1; else r.push({ from: k, to: k + 1 }); } return r; };
  const has = (i: number, k: number): "l" | "r" => { const c = cast[i]!, yaw = c.frames[k * step]!.channels.body_yaw ?? 90; if (!c.look.front?.hold || Math.abs(yaw) >= 45) throw new Error(`${c.id} has no drawing for a thing in the hand at ${(k / fps).toFixed(1)} s (seen at ${Math.round(yaw)} degrees)`); return yaw >= 0 ? "r" : "l"; };
  const things = plan.things.map((t): ActedThing => {
    const who = "who" in t ? (t as { who: number }).who : 0, from = at(t.from), to = Math.min(n, Math.max(from + 1, at(t.to))); const hand = has(who, from); const c = cast[who]!, HANDS = c.look.front!.hands, shape = HANDS.indexOf(HELD[t.is] ?? "open"); if (!HELD[t.is] || shape < 0) throw new Error(`nobody knows how to hold "${t.is}"`);
    for (let k = from; k < to; k++) { if (has(who, k) !== hand) throw new Error(`${c.id} changes hands with the ${t.is} at ${(k / fps).toFixed(1)} s`); const q = people[who]!.tracks.find((v) => v.channel === `channel.x_front_hand_${hand}`); if (q) q.values[k] = 2 * shape; }
    return { is: t.is, who, hand, from, to, along: !!t.pocket };
  });
  const pockets = cast.flatMap((c, who) => (["l", "r"] as const).flatMap((hand) => run((k) => (c.frames[k * step]!.channels[`x_pocket_${hand}`] ?? 0) > 0.5).map((r) => { if (has(who, r.from) !== hand) throw new Error(`${c.id} has no drawing of this hand in a pocket at ${(r.from / fps).toFixed(1)} s`); return { who, hand, ...r }; })));
  return { film: { schema: "erkasa.acted/1", fps, frames: n, place: place.id, cast: people, words: lines.flatMap((l, i) => wordsOf(l.text, plan.starts[i]!, lang).map((w) => ({ line: i, ...w }))), shots, things, pockets }, lost };
}
