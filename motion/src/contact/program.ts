/**
 * An interaction as data: which part of the body or of a thing has which relation to what, stage after stage. No angles, no
 * coordinates, no seconds: a person or a language model writes it, `plan` finds out where, when and how long for this body.
 *
 *   ["hand_near", "hold", "mallet.handle"]    ["mallet.head", "hit", "leg.end"]    ["leg.axis", "insert", "seat.hole"]
 *
 * The list of relations is closed; what can be said with them is not.
 */
import { clamp, hash01, lerp, smooth } from "../math.ts";
import { Refusal } from "../skills.ts";
import type { Body } from "../types.ts";
import { walk, type Walk } from "./walk.ts";
import { FPS, HARD, arm, layout, solve, turnBy, where, type FootAsk, type Moment, type P2, type Pin, type Solved, type Spot } from "./solve.ts";

export const RELATIONS = ["hold", "rest", "touch", "slide", "roll", "turn", "insert", "hit", "above", "level", "pour"] as const;
export type Relation = (typeof RELATIONS)[number];
export type Fact = readonly [subject: string, relation: Relation, object: string];
export interface Stage { id: string; /** True all through the stage. */ keep: readonly Fact[]; /** Has to be true at its end. */ reach?: readonly Fact[]; /** The work itself. */ do?: Fact; times?: number; /** How far it goes in or turns: a share of what the thing allows. */ much?: "little" | "half" | "full"; effort?: "light" | "firm" | "heavy"; look?: string; /** Walks to where this can be worked on; what follows happens there. */ go?: string }
export interface Program { schema: "erkasa.interaction-program/1"; name: string; effect: string; stages: readonly Stage[] }

/** A feature of a thing, in its own lengths: a point, the direction it has (degrees), how far it goes in. */
export interface Feature { at: P2; dir?: number; /** For an axis that goes in: how deep. For a face: half its thickness. */ deep?: number }
export interface Thing { id: string; at: readonly [number, number, number]; /** Share of the weight of the body. */ mass: number; /** It is in the hands from the beginning. */ carried?: true; /** How it is held when nothing is done with it, in degrees. */ rest?: number; has: Readonly<Record<string, Feature>> }
/** What belongs to the world: a point, a hole (with the way in), or a face from `at` to `to`. */
export interface Place { id: string; at: P2; dir?: number; to?: P2; /** Work goes on beside it, lane after lane: how far the next lane is moved. */ lane?: P2 }
export interface World { things: readonly Thing[]; places: readonly Place[] }
export interface Beat { t: number; what: Relation; stage: string; of: string; to: string }
export interface Plan { solved: Solved; moments: Moment[]; stages: Array<{ id: string; from: number; to: number }>; beats: Beat[]; stand: number; look: Array<P2 | null>; effort: number[]; shape: Array<["relaxed" | "fist" | "grip", "relaxed" | "fist" | "grip"]>; /** Lane and distance rolled, for what the work leaves behind. */ lane: number[]; /** Frames at which a foot lands while walking. */ steps: number[] }

const D = Math.PI / 180, HANDS = ["hand_near", "hand_far"] as const, FEET = ["foot_near", "foot_far"] as const;
const EFFORT = { light: { k: 1, lean: 0.03, push: 0.015, strain: 0.1 }, firm: { k: 1.05, lean: 0.08, push: 0.05, strain: 0.45 }, heavy: { k: 1.25, lean: 0.14, push: 0.12, strain: 0.9 } } as const;
/** Seconds from one blow to the next: what is heavy is lifted high. */
const STROKE = { light: 0.86, firm: 0.9, heavy: 1.55 } as const;
const MUCH = { little: 0.34, half: 0.6, full: 1 } as const;

export function check(p: Program, w: World): string[] {
  const no: string[] = []; for (const s of p.stages) if (s.go !== undefined) { const [a, f] = s.go.split("."); const t = w.things.find((q) => q.id === a); if (!(t ? f !== undefined && f in t.has : w.places.some((q) => q.id === a))) no.push(`stage "${s.id}": there is no "${s.go}" to go to`); if (s.do || s.reach) no.push(`stage "${s.id}": on the way nothing else can be worked on`); } const known = (s: string): boolean => { const [a, b] = s.split("."); const t = w.things.find((q) => q.id === a); return t ? b !== undefined && b in t.has : w.places.some((q) => q.id === a) && b === undefined; };
  if (!p.stages.length) no.push("there is no stage"); const held = new Set<string>();
  p.stages.forEach((s, i) => {
    const at = `stage ${i + 1} (${s.id})`; const busy = new Map<string, string>();
    for (const [a, r, b] of [...s.keep, ...(s.reach ?? []), ...(s.do ? [s.do] : [])]) {
      const limb = ([...HANDS, ...FEET] as readonly string[]).includes(a); if (!RELATIONS.includes(r)) no.push(`${at}: unknown relation "${r}"`); if (!limb && !known(a)) no.push(`${at}: there is no "${a}"`); if (b !== "ground" && !known(b)) no.push(`${at}: there is no "${b}"`);
      if (r === "hold" && !(HANDS as readonly string[]).includes(a)) no.push(`${at}: only a hand holds, not "${a}"`); if (limb) { if (busy.has(a) && busy.get(a) !== b) no.push(`${at}: ${a} is asked for twice, at ${busy.get(a)} and at ${b}`); busy.set(a, b); }
    }
    held.clear(); for (const [, r, b] of s.keep) if (r === "hold") held.add(b.split(".")[0]!);
    if (s.do && s.do[1] !== "turn" && !(FEET as readonly string[]).includes(s.do[0])) { const t = s.do[0].split(".")[0]!; if (!held.has(t)) no.push(`${at}: nobody holds the ${t}`); }
  });
  return no;
}

/** Feet this far from the middle; the largest miss that is accepted, and the one worth working on, in legs. */
const WIDE = 0.2, MISS = 0.02, NEARLY = 0.08;
interface Part { stage: Stage; i: number; from: number; to: number; /** Frames in which the tool goes down onto the face before the first stroke. */ enter: number; /** Where it is done from. */ stand: number; walk?: Walk }
/** The program laid out in time for one place to stand. */
function lay(p: Program, w: World, b: Body, stands: readonly number[], wide: number, seed: number): { M: Moment[]; q0: Float64Array; plan: Omit<Plan, "solved"> } {
  const T = w.things, idx = (id: string): number => T.findIndex((t) => t.id === id); const L = layout(T.length);
  const spot = (s: string): Spot => { const [a, f] = s.split("."); const k = idx(a!); if (k >= 0) { const q = T[k]!.has[f!]!; return { of: k, at: q.at, ...(q.dir === undefined ? {} : { dir: q.dir * D }) }; } const q = w.places.find((v) => v.id === a)!; return { of: -1, at: q.at, ...(q.dir === undefined ? {} : { dir: q.dir * D }) }; };
  const feature = (s: string): Feature | undefined => { const [a, f] = s.split("."); return T[idx(a!)]?.has[f!]; }; const place = (s: string): Place | undefined => w.places.find((v) => v.id === s);
  const hip = 1 - Math.min(...b.sole.map((s) => s[1])), shoulder = hip + b.arm!.shoulder[1], reach = b.arm!.upper + b.arm!.fore;
  const depth: number[] = T.map(() => 0); const angle0 = T.map((t) => t.at[2] * D);
  const who = (s: Stage | undefined, name: string): string | undefined => s && [...s.keep, ...(s.do ? [s.do] : [])].find(([a, r]) => a === name && (r === "hold" || r === "touch"))?.[2];
  const heldAt = (s: Stage | undefined): Set<number> => new Set((s?.keep ?? []).filter(([, r]) => r === "hold").map(([, , o]) => idx(o.split(".")[0]!)));
  /** Where a feature of a thing is while nobody has touched it. */
  const lies = (s: string): P2 => { const O = spot(s); if (O.of < 0) return O.at; const th = T[O.of]!, r = turnBy(O.at, th.at[2] * D); return [th.at[0] + r[0], th.at[1] + r[1]]; };
  /** What lies low is reached with the back too, not only with the knees. */
  const bow = (y: number): number => clamp((hip + 0.12 - y) * 0.95, 0.05, 0.72);
  // ---- how long each stage takes
  const parts: Part[] = []; let t = Math.round(0.5 * FPS); const beats: Beat[] = [];
  const spans = p.stages.map((s) => { const E = EFFORT[s.effort ?? "light"], r = s.do?.[1], n = s.times ?? 1; const sec = r === "roll" || r === "slide" ? n * 1.0 * E.k + 0.1 : r === "hit" ? n * STROKE[s.effort ?? "light"] + 0.25 : r === "insert" ? 0.75 * E.k : r === "turn" ? 0.7 * E.k : r === "pour" ? 1.1 + 0.9 * (n - 1) : s.reach?.length ? 0.8 * E.k : 0.6; return Math.round(sec * FPS); });
  let here = 0; /** What a hand takes hold of when this stage begins, and has not been in it before. */
  const fresh = (i: number): Array<{ h: number; y: number }> => HANDS.flatMap((name, h) => { const now = who(p.stages[i], name), was = who(p.stages[i - 1], name); return now && now !== was ? [{ h, y: idx(now.split(".")[0]!) >= 0 && !heldAt(p.stages[i - 1]).has(idx(now.split(".")[0]!)) ? lies(now)[1] : 9 }] : []; });
  p.stages.forEach((stage, i) => { let W: Walk | undefined; if (stage.go) { W = walk(b, stands[here]!, stands[here + 1]!, wide); here++; const f = fresh(i + 1), low = Math.max(0, ...f.map((q) => bow(q.y))); spans[i] = W.frames + (f.length ? Math.round((0.02 + 0.75 * low) * FPS) : 0); } else { const f = fresh(i + 1), low = Math.max(0, ...f.map((q) => bow(q.y))); if (low > 0.2) spans[i] = Math.max(spans[i]!, Math.round((0.5 + 0.75 * low) * FPS)); } const thing = stage.do?.[0].split(".")[0]; const enter = (stage.do?.[1] === "slide" || stage.do?.[1] === "roll") && p.stages[i - 1]?.reach?.some(([a]) => a.split(".")[0] === thing) ? Math.round(0.4 * FPS) : 0; spans[i] = spans[i]! + enter; parts.push({ stage, i, enter, from: t, to: t + spans[i]!, stand: stands[here]!, ...(W ? { walk: W } : {}) }); t += spans[i]!; }); const N = t + Math.round(0.9 * FPS); const wob = (id: number, k: number): number => hash01(seed + id * 131, k) * 2 - 1;
  const M: Moment[] = []; const look: Array<P2 | null> = [], effort: number[] = [], lane: number[] = []; const shape: Plan["shape"] = [];
  const everHeld = T.map((_, k) => parts.findIndex((q) => heldAt(q.stage).has(k)));
  /** Where a thing was left: the last thing it was put on or into, when nobody holds it any more. */
  const left = (k: number, f: number): Fact | null => { let last: Fact | null = null; for (const q of parts) { if (q.from > f) break; for (const x of [...q.stage.keep, ...(q.to <= f + 2 ? q.stage.reach ?? [] : []), ...(q.stage.do ? [q.stage.do] : [])]) if ((x[1] === "rest" || x[1] === "insert") && idx(x[0].split(".")[0]!) === k) last = x; } return last; };
  /** Depth and turn a thing has reached when a stage begins: hits and pushes add up. */
  const start = parts.map(() => depth.slice()); { const d = depth.slice(); parts.forEach((q, i) => { d.forEach((v, k) => { if (v && !inIt(q.stage, k) && heldAt(q.stage).has(k)) d[k] = 0; }); start[i] = d.slice(); const f = q.stage.do; if (!f) return; const [a, r, o] = f; const much = MUCH[q.stage.much ?? "full"]; if (r === "insert") d[idx(a.split(".")[0]!)] = (feature(a)?.deep ?? 0.1) * much; if (r === "hit") { const k = idx(o.split(".")[0]!); if (k >= 0) d[k] = Math.max(d[k]!, longest(k) * much); } }); }
  /** Is this thing in something during this stage? Pulled out, its depth begins anew. */
  function inIt(st: Stage, k: number): boolean { return [...st.keep, ...(st.reach ?? []), ...(st.do ? [st.do] : [])].some(([a, r]) => (r === "insert" || r === "turn") && idx(a.split(".")[0]!) === k); }
  function longest(k: number): number { return Math.max(0, ...Object.values(T[k]!.has).map((q) => q.deep ?? 0)); }
  const hits = new Map<number, Array<{ f: number; k: number; part: number; of: number }>>();
  for (const q of parts) if (q.stage.do?.[1] === "hit") { const n = q.stage.times ?? 1, one = (q.to - q.from - 0.25 * FPS) / n; const list = Array.from({ length: n }, (_, j) => ({ f: Math.round(q.from + one * (j + 0.66 + 0.03 * wob(5, j))), k: j, part: q.i, of: idx(q.stage.do![2].split(".")[0]!) })); hits.set(q.i, list); for (const h of list) beats.push({ t: h.f, what: "hit", stage: q.stage.id, of: q.stage.do[0], to: q.stage.do[2] }); }
  /** Before the first stage: what is carried in. After the last: what is in the hands stays there. */
  function carriedIn(st: Stage, before: boolean): Stage { return { id: before ? "before" : "after", keep: st.keep.filter(([, r, o]) => (r === "hold" && (!before || T[idx(o.split(".")[0]!)]!.carried)) || (r === "insert" && !before)) }; }
  const deepAt = (k: number, f: number): number => { let d = 0; for (const q of parts) { if (q.from > f) break; if (!inIt(q.stage, k) && heldAt(q.stage).has(k)) d = 0; const s = q.stage.do; if (!s) continue; if (s[1] === "insert" && idx(s[0].split(".")[0]!) === k) { const u = clamp((f - q.from) / (q.to - q.from)); d = lerp(start[q.i]![k]!, (feature(s[0])?.deep ?? 0.1) * MUCH[q.stage.much ?? "full"], q.stage.effort === "heavy" ? 0.42 * smooth(u / 0.4) + 0.58 * smooth((u - 0.42) / 0.5) : smooth(u)); if (f < q.to) return d; } if (s[1] === "hit") for (const h of hits.get(q.i)!) if (h.of === k) { const a = start[q.i]![k]!, z = longest(k) * MUCH[q.stage.much ?? "full"], n = q.stage.times ?? 1; d = Math.max(d, lerp(a, z, (h.k + smooth((f - h.f) / 2.4)) / n) * (f >= h.f - 0.5 ? 1 : 0)); } } return d; };
  for (let f = 0; f < N; f++) {
    const q = parts.find((v) => f >= v.from && f < v.to), s = q?.stage ?? (f < parts[0]!.from ? carriedIn(parts[0]!.stage, true) : carriedIn(parts.at(-1)!.stage, false)), prev = parts[(q?.i ?? (f < parts[0]!.from ? 0 : parts.length)) - 1]?.stage, next = q ? parts[q.i + 1]?.stage : f < parts[0]!.from ? parts[0]!.stage : undefined; const stand = q ? q.stand : f < parts[0]!.from ? stands[0]! : parts.at(-1)!.stand, feet: [number, number] = [stand - wide, stand + wide]; const E = EFFORT[q?.stage.effort ?? "light"];
    const m: Moment = { hands: [null, null], grip: [0, 0], feet: [{ kind: "ball", x: feet[0] }, { kind: "stand", x: feet[1] }], pins: [], still: T.map(() => null), load: T.map(() => 0), push: [0, 0], high: 0, calm: 1, lean: E.lean * (q ? 1 : 0), sink: 0 }; const sh: ["relaxed" | "fist" | "grip", "relaxed" | "fist" | "grip"] = ["relaxed", "relaxed"];
    const near = q ? q.to - f : f < parts[0]!.from ? parts[0]!.from - f : 999, since = q ? f - q.from : f - parts.at(-1)!.to; const low = Math.max(0, ...HANDS.map((name) => { const th = who(next, name); const b0 = th && th !== who(s, name) && !heldAt(s).has(idx(th.split(".")[0]!)) ? bow(lies(th)[1]) : 0; return prev?.go || s?.go || b0 > 0.2 ? b0 : 0; })); const come = (0.42 + 0.75 * low) * FPS, go = 0.26 * FPS;
    HANDS.forEach((name, h) => { const now = who(s, name), then = who(next, name), was = who(prev, name); if (now) { m.hands[h] = spot(now); m.grip[h] = 1; sh[h] = "fist"; } else if (then && near < come) { m.hands[h] = spot(then); m.grip[h] = 0.0015 + 0.35 * (1 - near / come) ** 4; sh[h] = near < 4 ? "grip" : "relaxed"; } else if (was && since < go) { m.hands[h] = spot(was); m.grip[h] = 0.08 * (1 - since / go) ** 3; sh[h] = since < 3 ? "grip" : "relaxed"; } });
    FEET.forEach((name, k) => { const now = who(s, name), then = who(next, name), was = who(prev, name); if (now) m.feet[k] = { kind: "on", x: feet[k]!, spot: spot(now) }; else if (then && near < 0.6 * FPS) m.feet[k] = { kind: "free", x: feet[k]!, up: 0.05 }; else if (was && since < 0.62 * FPS) m.feet[k] = { kind: "free", x: feet[k]!, up: since < 0.4 * FPS ? 0.05 : 0 }; });
    if (q?.walk) { const v = q.walk.at[Math.min(since, q.walk.frames - 1)]!; m.feet = [{ ...v.feet[0] }, { ...v.feet[1] }]; if (since < q.walk.frames) { m.walk = { hips: v.hips, high: v.high, swing: v.swing, pace: v.pace }; m.lean = 0.045 * v.pace; } }
    if (low && near < come + 0.1 * FPS) m.lean = Math.max(m.lean, low * smooth(1.6 * (1 - near / (come + 0.1 * FPS)))); if (prev?.go && since < 0.4 * FPS) { const f0 = fresh(q?.i ?? -1); for (const v of f0) if (v.y < 5) m.lean = Math.max(m.lean, bow(v.y) * (1 - smooth(since / (0.4 * FPS)))); }
    for (const [, r, o] of s?.reach ?? []) if ((r === "rest" || r === "insert") && o !== "ground" && spot(o).of < 0 && next?.keep.every(([, z]) => z !== "hold")) m.lean = Math.max(m.lean, bow(lies(o)[1] + 0.2) * smooth(1.6 * since / (since + near)));
    const holding = heldAt(s); const facts = [...(s?.keep ?? []), ...(s?.reach && near <= 2 ? s.reach : [])];
    T.forEach((th, k) => { if (holding.has(k)) { m.load[k] = th.mass; return; } const before = everHeld[k]! < 0 || f < parts[everHeld[k]!]!.from; if (before) m.still[k] = [th.at[0], th.at[1], angle0[k]!]; else { const x = left(k, f); if (x && !facts.includes(x) && s?.do !== x) facts.push(x); } });
    holding.forEach((k) => { const busy = facts.some(([a, r]) => a.startsWith(`${T[k]!.id}.`) && r !== "hold") || s?.do?.[0].startsWith(`${T[k]!.id}.`); if (!busy) m.pins.push({ spot: { of: k, at: [0, 0], dir: 0 }, to: { of: -1, at: [0, 0], dir: (T[k]!.rest ?? -38) * D }, w: 0, along: 1.6 }); });
    if (s?.go && !m.hands[0] && !m.hands[1]) m.push = [0, 0];
    const pin = (a: Spot, to: Spot, wgt: number, along?: number, turn = 0): void => { m.pins.push({ spot: a, to, w: wgt, ...(along === undefined ? {} : { along, turn }) }); };
    /** The axis of a thing in a hole, as deep as it has got. */
    const inside = (a: string, o: string): void => { const A = spot(a), O = spot(o), k = A.of, d = deepAt(k, f); const way = (O.dir ?? -90 * D); if (O.of < 0) pin(A, { of: -1, at: [O.at[0] + Math.cos(way) * d, O.at[1] + Math.sin(way) * d], dir: way }, HARD, 90); else pin(A, { of: O.of, at: [O.at[0] + Math.cos(way) * d, O.at[1] + Math.sin(way) * d], dir: way }, HARD, 90); };
    for (const [a, r, o] of facts) { if (r === "insert") inside(a, o); if (r === "touch" && !(FEET as readonly string[]).includes(a) && !(HANDS as readonly string[]).includes(a)) { const face = place(o)?.to; pin(face ? { of: spot(a).of, at: spot(a).at } : spot(a), face ? { of: -1, at: lies(o) } : spot(o), HARD, !face && spot(a).dir !== undefined && spot(o).dir !== undefined ? 60 : undefined); } if (r === "above") { const O = spot(o); m.pins.push({ spot: spot(a), to: { of: O.of, at: [O.at[0], O.at[1] + 0.16 + 0.3 * (s?.much ? MUCH[s.much] : 0)] }, w: HARD * 0.5, wx: s?.much ? 1.5 : HARD * 0.3 }); } if (r === "level") { const A = spot(a); pin(A, { of: -1, at: where0(A) , dir: 0 }, 0, 14); } if (r === "rest" && o !== "ground") pin(spot(a), spot(o), HARD, 60); }
    if (s?.reach && near > 2) for (const [a, r, o] of s.reach) if (r === "above" && !s.much) { const O = spot(o); m.pins.push({ spot: spot(a), to: O, w: 0, wx: 22 * smooth(since / (0.3 * (since + near)) - (prev?.do?.[0] === a ? 0 : 1)) }); /* in and out of a pot from above, not through its side */ } else if (r === "level") { const A = spot(a); pin(A, { of: -1, at: A.at, dir: 0 }, 0, 10 * smooth(1.5 * since / (since + near) - 0.3)); /* what lies on it must not fall off on the way */ } else if (near < 0.3 * FPS && r === "insert") { const A = spot(a), O = spot(o), way = O.dir ?? -90 * D; pin(A, { ...O, at: [O.at[0] - Math.cos(way) * 0.006 * near, O.at[1] - Math.sin(way) * 0.006 * near], dir: way }, 6, 12); } // it comes from outside, along the axis
    if (w.places.some((v) => v.at[1] < 0.02) || holding.size) { m.clear = []; holding.forEach((k) => { if (![s, prev, next].some((v) => v && inIt(v, k))) for (const v of Object.values(T[k]!.has)) if (!v.deep) m.clear!.push({ of: k, at: v.at }); }); }
    let at: P2 | null = null, strain = E.strain * (q ? 1 : 0), lay_ = lane.at(-1) ?? 0;
    if (q && s?.do) {
      const [a, r, o] = s.do, n = s.times ?? 1, u = clamp((f - q.from - q.enter) / (q.to - q.from - q.enter)), down = q.enter ? smooth((f - q.from + 1) / q.enter) ** 4 : 1; m.push = [E.push, 0];
      if (r === "insert") { inside(a, o); const O = spot(o); m.push = [0, -E.push]; m.high = O.at[1]; at = O.at; m.sink = 0.05 * Math.sin(Math.PI * u) * (s.effort === "heavy" ? 1 : 0.3); }
      if (r === "roll" || r === "slide") {
        const P = place(o)!; if (!P.to) throw new Refusal("BAD_VALUE", `"${o}" is not a face to work on`); const dx = P.to[0] - P.at[0], dy = P.to[1] - P.at[1], long = Math.hypot(dx, dy) || 1, tall = Math.abs(dy) > Math.abs(dx); // counted along the face, from `at`
        const top = (y: number): number => clamp((y - P.at[1]) / (dy || 1)) * long, ends = tall ? [top(shoulder - reach * 0.72), top(shoulder + reach * 0.95)].sort((x, y) => x - y) : [0, long]; const lo0 = ends[0]!, hi0 = ends[1]!, ease = Math.min(0.05, 0.06 * (hi0 - lo0)); const one = 1 / n, j = Math.min(n - 1, Math.floor(u / one)), v = clamp((u - j * one) / one); const up = j % 2 === 0; const lo = (k: number): number => lo0 + ease * (1 + wob(1, k)), hi = (k: number): number => hi0 - ease * (1 + wob(2, k)); const from = up ? lo(j) : hi(j - 1), to = up ? hi(j) : lo(j + 1);
        const e = v < 0.06 ? 0 : smoother((v - 0.06) / 0.94), l = lerp(from, to, e), x = P.at[0] + dx * l / long, y = P.at[1] + dy * l / long; const turning = j % 2 === 1 ? smooth((v - 0.86) / 0.14) : 0, ln = Math.floor(j / 2) + (j < n - 1 ? turning : 0); lay_ = ln; const off = P.lane ?? [0, 0]; const F = feature(a)!; const thick = F.deep ?? 0; const side = P.dir === undefined ? 180 * D : P.dir * D;
        const target: P2 = [x + off[0] * ln + Math.cos(side) * thick, y + off[1] * ln + Math.sin(side) * thick]; if (r === "slide" && F.dir !== undefined) pin(spot(a), { of: -1, at: target, dir: Math.atan2(dy, dx) }, HARD * down, 40 * down); else pin({ of: spot(a).of, at: F.at }, { of: -1, at: target }, HARD * down); m.high = y; m.push = [E.push * 1.5, 0]; at = target;
      }
      if (r === "turn") { const k = idx(a.split(".")[0]!), O = spot(o); const e = smooth(u); const A = spot(a), d = deepAt(k, f), l = A.dir ?? 0; pin({ of: k, at: [A.at[0] - Math.cos(l) * d, A.at[1] - Math.sin(l) * d] }, O, HARD); /* it turns around the edge of what it is in */ const start_ = (O.dir ?? -90 * D); pin({ ...spot(a) }, { of: -1, at: O.at, dir: start_ + 17 * D * MUCH[s.much ?? "full"] * e }, 0, 60); at = O.at; m.lean = E.lean - 0.05; m.push = [0.04, 0.05]; m.high = 0.3; }
      if (r === "pour") { const O = spot(o), A = spot(a); const s1 = (f - q.from) / FPS / 1.1, s2 = (q.to - f) / FPS / 1.1; const e = smooth((s1 - 0.3) / 0.32) * smooth(s2 / 0.2); const there = HARD * 0.3 * smooth((s1 - 0.12) / 0.3) ** 3; pin(A, { of: O.of, at: [O.at[0] + 0.02 * e, O.at[1] + 0.2 + 0.05 * e] }, there); pin(A, { of: -1, at: O.at, dir: -34 * D * e }, 0, 40 * smooth((s1 - 0.1) / 0.3) + 3); at = O.at; if (f === q.from + Math.round(0.55 * FPS)) beats.push({ t: f, what: "pour", stage: s.id, of: a, to: o }); }
      if (r === "hit") {
        const A = spot(a), O = spot(o), list = hits.get(q.i)!; at = O.at; m.calm = 0.8; const way = (h: number): Spot => { const n0 = (O.dir ?? 90 * D); return { of: O.of, at: [O.at[0] + Math.cos(n0) * h, O.at[1] + Math.sin(n0) * h], dir: n0 + Math.PI }; };
        for (const h of list) { const d = f - h.f; if (d === 0) pin(A, way(0), HARD, 40); else if (d < 0 && d >= -5) { const fast = s.effort === "light" ? 0.6 : 1, h2 = [0, 0.12, 0.26, 0.39, 0.5, 0.57][-d]! * fast, w2 = way(h2); pin(A, { ...w2, at: [w2.at[0] - 0.018 * d * d * fast * Math.sin(O.dir ?? 90 * D) * 0.5, w2.at[1]], dir: w2.dir! + [0, 9, 20, 32, 43, 52][-d]! * D * fast }, [0, 24, 14, 9, 6, 4][-d]!, [0, 14, 8, 6, 4, 3][-d]!); } else if (d === 1) pin(A, way(0.012), 60, 30); else if (d === 3) pin(A, way(0.05), 8, 8); const heavy = s.effort === "heavy"; if (d >= -5 && d <= 8) m.lean = bow(O.of < 0 ? O.at[1] : 9); const back = heavy ? -13 : -Math.round(0.36 * STROKE[s.effort ?? "light"] * FPS); if (Math.abs(Math.sin(O.dir ?? 90 * D)) < 0.5 && Math.abs(d - back) <= 1) { const n0 = O.dir!; pin(A, { of: O.of, at: [O.at[0] + Math.cos(n0) * 0.33, O.at[1] + 0.2], dir: n0 + Math.PI + 70 * D }, 20, 6); /* against a wall the arm goes up, not back into the chest */ if (d >= -12) strain = Math.max(strain, E.strain); continue; } if (heavy && d < -9 && d > -20) { m.lean = -0.06; if (O.of < 0 && Math.abs(d - back) <= 1) { pin(A, { of: -1, at: [stand + 0.02, shoulder + 0.62], dir: (O.dir ?? 90 * D) + Math.PI + 118 * D }, 16, 5); continue; } } if (Math.abs(d - back) <= 1) { const n0 = O.dir ?? 90 * D, big = s.effort === "heavy" ? 0.75 : s.effort === "firm" ? 0.6 : 0.34; pin(A, { of: O.of, at: [O.at[0] + Math.cos(n0) * big - 0.09 * big * 2, O.at[1] + Math.sin(n0) * big], dir: n0 + Math.PI + 62 * D }, 20, 3); } if (d >= -7 && d <= 3) m.calm = d >= -2 && d <= 1 ? 0.1 : 0.3; if (d >= -12 && d <= 6) strain = Math.max(strain, E.strain); }
        m.high = 1; m.push = [0, 0];
      }
    }
    if (!at) { const l = s?.look ?? s?.go ?? s?.reach?.[0]?.[2] ?? next?.look ?? next?.do?.[2] ?? next?.keep[0]?.[2]; if (l && l !== "ground") { const O = spot(l); at = O.of < 0 ? O.at : null; if (!at) { const th = T[O.of]!; const r2 = turnBy(O.at, th.at[2] * D); at = [th.at[0] + r2[0], th.at[1] + r2[1]]; } } } else if (s?.do) { const O = spot(s.do[2]); if (O.of >= 0) { const th = T[O.of]!, r2 = turnBy(O.at, th.at[2] * D); at = [th.at[0] + r2[0], th.at[1] + r2[1]]; } }
    M.push(m); look.push(at); effort.push(strain); lane.push(lay_); shape.push(sh);
  }
  function where0(a: Spot): P2 { return a.at; }
  // ---- a first guess: standing, hands hanging, things where they are or where they are asked to be
  const q0 = new Float64Array(N * L.n), ground = -Math.min(...b.sole.map((s) => s[1])); let last = T.map((th) => [th.at[0], th.at[1], th.at[2] * D] as [number, number, number]);
  for (let f = 0; f < N; f++) { const o = f * L.n; const q = parts.find((v) => f >= v.from && f < v.to), stand = M[f]!.walk?.hips ?? (q ? q.stand : f < parts[0]!.from ? stands[0]! : parts.at(-1)!.stand), feet = M[f]!.feet.map((v) => v.x); q0[o] = stand; q0[o + 1] = hip - (1 - Math.sqrt(0.9965 ** 2 - wide ** 2)); feet.forEach((x, k) => { q0[o + 3 + 3 * k] = x; q0[o + 4 + 3 * k] = ground; }); const m = M[f]!; last = last.map((v, k) => { const p = m.pins.find((z) => z.spot.of === k && z.to.of < 0 && z.w >= HARD * 0.4); const dir = m.pins.find((z) => z.spot.of === k && z.along !== undefined && z.to.dir !== undefined && z.to.of < 0); const a0 = dir ? dir.to.dir! - (dir.spot.dir ?? 0) : v[2], a = a0 - 2 * Math.PI * Math.round((a0 - v[2]) / (2 * Math.PI)); /* the short way round */ if (!p) return [v[0], v[1], a]; const r = turnBy(p.spot.at, a); return [p.to.at[0] - r[0], p.to.at[1] - r[1], a]; }); last.forEach((v, k) => v.forEach((x, i) => { q0[o + L.THING + 3 * k + i] = x; })); for (let h = 0; h < 2; h++) { const s = m.hands[h]; const p = s && m.grip[h]! >= 1 ? where(q0, o, s) : [stand + 0.1, shoulder - reach - 0.1]; q0[o + 9 + 3 * h] = p[0]!; q0[o + 10 + 3 * h] = p[1]!; q0[o + 11 + 3 * h] = s && m.grip[h]! >= 1 ? clamp((s.dir ?? 1.2) + (s.of < 0 ? 0 : q0[o + L.THING + 3 * s.of + 2]!), 0.1, 1.7) : 0.15; } }
  return { M, q0, plan: { moments: M, stages: parts.map((v) => ({ id: v.stage.id, from: v.from, to: v.to })), beats: beats.sort((x, y) => x.t - y.t), stand: stands.at(-1)!, steps: parts.flatMap((v) => v.walk ? v.walk.lands.map((k) => v.from + k) : []), look, effort, shape, lane } };
}
const smoother = (u: number): number => { const v = clamp(u); return v * v * (3 - 2 * v); };

/** The parts between two walks, each as a small program of its own: what is carried there is in the hand from the beginning. */
function chapters(p: Program, w: World): Array<{ p: Program; w: World; go?: string }> {
  const out: Array<{ stages: Stage[]; go?: string; held: Set<string> }> = [{ stages: [], held: new Set() }]; for (const s of p.stages) if (s.go) out.push({ stages: [], go: s.go, held: new Set(s.keep.filter(([, r]) => r === "hold").map(([, , o]) => o.split(".")[0]!)) }); else out.at(-1)!.stages.push(s);
  return out.map((c) => ({ p: { ...p, stages: c.stages }, w: { ...w, things: w.things.map((t) => { const { carried, ...rest } = t; void carried; return c.go === undefined ? t : { ...rest, ...(c.held.has(t.id) ? { carried: true as const } : {}) }; }) }, ...(c.go === undefined ? {} : { go: c.go }) }));
}
/** A program with walks in it: for every place the best distance is found alone, then the whole way is solved as one movement. */
function journey(p: Program, w: World, b: Body, opt: Parameters<typeof plan>[3]): Plan {
  const at = (name: string): number => { const [a, f] = name.split("."); const t = w.things.find((q) => q.id === a), v = t?.has[f!]; if (t && v) return t.at[0] + turnBy(v.at, t.at[2] * D)[0]; const q = w.places.find((z) => z.id === a); if (!q) throw new Refusal("BAD_VALUE", `there is no "${name}" to go to`); return q.at[0]; };
  const stands: number[] = []; const forward = (name: string): void => { if (stands.length > 1 && stands.at(-1)! < stands.at(-2)! - 0.05) throw new Refusal("OUT_OF_REACH", `"${name}" is ${(stands.at(-2)! - stands.at(-1)!).toFixed(2)} legs behind the person; nobody walks back`); }; for (const c of chapters(p, w)) { const x = c.go === undefined ? opt.around : at(c.go); if (!c.p.stages.length) { stands.push(x); forward(c.go ?? ""); continue; } const s = plan(c.p, c.w, b, { ...opt, around: x, rounds: opt.rounds ?? 24, rough: true }); stands.push(s.stand); forward(c.go ?? ""); }
  const l = lay(p, w, b, stands, WIDE, opt.seed ?? 1), first = solve(b, l.M, l.q0, { first: false, last: false }, opt.rounds ?? 24), s = solve(b, l.M, first.q, { first: false, last: false }, 40, true); const stage = l.plan.stages.findLast((v) => s.at >= v.from)?.id ?? ""; opt.tried?.({ stand: stands.at(-1)!, miss: s.miss, stage, cost: s.cost });
  if (!opt.loose && s.miss >= MISS) throw new Refusal("OUT_OF_REACH", `${p.name}: from one place to the next ${s.miss.toFixed(2)} legs are missing, in "${stage}"`); return { ...l.plan, solved: s };
}

/** Finds the place to stand and the whole movement. Throws a Refusal with a reason when this body cannot do it. */
export function plan(p: Program, w: World, b: Body, opt: { seed?: number; around: number; stands?: readonly number[]; /** For looking at what goes wrong: give the best try although it misses. */ loose?: boolean; rounds?: number; /** Only the place to stand matters. */ rough?: boolean; /** Told about each place tried. */ tried?: (t: { stand: number; miss: number; stage: string; cost: number }) => void }): Plan {
  const no = check(p, w); if (no.length) throw new Refusal("BAD_VALUE", no.join("; ")); if (p.stages.some((s) => s.go)) return journey(p, w, b, opt); const tries: Plan[] = []; let why = Infinity;
  for (const d of opt.stands ?? [0.45, 0.6, 0.75, 0.9]) { const l = lay(p, w, b, [opt.around - d], WIDE, opt.seed ?? 1); const s = solve(b, l.M, l.q0, { first: false, last: false }, opt.rounds ?? 24); opt.tried?.({ stand: d, miss: s.miss, stage: l.plan.stages.findLast((v) => s.at >= v.from)?.id ?? "", cost: s.cost }); tries.push({ ...l.plan, solved: s }); why = Math.min(why, s.miss); }
  // a first solution is not finished: the calmest place is worked out to the end before it is judged, then the next one
  for (const t of tries.filter((v) => opt.loose || v.solved.miss < NEARLY).sort((x, y) => x.solved.cost - y.solved.cost)) { if (opt.rough && t.solved.miss < MISS) return t; const done = { ...t, solved: solve(b, t.moments, t.solved.q, { first: false, last: false }, 40, true) }; if (opt.loose || done.solved.miss < MISS) return done; why = Math.min(why, done.solved.miss); }
  throw new Refusal("OUT_OF_REACH", `no place to stand from which ${p.name} can be done: ${why.toFixed(2)} legs are missing${tries.length ? `, in "${((t) => t.stages.findLast((v) => t.solved.at >= v.from)?.id ?? "")(tries.reduce((x, y) => (y.solved.miss < x.solved.miss ? y : x)))}"` : ""}`);
}
export { arm, FPS };
