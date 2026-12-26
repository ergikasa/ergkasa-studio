/**
 * Motion engine (draft). Goals -> skills -> erkasa.humanoid/1 channels, at a fixed step, deterministically.
 *
 *   planner   turns a goal into the steps it needs from the present state (seated: stand up first; behind: turn)
 *   skill     gives a target pose: pelvis, both feet, and the upper-body channels
 *   inertia   when the skill changes at ANY moment, the difference to the last pose (value and speed) dies out
 *             smoothly on top of the new skill: every skill can follow or interrupt every other one
 *   feet      a foot that carries weight is locked to the floor; the legs are solved to it (two-bone IK)
 *   life      breathing, blinks, weight shifts and small stride differences on top, seeded, never a loop
 */
import { unfold } from "./compose.ts";
import { GESTURES, OPEN, REACTIONS, isPlain, ask, askTalk, dance, type Asked, type Dance, type Gesture, type PlainGesture } from "./gestures.ts";
import { Refusal, checkGoal, known, skill, type Accompany, type Outcome } from "./skills.ts";
import { makeMove, type Made, type Move } from "./moves.ts";
import { kneeling } from "./legs.ts";
import { D, clamp, cyclic, drift, hash01, keys, lerp, smooth, span } from "./math.ts";
import { GAITS, type Body, type Gait, type Goal, type MotionFrame, type Prop, type PropFrame, type Script } from "./types.ts";

export const STEP = 1 / 60;
/** How fast a gesture dies out when it is cut. */
const FADE = 0.4;
/** A gesture that stays until it is told to end. */
const KEPT = 1e6;
/** Seconds to turn the body halfway to the viewer. */
const TURN = 0.3;
const faces = (d: string): boolean => ["idle", "look", "talk", "react", "play", "lower_hand", "look_ahead", "face_viewer"].includes(d) || (isPlain(d) && !["dodge", "push", "pull", "flail"].includes(d));
/** The steepest way into the picture a body drawn from the side can walk, and how fast it turns into it (degrees, per second). */
export const STEEP = 32;
const BEND = 70;
/** Straight towards the viewer or away: how far off that line the drawing still fits (degrees), seconds to turn into it, and the angles of the bodies drawn for it. */
const STRAIGHT = 16, VEER = 0.42, FRONT = 90, BACK = -90;
/** Gravity for objects, legs per second squared. */
const FALL = 9;
interface GaitData { hz: number; stance: number; flight: number; lean: number; arm: number[]; hip: Array<[number, number]>; knee: Array<[number, number]>; foot: Array<[number, number]> }
export interface GaitLibrary { gaits: Record<Gait, GaitData> }
type Upper = Record<"spine" | "head" | "armL" | "armR" | "elL" | "elR" | "wrL" | "wrR" | "shrug" | "twL" | "twR" | "turn" | "roll" | "outL" | "outR", number>;
type Limb = [upper: number, elbow: number, wrist: number, twist: number];
interface Foot { x: number; y: number; a: number }
interface Pose { px: number; py: number; f: [Foot, Foot]; u: Upper; yaw: number }
type Step =
  | { k: "stand"; sec: number; pitch?: number; as?: string }
  | { k: "dance"; sec: number; bpm: number; move?: Dance }
  | { k: "handshake"; x: number; y: number; at: number; sec: number }
  | { k: "hug"; x: number; at: number; sec: number }
  | { k: "gait"; g: number; sec: number; until?: number; /** The place in depth the walk leads to. */ to?: { x: number; z: number }; /** Seen from the front (1) or from behind (-1). */ view?: 1 | -1 }
  | { k: "brake" }
  | { k: "turn"; dir: 1 | -1 }
  | { k: "bend"; hold: number }
  | { k: "jump"; h: number; travel: number }
  | { k: "sit"; x: number; h: number; sec: number }
  | { k: "rise" }
  | { k: "take"; id: string; at?: number; as?: string }
  | { k: "steps"; by: number; pace: number }
  | { k: "mouth"; tip: number; times: number; as: string }
  | { k: "drop" }
  | { k: "throw"; x: number; y: number; at: number }
  | { k: "place"; x: number; y: number; at?: number }
  | { k: "point"; x: number; y: number; sec: number };
/** A gesture lying over the body: when it began, how long it lasts, which arm leads. */
interface Layer { name: string; ask: (t: number) => Asked; n0: number; sec: number; in: number; out: number; lead: 0 | 1; over: boolean; goal: object; cut?: number; /** The forearm turns before the arm goes up, and turns back last. */ early?: true }
interface State {
  /** Depth. The skills know only a line; `shift` = place on the line minus place in the world, `way` = angle of the line in degrees. */ deep: boolean; z: number; shift: number; way: number; /** Walking to the viewer (1) or away (-1): wanted, how far turned into it, and the angle of that way. */ view: -1 | 0 | 1; seen: -1 | 0 | 1; veer: number; aim2: number;
  layers: Layer[]; /** Hip shift the gestures ask for; the seat; how late the last meeting was. */ low: [number, number]; /** Turned to the viewer: wanted, and where it is now (0..1). */ face: 0 | 1; open: number; seat: number; late: number; fist: number;
  n: number; x: number; dir: 1 | -1; g: number; ph: number; vx: number; seated: boolean; h0: number;
  /** The hands layer: what is carried, how much the carrying pose and the reach to a point own the arm, how closed the hand is. */
  props: Record<string, PropFrame & { grip: number; /** In the air: where and how fast it left, and when. */ fly?: { x: number; y: number; vx: number; vy: number; n: number } }>; /** How far the held object is tipped to the mouth. */ tip: number; held: string | null; hand: 0 | 1; carry: number; reach: { x: number; y: number; w: number; /** Angle of the hand: 0 hangs down over the object, positive comes from the side. */ tilt: number; /** The arm goes up in front and over the head, not round the back. */ over?: true } | null; point: { x: number; y: number; w: number } | null; stay: number; curl: number; /** How much the free hand leans on its knee. */ brace: number; aim: { x: number; y: number };
  off: [[number, number], [number, number]]; lock: [{ j: number; x: number } | null, { j: number; x: number } | null];
  last: Pose; prev: Pose; res: number[]; resv: number[]; t0: number; from: Pose; braking: boolean; free: [number, number]; cyc: number; y: number; brk: number;
}
const U0: Upper = { spine: 0, head: 0, armL: 0, armR: 0, elL: 9, elR: 9, wrL: 4, wrR: 4, shrug: 0, twL: 0, twR: 0, turn: 0, roll: 0, outL: 0, outR: 0 };
const UK = Object.keys(U0) as Array<keyof Upper>;
const flat = (p: Pose): number[] => [p.px, p.py, p.f[0].x, p.f[0].y, p.f[0].a, p.f[1].x, p.f[1].y, p.f[1].a, ...UK.map((k) => p.u[k])];
const unflat = (v: number[], yaw: number): Pose => ({ px: v[0]!, py: v[1]!, f: [{ x: v[2]!, y: v[3]!, a: v[4]! }, { x: v[5]!, y: v[6]!, a: v[7]! }], u: Object.fromEntries(UK.map((k, i) => [k, v[8 + i]!])) as Upper, yaw });
const WALK_LABEL = GAITS;
const TAU = 2 * Math.PI;
/** How far the hands turn when an object goes from one person to the other: each comes from its own side. */
export const HANDOVER = 42;
/** The same for a handshake, and how far from the middle each one stands for a hug. */
export const SHAKE = 66, HUG = 0.23;

export class MotionEngine {
  private readonly curves: Record<string, (p: number) => number> = {};
  private readonly soleH: number;
  private readonly body: Body;
  private readonly lib: GaitLibrary;
  private readonly seed: number;
  private readonly moves = new Map<string, Made>();
  constructor(body: Body, lib: GaitLibrary, seed = 1) {
    this.body = body; this.lib = lib; this.seed = seed;
    for (const g of GAITS) for (const j of ["hip", "knee", "foot"] as const) this.curves[`${g}.${j}`] = cyclic(lib.gaits[g][j]);
    this.soleH = -Math.min(...body.sole.map((s) => s[1]));
  }

  /** Learns a move made of key poses, for this body. Throws a Refusal when the body cannot do it; says what it put right. */
  learn(move: Move): Made { const m = makeMove(move, this.body); this.moves.set(move.name, m); return m; }
  /** A learnt move by its name. */
  private made(name: unknown): Made { const m = this.moves.get(String(name)); if (!m) throw new Refusal("UNKNOWN", `the move "${String(name)}" has not been learnt`); return m; }

  /** The whole script as frames at 60 per second. Throws when any goal cannot be carried out: a film never hides a gap. */
  run(script: Script, x0 = 0, facing: "left" | "right" = "right", props: Record<string, Prop> = {}): MotionFrame[] {
    const r = this.perform(script, x0, facing, props); const bad = r.report.find((o) => o.status === "failed"); if (bad) throw new Refusal(bad.code!, `goal ${bad.index + 1} (${bad.do}): ${bad.message}`); return r.frames;
  }
  /** Checks the whole script without moving. Empty: every goal is known, built and has sensible values. */
  check(script: Script): Outcome[] {
    return this.parts(script).flatMap((q) => this.wrong(q) ?? []);
  }
  /** The script with its compositions unfolded; every part remembers which line it came from. */
  private parts(script: Script): Array<{ goal: Script[number]; index: number; of?: string }> { return script.flatMap((g, index) => { const u = unfold(g); return u.map((goal) => ({ goal, index, ...(u[0] !== g ? { of: String(g.do) } : {}) })); }); }
  private wrong(q: { goal: Script[number]; index: number; of?: string }): Outcome | null { try { if (q.of) known(q.of); checkGoal(q.goal, this.body); if (q.goal.do === "play") this.made(q.goal.move); if (q.goal.with?.do === "play") this.made(q.goal.with.move); return null; } catch (e) { if (!(e instanceof Refusal)) throw e; return { index: q.index, do: String(q.goal.do), ...(q.of ? { of: q.of } : {}), status: "failed", code: e.code, message: e.message }; } }
  /**
   * Performs the script and says what became of every goal. `ok` is true only when each one was done as asked (or cut on
   * purpose). With `stop` (default) a script with a goal that cannot be done is not started; with `skip` the rest is played.
   */
  perform(script: Script, x0 = 0, facing: "left" | "right" = "right", props: Record<string, Prop> = {}, onError: "stop" | "skip" = "stop", z0?: number): { frames: MotionFrame[]; report: Outcome[]; ok: boolean } {
    const parts = this.parts(script); let bad = 0; const report: Outcome[] = parts.map((q) => { const w = this.wrong(q); if (w) bad++; return w ?? { index: q.index, do: q.goal.do, ...(q.of ? { of: q.of } : {}), status: "not_started" }; });
    const extra: Outcome[] = []; const end = (frames: MotionFrame[]): { frames: MotionFrame[]; report: Outcome[]; ok: boolean } => { const all = [...report, ...extra].sort((a, b) => a.index - b.index); return { frames, report: all, ok: all.every((o) => o.status === "done" || o.status === "cut") }; };
    if (bad && onError === "stop") return end([]);
    const dir = facing === "right" ? 1 : -1; const y = this.standY(0);
    const rest: Pose = { px: x0, py: y, f: [{ x: x0 - 0.03 * dir, y: this.soleH, a: 0 }, { x: x0 + 0.03 * dir, y: this.soleH, a: 0 }], u: { ...U0 }, yaw: 90 * dir };
    const s: State = { deep: z0 !== undefined || script.some((g) => "z" in g && g.z !== undefined) || Object.values(props).some((q) => q.z !== undefined), z: z0 ?? 0, shift: 0, way: 0, view: 0, seen: 0, veer: 0, aim2: 0, n: 0, x: x0, dir, g: 0, ph: 0.3, vx: 0, seated: false, h0: 0, off: [[0, 0], [0, 0]], lock: [null, null], last: rest, prev: rest, res: flat(rest).map(() => 0), resv: flat(rest).map(() => 0), t0: 0, from: rest, layers: [], low: [0, 0], face: 0, open: 0, seat: 0, late: 0, fist: 0, props: Object.fromEntries(Object.entries(props).map(([k, q]) => [k, { ...q, a: 0, held: false }])), held: null, hand: 1, carry: 0, tip: 0, reach: null, point: null, stay: 0, curl: 0, brace: 0, aim: { x: 0, y: 0 }, braking: false, free: [0, 0], cyc: 0, y, brk: 0 };
    const out: MotionFrame[] = [];
    for (const [i, { goal: asked, index }] of parts.entries()) {
      const goal = s.shift && "x" in asked && typeof asked.x === "number" && !(asked.do === "go" && asked.z !== undefined) ? { ...asked, x: asked.x + s.shift } : asked; // places are given in the world
      const line = report[i]!; if (line.status === "failed") continue; line.from = s.n * STEP;
      const end_ = goal.cut === undefined ? Infinity : s.n + Math.round(goal.cut / STEP); this.moved = null; s.late = 0;
      try {
        if (goal.with) this.over(s, goal.with, goal); let reached = false;
        for (let guard = 0; guard < 12 && s.n < end_; guard++) {
          const st = this.next(goal, s, guard); if (!st) { reached = true; break; }
          this.enter(s, st);
          while (s.n < end_) { const f = this.step(s, st); out.push(f.frame); if (f.done) break; }
        }
        if (s.n >= end_) { line.status = "cut"; for (const l of s.layers) if (l.goal === goal) l.cut ??= s.n; }
        else { if (!reached) throw new Refusal("NOT_REACHED", "the goal was not reached"); this.confirm(goal, s); line.status = "done"; const own = skill(goal.do); if (s.late > 0.05) { line.status = "partial"; line.code = "LATE"; line.message = `met ${s.late.toFixed(2)} s after the agreed moment`; } else if (own?.status === "partial") line.message = own.why!; }
        const w = goal.with && s.layers.find((l) => l.goal === goal && l.over); if (goal.with) extra.push(w && w.cut === undefined && (s.n - w.n0) * STEP < w.in ? { index, do: goal.with.do, over: true, status: "failed", code: "NO_MORE_TIME", message: "the movement under it ended before the gesture could be seen" } : { index, do: goal.with.do, over: true, status: line.status === "cut" ? "cut" : "done" });
      } catch (e) {
        if (!(e instanceof Refusal)) throw e; line.status = "failed"; line.code = e.code; line.message = e.message; for (const l of s.layers) if (l.goal === goal) l.cut ??= s.n;
        if (onError === "stop") { line.to = s.n * STEP; return end(out); }
      }
      line.to = s.n * STEP;
    }
    const tail = Math.max(0, ...s.layers.filter((l) => l.sec < KEPT || l.cut !== undefined).map((l) => (l.cut === undefined ? l.n0 + l.sec / STEP : Math.min(l.n0 + l.sec / STEP, l.cut + FADE / STEP)) - s.n)); // the hands come down before the film ends
    if (tail > 0 && s.g < 1e-3) { const st: Step = { k: "stand", sec: Math.min(tail * STEP, 1.2) }; this.enter(s, st); for (;;) { const f = this.step(s, st); out.push(f.frame); if (f.done) break; } }
    return end(out);
  }
  /** After a goal: is the world as the goal wanted it? A movement that ran without its effect is not done. */
  private confirm(goal: Goal, s: State): void {
    const off = (m: string): never => { throw new Refusal("NOT_REACHED", m); };
    if (goal.do === "go" && goal.z !== undefined) { const d = Math.hypot(s.x - s.shift - goal.x, s.z - goal.z); if (d > 0.35) off(`stopped ${d.toFixed(2)} legs from the place`); return; }
    if (goal.do === "go" && Math.abs(s.x - goal.x) > 0.35) off(`stopped ${Math.abs(s.x - goal.x).toFixed(2)} legs from the place`);
    if (goal.do === "sit" && !s.seated) off("is not sitting"); if (goal.do === "stand_up" && s.seated) off("is still sitting");
    if ((goal.do === "pick_up" || goal.do === "receive" || goal.do === "catch") && s.held !== goal.id) off(`does not hold "${goal.id}"`); if ((goal.do === "put_down" || goal.do === "give" || goal.do === "drop" || goal.do === "throw") && s.held) off("still holds the object");
  }
  /** Lays a gesture over the body from now on. */
  private over(s: State, g: Extract<Goal, { do: PlainGesture | "react" | "talk" | "play" }> | Accompany, goal: Goal, body = false): Layer {
    const talk = g.do === "talk"; const own = g.do === "play" ? this.made(g.move) : null; const d: Gesture = own ? { in: own.in, out: own.out, sec: own.sec, hands: own.hands, seated: !!own.move.sitting } : talk ? { in: 0.3, out: 0.5, sec: 2, hands: 1, seated: true } : GESTURES[g.do === "react" ? REACTIONS[g.feeling]! : g.do as PlainGesture];
    if (own?.low && !body) throw new Refusal("NOT_OVER", `"${own.move.name}" goes down to the floor: not while doing something else`);
    if (d.hands === 2 && s.held) throw new Refusal("HAND_FULL", `"${g.do}" needs both hands; one holds "${s.held}"`);
    const after = "after" in g ? g.after ?? 0 : 0; const near = s.dir > 0 ? 1 : 0; const lead = (s.held && s.hand === near ? 1 - near : near) as 0 | 1; if (own && s.held && s.hand === near && own.hands) throw new Refusal("HAND_FULL", `"${own.move.name}" needs the hand that holds "${s.held}"`); if (own && s.seated && !own.move.sitting) throw new Refusal("NOT_OVER", `"${own.move.name}" cannot be done sitting`); const seed = this.seed * 31 + s.n; const sec = "keep" in g && g.keep ? KEPT : ("sec" in g ? g.sec : undefined) ?? d.sec;
    const l: Layer = { name: g.do === "react" ? `react ${g.feeling}` : own ? own.move.name : g.do, ask: own ? own.ask : talk ? askTalk(sec, seed, g.energy ?? 0.9, g.beats, g.near) : ask(d, seed, OPEN[(g.do === "react" ? REACTIONS[g.feeling]! : g.do) as keyof typeof OPEN]), n0: s.n + Math.round(after / STEP), sec, in: d.in, out: d.out, lead, over: !body, goal, ...(own ? { early: true as const } : {}) }; s.layers.push(l); return l;
  }

  // ------------------------------------------------------------------------------------------------ planner
  /** The next step towards the goal from where the character is now; null when the goal is reached. */
  private next(goal: Goal, s: State, i: number): Step | null {
    if (s.seated && !(goal.do === "sit" ? Math.abs(goal.x - s.seat) < 0.15 : skill(goal.do)?.seated)) return { k: "rise" };
    if (s.view && goal.do === "go" && goal.z !== undefined && s.g < 1e-3 && Math.hypot(goal.x - (s.x - s.shift), goal.z - s.z) < 0.16) return null; // arrived: whoever comes next decides whether to turn
    const deep = goal.do === "go" && goal.z !== undefined ? this.straight(goal.x, goal.z, s) : null;
    const low = goal.do === "play" && this.made(goal.move).low, front_ = faces(goal.do) && !low; // whoever kneels is drawn from the side
    if (s.view && s.view !== deep?.view && !(goal.do === "idle" && s.view < 0)) { if (s.g >= 1e-3) return { k: "brake" }; const front = s.view > 0; s.view = 0; if (!front || !front_) { s.face = 0; return { k: "stand", sec: VEER, as: "face_side" }; } }
    if (deep) {
      if (deep.view !== s.view) { if (s.g >= 1e-3) return { k: "brake" }; if (deep.view < 0 && s.face) { s.face = 0; return { k: "stand", sec: TURN, as: "face_side" }; } s.view = s.seen = deep.view; s.face = deep.view > 0 ? 1 : 0; s.aim2 = Math.atan2(deep.z - s.z, (deep.x - (s.x - s.shift)) * s.dir) / D; return { k: "stand", sec: VEER, as: deep.view > 0 ? "face_viewer" : "turn_away" }; }
      const st = this.travel(s.x + s.dir * Math.hypot(deep.x - (s.x - s.shift), deep.z - s.z), (goal as Extract<Goal, { do: "go" }>).gait, s, 0.12); if (st) return st.k === "gait" ? { ...st, to: { x: deep.x, z: deep.z }, view: deep.view } : st;
    }
    if (s.face && !front_ && !s.view) { s.face = 0; return { k: "stand", sec: TURN, as: "face_side" }; } // everything else is drawn from the side
    const still = s.g < 1e-3;
    if (goal.do === "move") return i > 0 && s.n > 0 && this.moved === goal ? ((this.moved = null), null) : ((this.moved = goal), { k: "gait", g: GAITS.indexOf(goal.gait), sec: goal.sec });
    if (!still && goal.do !== "go" && goal.do !== "sit" && goal.do !== "pick_up" && goal.do !== "put_down" && goal.do !== "give" && goal.do !== "handshake" && goal.do !== "hug") return { k: "brake" };
    const once = (st: Step): Step | null => (this.moved === goal ? ((this.moved = null), null) : ((this.moved = goal), st));
    switch (goal.do) {
      case "idle": return once({ k: "stand", sec: goal.sec });
      case "look": return once({ k: "stand", sec: goal.sec, pitch: goal.pitch });
      case "stop": return null;
      case "stand_up": return null;
      case "turn": { const d = goal.to === "right" ? 1 : -1; return d === s.dir ? null : { k: "turn", dir: d }; }
      case "bend": return once({ k: "bend", hold: goal.hold });
      case "jump": return once({ k: "jump", h: goal.height, travel: goal.travel });
      case "go": {
        if (goal.z === undefined) return this.travel(goal.x, goal.gait, s); const dx = goal.x - (s.x - s.shift), dz = goal.z - s.z, d = Math.hypot(dx, dz); if (d < 0.12 && still) return null;
        if (d > 0.5 && Math.abs(dz) > Math.abs(dx) * Math.tan((STEEP + 1) * D)) throw new Refusal("NEEDS_VIEW", `going ${Math.abs(dz).toFixed(1)} legs ${dz > 0 ? "away" : "nearer"} on only ${Math.abs(dx).toFixed(1)} legs of way is steeper than ${STEEP} degrees: this body is not drawn walking ${dz > 0 ? "away from" : "towards"} the viewer`);
        const st = this.travel(s.x + (Math.sign(dx) || s.dir) * d, goal.gait, s, 0.12); return st && st.k === "gait" ? { ...st, to: { x: goal.x, z: goal.z } } : st;
      }
      case "point": return once({ k: "point", x: goal.x, y: goal.y, sec: goal.sec });
      case "face_viewer": s.face = 1; return once({ k: "stand", sec: TURN + 0.05, as: goal.do });
      case "face_side": return this.moved === goal || !(s.face || s.open) ? ((this.moved = null), null) : ((this.moved = goal), (s.face = 0), { k: "stand", sec: TURN, as: goal.do });
      case "look_ahead": case "lower_hand": { if (this.moved === goal) { this.moved = null; return null; } const head = goal.do === "look_ahead"; const kept = s.layers.filter((l) => l.sec >= KEPT && l.cut === undefined && (skill(l.name)?.group === "head") === head); if (!kept.length) throw new Refusal("NOTHING_KEPT", head ? "the head is not being kept turned" : "no hand is being kept up"); for (const l of kept) l.cut = s.n; this.moved = goal; return { k: "stand", sec: 0.45, as: goal.do }; }
      case "step": return once({ k: "steps", by: goal.by, pace: goal.pace ?? 1 });
      case "drink": case "eat": if (!s.held) throw new Refusal("HANDS_EMPTY", `there is nothing in the hand to ${goal.do}`); return once({ k: "mouth", tip: goal.do === "drink" ? 58 : 0, times: goal.times ?? 1, as: goal.do });
      case "drop": if (this.moved !== goal && !s.held) throw new Refusal("HANDS_EMPTY", "there is nothing in the hand"); return once({ k: "drop" });
      case "throw": {
        if (this.moved === goal) { this.moved = null; return null; } if (!s.held) throw new Refusal("HANDS_EMPTY", "there is nothing in the hand"); const far = Math.abs(goal.x - s.x); if (far < 1 || far > 9) throw new Refusal("OUT_OF_REACH", `cannot throw ${far.toFixed(1)} legs far (1 to 9)`);
        const d = Math.sign(goal.x - s.x); if (s.dir !== d) return { k: "turn", dir: d as 1 | -1 }; this.moved = goal; return { k: "throw", x: goal.x, y: goal.y, at: goal.at };
      }
      default: {
        if (this.moved === goal) { this.moved = null; return null; } if (!("sec" in goal) && goal.do !== "react" && goal.do !== "play" && !(goal.do in GESTURES)) return null; if ("to" in goal && goal.do === "look_side" && goal.to && (goal.to === "right") !== (s.dir > 0)) throw new Refusal("IMPOSSIBLE", `looking ${goal.to} is away from the camera when facing ${s.dir > 0 ? "right" : "left"}: there is no head drawn from behind`); const l = this.over(s, goal as Extract<Goal, { do: PlainGesture | "react" | "talk" | "play" }>, goal, true); this.moved = goal; return { k: "stand", sec: l.sec >= KEPT ? l.in + 0.1 : low ? l.sec : l.sec - l.out * 0.75, as: l.name }; // the hands are still coming down when the next goal begins
      }
      case "dance": if (s.held) throw new Refusal("HAND_FULL", `"dance" needs both hands; one holds "${s.held}"`); return once({ k: "dance", sec: goal.sec, bpm: goal.bpm ?? 112, ...(goal.move ? { move: goal.move } : {}) });
      case "handshake": case "hug": {
        if (this.moved === goal) { this.moved = null; return null; } if (s.held && (goal.do === "hug" || s.hand === (goal.x > s.x ? 1 : 0))) throw new Refusal("HAND_FULL", `"${goal.do}" needs the hand that holds "${s.held}"`);
        const d = Math.sign(goal.x - s.x) || s.dir; const spot = goal.x - d * (goal.do === "hug" ? HUG : this.clasp(goal.y));
        const way = !still || Math.abs(spot - s.x) > 0.07 ? this.travel(spot, undefined, s, 0.07) : null; if (way) return way; if (s.dir !== d) return { k: "turn", dir: d as 1 | -1 };
        this.moved = goal; return goal.do === "hug" ? { k: "hug", x: goal.x, at: goal.at, sec: goal.sec ?? 1.6 } : { k: "handshake", x: goal.x, y: goal.y, at: goal.at, sec: goal.sec ?? 1.3 };
      }
      case "receive": case "catch": { if (this.moved === goal) { this.moved = null; return null; } const q = s.props[goal.id]; if (!q) throw new Refusal("NO_SUCH_OBJECT", `there is no "${goal.id}"`); if (s.deep) q.z = s.z; if (s.held) throw new Refusal("HAND_FULL", `the hand holds "${s.held}"`); this.within(goal.y, q.grip, HANDOVER); if (Math.abs((goal.x - s.x) * s.dir - this.stoop(goal.y, q.grip, HANDOVER).ahead) > 0.2) throw new Refusal("OUT_OF_REACH", "the hand does not reach the place from here"); q.x = goal.x; q.y = goal.y; return once({ k: "take", id: goal.id, at: goal.at, as: goal.do }); }
      case "pick_up": case "put_down": case "give": {
        if (this.moved === goal) { this.moved = null; return null; }
        if (goal.do === "pick_up" && !s.props[goal.id]) throw new Refusal("NO_SUCH_OBJECT", `there is no "${goal.id}"`); if (goal.do === "pick_up" && s.held) throw new Refusal("HAND_FULL", `the hand holds "${s.held}"`);
        if (goal.do !== "pick_up" && !s.held) throw new Refusal("HANDS_EMPTY", "there is nothing in the hand");
        if (goal.do === "pick_up" && s.deep && Math.abs((s.props[goal.id]!.z ?? 0) - s.z) > 0.2) throw new Refusal("OUT_OF_REACH", `"${goal.id}" is ${Math.abs((s.props[goal.id]!.z ?? 0) - s.z).toFixed(1)} legs ${(s.props[goal.id]!.z ?? 0) > s.z ? "further away" : "nearer"}: go there first`);
        if (goal.do === "pick_up") this.within(s.props[goal.id]!.y, s.props[goal.id]!.grip); else this.within(goal.y, s.props[s.held!]!.grip, goal.do === "give" ? HANDOVER : 0);
        const at = goal.do === "pick_up" ? s.props[goal.id]! : goal; const d = Math.sign(at.x - s.x) || s.dir; const spot = at.x - d * (this.stoop(at.y, goal.do === "pick_up" ? s.props[goal.id]!.grip : s.props[s.held!]!.grip, goal.do === "give" ? HANDOVER : 0).ahead - 0.02);
        const way = !still || Math.abs(spot - s.x) > 0.07 ? this.travel(spot, undefined, s, 0.07) : null; if (way) return way;
        if (s.dir !== d) return { k: "turn", dir: d as 1 | -1 };
        this.moved = goal; return goal.do === "pick_up" ? { k: "take", id: goal.id } : { k: "place", x: goal.x, y: goal.y, ...(goal.do === "give" ? { at: goal.at } : {}) };
      }
      case "sit": {
        if (s.seated && Math.abs(goal.x - s.seat) < 0.15) { this.moved = null; return null; }
        if (this.moved === goal) { this.moved = null; return null; }
        const d = goal.facing === "right" ? 1 : -1; const spot = goal.x + d * (this.body.thigh * 0.97);
        const way = Math.abs(spot - s.x) > 0.09 || !still ? this.travel(spot, undefined, s) : null;
        if (way) return way;
        if (s.dir !== d) return { k: "turn", dir: d };
        this.moved = goal; return { k: "sit", x: goal.x, h: goal.height, sec: goal.sec };
      }
    }
    return null;
  }
  /**
   * Is the way so steep that the body has to be seen from the front or from behind? Then the next place on it: the goal
   * itself when it lies straight ahead, else the point from which the rest can be walked slanted, seen from the side.
   */
  private straight(x: number, z: number, s: State): { x: number; z: number; view: 1 | -1 } | null {
    const here = s.x - s.shift, dx = x - here, dz = z - s.z, d = Math.hypot(dx, dz), a = Math.atan2(Math.abs(dz), Math.abs(dx)) / D; const view = dz < 0 ? 1 : -1; if (d < 0.5 && !(s.view === view && d >= 0.12)) return null; if (a <= STEEP + 1 || !this.body.body_views?.includes(view > 0 ? FRONT : BACK)) return null;
    return a >= 90 - STRAIGHT ? { x, z, view } : { x: here, z: z - Math.sign(dz) * Math.abs(dx) * Math.tan((STEEP - 5) * D), view };
  }
  private moved: Goal | null = null;
  /** Can a hand get to this height at all? */
  private within(y: number, grip: number, turned = 0): void {
    const a = this.body.arm!, q = this.stoop(y, grip, turned); const len = Math.hypot(...a.shoulder), R = q.spine * D + Math.atan2(a.shoulder[0], a.shoulder[1]); const wrist = y + grip - (a.grip[0] * Math.sin(turned * D) + a.grip[1] * Math.cos(turned * D)); const drop = q.hip + len * Math.cos(R) - wrist;
    if (Math.abs(drop) > (a.upper + a.fore) * 0.985) throw new Refusal("OUT_OF_REACH", `height ${y.toFixed(2)} is ${drop < 0 ? "too high" : "too low"} for this body`);
  }
  private travel(x: number, gait: Exclude<Gait, "stand"> | undefined, s: State, tol = 0.09): Step | null {
    const left = x - s.x; const still = s.g < 1e-3;
    if (still && Math.abs(left) < tol) return null;
    if (Math.sign(left) !== s.dir) return still ? { k: "turn", dir: Math.sign(left) as 1 | -1 } : { k: "brake" };
    const a = Math.abs(left); const pick: Gait = gait ?? (a < 2.2 ? "walk_slow" : a < 7 ? "walk" : a < 16 ? "walk_fast" : "run");
    return { k: "gait", g: Math.min(GAITS.indexOf(pick), a < 1 ? 1 : 5), sec: 60, until: x };
  }

  // ------------------------------------------------------------------------------------------------ stepping
  private enter(s: State, st: Step): void {
    s.t0 = s.n; s.from = s.last;
    if (st.k === "gait" || st.k === "brake") {
      if (s.g < 1e-3 && st.k === "gait") { s.g = 0.02; s.y = s.last.py; s.brk = 0; s.ph = s.last.f[0].x * s.dir > s.last.f[1].x * s.dir ? 0.12 : 0.62; }
      const fk = this.gaitPose(s, 0); for (const i of [0, 1] as const) s.off[i] = [s.last.f[i].x - fk.f[i].x, s.last.f[i].y - fk.f[i].y];
    }
    // where the new skill would begin, and how fast it would move, against where the body is about to be
    const c = this.copy(s); const b = flat(this.target(c, st, 0).pose); c.n++; const next = flat(this.target(c, st, STEP).pose);
    const a = flat(s.last), p = flat(s.prev);
    for (let i = 0; i < a.length; i++) { const v = a[i]! - p[i]!; s.res[i] = a[i]! + v - b[i]!; s.resv[i] = (v - (next[i]! - b[i]!)) / STEP; }
  }
  private copy(s: State): State { return { ...s, off: [[...s.off[0]], [...s.off[1]]], lock: [s.lock[0] && { ...s.lock[0] }, s.lock[1] && { ...s.lock[1] }], res: [...s.res], resv: [...s.resv], free: [...s.free], props: Object.fromEntries(Object.entries(s.props).map(([k, q]) => [k, { ...q }])), reach: s.reach && { ...s.reach }, point: s.point && { ...s.point } }; }

  private step(s: State, st: Step): { frame: MotionFrame; done: boolean } {
    const was = s.x; if (st.k === "gait" && st.to) this.steer(s, st); const t = (s.n - s.t0) * STEP; const r = this.target(s, st, t);
    const v = flat(r.pose); const W = 13; // critically damped: about 0.3 s
    for (let i = 0; i < v.length; i++) {
      const x = s.res[i]!, w = s.resv[i]!; const e = Math.exp(-W * STEP); const c = w + W * x;
      v[i] = v[i]! + x; s.res[i] = (x + c * STEP) * e; s.resv[i] = (w - W * c * STEP) * e;
    }
    const pose = unflat(v, r.pose.yaw);
    for (const f of pose.f) f.y = Math.max(f.y, this.lowest(f.a)); // never through the floor
    if (st.k !== "take" && st.k !== "place" && st.k !== "handshake" && st.k !== "mouth" && st.k !== "throw") { // interrupted while reaching: the arm comes back, an empty hand opens
      if (s.reach) { s.reach.w *= 0.86; if (s.reach.w < 0.004) s.reach = null; } s.brace = s.brace < 0.004 ? 0 : s.brace * 0.86; s.curl += ((s.held ? 1 : 0) - s.curl) * 0.16;
    }
    if (st.k !== "mouth") s.tip *= 0.86; this.flight(s);
    s.fist += ((st.k === "dance" ? 1 : 0) - s.fist) * 0.12;
    if (st.k !== "point" && s.point) { s.point.w *= 0.86; if (s.point.w < 0.004) s.point = null; }
    s.carry += ((s.held ? 1 : 0) - s.carry) * 0.09;
    s.prev = s.last; s.last = pose; if (st.k !== "gait" && st.k !== "brake") s.x = pose.px;
    s.n++; if (s.deep) this.sink(s, st, s.x - was);
    const shown = this.gesture(s, st, pose); return { frame: this.frame(s, st, shown.pose, shown.free ? [r.contact[0] && !shown.free[0], r.contact[1] && !shown.free[1]] : r.contact, shown.shape), done: r.done };
  }
  /** On a way into depth: how far it still is, seen from the present place. */
  private steer(s: State, st: Extract<Step, { k: "gait" }>): void {
    const dx = st.to!.x - (s.x - s.shift), dz = st.to!.z - s.z; if (st.view) { st.until = s.x + s.dir * (dx * s.dir * Math.cos(s.way * D) + dz * Math.sin(s.way * D)); return; } const d = Math.hypot(dx, dz) * (Math.sign(dx) === s.dir || Math.abs(dx) < 1e-6 ? 1 : -1); st.until = s.x + s.dir * d;
  }
  /** Depth follows the line: what the body went on the line is divided into sideways and away. Free objects stay where they are in the world. */
  private sink(s: State, st: Step, went: number): void {
    s.veer = clamp(s.veer + (s.view ? 1 : -1) * STEP / (VEER - 0.04)); if (s.view) { if (st.k === "gait" && st.to) { const dx = (st.to.x - (s.x - s.shift)) * s.dir, dz = st.to.z - s.z; if (Math.hypot(dx, dz) > 0.5) s.aim2 = Math.atan2(dz, dx) / D; } }
    let want = s.view ? s.aim2 : 0; if (!s.view && st.k === "gait" && st.to) { const dx = Math.abs(st.to.x - (s.x - s.shift)), dz = st.to.z - s.z; want = Math.hypot(dx, dz) > 0.5 ? clamp(Math.atan2(dz, dx) / D, -STEEP - 6, STEEP + 6) : s.way; }
    s.way += clamp(want - s.way, -(s.view || Math.abs(s.way) > STEEP + 7 ? 240 : BEND) * STEP, (s.view || Math.abs(s.way) > STEEP + 7 ? 240 : BEND) * STEP); const c = Math.cos(s.way * D), move = went * (1 - c); s.z += went * s.dir * Math.sin(s.way * D); s.shift += move;
    for (const [k, q] of Object.entries(s.props)) if (k !== s.held) { q.x += move; if (q.fly) q.fly.x += move; } else q.z = s.z;
  }
  /** Objects in the air: a throw or a drop, down to the floor with one small bounce. */
  private flight(s: State): void {
    for (const q of Object.values(s.props)) if (q.fly) {
      const f = q.fly, t = (s.n - f.n) * STEP; q.x = f.x + f.vx * t; q.y = f.y + f.vy * t - (FALL * t * t) / 2; if (q.y > 0 || t <= 0) continue;
      q.y = 0; const v = 0.28 * (FALL * t - f.vy); if (v < 0.45) delete q.fly; else q.fly = { x: q.x, y: 0, vx: f.vx * 0.35, vy: v, n: s.n };
    }
  }
  /** The arm that puts the hand on a point of the body itself, for these proportions. */
  private onBody(q: NonNullable<Asked["touch"]>[number] & object, pitch: number): number[] {
    const a = this.body.arm!, m = this.body.mouth ?? [0, 0]; const S = a.shoulder; let p: [number, number] = q.at === "hip" ? [-0.005, 0.13] : q.at === "chest" ? [0.085, S[1] * 0.74] : q.at === "chin" ? [m[0] + 0.012, m[1] - 0.12] : q.at === "head" ? [-0.075, S[1] + 0.235] : [m[0] + 0.05, m[1] - 0.05];
    if (q.at !== "hip" && q.at !== "chest") { const n: [number, number] = [0, S[1] + 0.12], c = Math.cos(pitch * D), k = Math.sin(pitch * D); p = [n[0] + (p[0] - n[0]) * c + (p[1] - n[1]) * k, n[1] - (p[0] - n[0]) * k + (p[1] - n[1]) * c]; } // the hand goes along with the head
    const c = Math.cos(q.hand * D), k = Math.sin(q.hand * D); const [up0, el] = this.solve(p[0] + q.dx - S[0] - (a.grip[0] * c - a.grip[1] * k), S[1] - (p[1] + q.dy - (a.grip[0] * k + a.grip[1] * c)), 0.96); const up = up0 < -120 ? up0 + 360 : up0; return [up, el, q.hand - up - el, 0]; // the same arm, named so that it comes up in front and never swings a whole turn
  }
  /** The gestures on top of the body, oldest first. The body underneath never learns of them, so they can come, go and be cut freely. */
  private gesture(s: State, st: Step, p: Pose): { pose: Pose; shape: Array<{ curl: number; spread: number; index: number; pocket?: boolean }>; /** Feet a movement has lifted. */ free?: [boolean, boolean] } {
    const now = s.n - 1; s.layers = s.layers.filter((l) => (now - l.n0) * STEP < l.sec && (l.cut === undefined || (now - l.cut) * STEP < FADE)); const shape: Array<{ curl: number; spread: number; index: number; pocket?: boolean }> = [0, 1].map(() => ({ curl: s.fist, spread: 0, index: 0 })); const u = { ...p.u }; let dip = 0, sway = 0, led = 0, kneel = 0; const to = s.face; s.open += clamp(to - s.open, -STEP / (TURN - 0.04), STEP / (TURN - 0.04)); const open = smooth(s.open); if (open > 0) { u.outL = u.outR = 7 * open; }
    for (const l of s.layers) {
      const t = (now - l.n0) * STEP; if (t < 0) continue; const a = l.ask(t); const w = span(t, 0, l.in) * (1 - span(t, l.sec - l.out, l.sec)) * (l.cut === undefined ? 1 : 1 - span((now - l.cut) * STEP, 0, FADE)); const we = l.early ? span(t, 0, l.in * 0.55) * (1 - span(t, l.sec - l.out * 0.8, l.sec)) * (l.cut === undefined ? 1 : 1 - span((now - l.cut) * STEP, 0, FADE)) : w;
      for (const [i, v0, on, vo] of [[l.lead, a.lead, a.touch?.[0], a.open?.[0]], [1 - l.lead, a.other, a.touch?.[1], a.open?.[1]]] as const) {
        const v1 = on ? this.onBody(on, p.u.head + a.head) : v0; const v = open > 0 && v1 ? v1.map((q, j) => lerp(q, vo?.[j] ?? q, open)) : v1; const [up, el, wr, tw] = i ? (["armR", "elR", "wrR", "twR"] as const) : (["armL", "elL", "wrL", "twL"] as const); u[up] += a.spine * w; if (!v || (s.held && s.hand === i)) continue; // a hanging arm keeps hanging when the back bends
        u[up] = lerp(u[up], v[0]!, w); u[el] = lerp(u[el], v[1]!, w); u[wr] = lerp(u[wr], v[2]!, w); u[tw] = lerp(u[tw], v[3]!, l.early ? we : w); if (open > 0) { const o = i ? "outR" : "outL"; u[o] = lerp(u[o], (vo?.[4] ?? 0) * open, w); } const h = shape[i]!; h.curl = lerp(h.curl, a.curl, w); h.spread = lerp(h.spread, a.spread, w); h.index = lerp(h.index, i === l.lead ? a.index : 0, w); if (a.inside?.[i === l.lead ? 0 : 1] && w > 0.5) h.pocket = true;
      }
      u.spine += a.spine * w; u.head += a.head * w; u.shrug += a.shrug * w; dip += a.dip * w; sway += a.sway * w; kneel = Math.max(kneel, (a.kneel ?? 0) * w); u.turn += (a.turn ?? 0) * w; if (a.turn) led = Math.max(led, w * (1 - span(a.turn, 70, 88))); u.roll += (a.roll ?? 0) * w;
    }
    const legs = (st.k === "stand" && !s.seated) ? 1 : 0; s.low[0] += (dip * legs - s.low[0]) * 0.3; s.low[1] += (sway * legs - s.low[1]) * 0.3;
    const view = Math.max(45, ...(this.body.body_views ?? []).filter((v) => v < FRONT)); // as far to the viewer as this body is drawn
    if (open > 0) { const to = lerp(this.body.head_views?.includes(90) ? 90 : view, view, led); u.turn += to * open * (1 - clamp(u.turn / to)); } // turned to the viewer the face looks at them, unless a gesture leads it elsewhere
    if (kneel > 1e-4 && legs) { const n = s.dir > 0 ? 1 : 0, front = p.f[n]!, other = p.f[1 - n]!; const q = kneeling(this.body, kneel, [(p.px - front.x) * s.dir, p.py], (other.x - front.x) * s.dir); const f = [...p.f] as [Foot, Foot]; f[1 - n] = { x: front.x + s.dir * q.back.x, y: q.back.y, a: q.back.a }; const free: [boolean, boolean] = [false, false]; free[1 - n] = q.air; return { pose: { ...p, f, px: front.x + s.dir * (q.hip[0] + s.low[1]), py: q.hip[1] - s.low[0], u, yaw: p.yaw - s.dir * view * open }, shape, free }; }
    return { pose: { ...p, px: p.px + s.dir * s.low[1], py: p.py - s.low[0], u, yaw: p.yaw - s.dir * view * open }, shape };
  }
  /** How a body reaches a point at height `y`: bend, hip height, how far the hips go back, and how far ahead of the feet the point may be. */
  stoop(y: number, grip: number, turned = 0): { spine: number; hip: number; back: number; ahead: number } {
    const a = this.body.arm!; const low = y < 0.6; const top = this.standY(0.06); const spine = low ? 73 : 13; const len = Math.hypot(...a.shoulder), tilt = Math.atan2(a.shoulder[0], a.shoulder[1]) / D; const R = (spine + tilt) * D;
    const c = Math.cos(turned * D), n = Math.sin(turned * D); const gripX = a.grip[0] * c - a.grip[1] * n, gripY = a.grip[0] * n + a.grip[1] * c; const wrist = y + grip - gripY; const arm = (a.upper + a.fore) * 0.93; const hip = clamp(wrist + arm * (low ? 0.995 : 0.94) - len * Math.cos(R), this.soleH + 0.27, top); const drop = clamp(hip + len * Math.cos(R) - wrist, -arm, arm); const back = low ? 0.13 : 0;
    return { spine, hip, back, ahead: len * Math.sin(R) - back + Math.sqrt(arm * arm - drop * drop) + gripX };
  }
  /** How far from the clasped hands one stands for a handshake: the elbow stays bent. */
  clasp(y: number): number {
    const a = this.body.arm!, c = Math.cos(SHAKE * D), n = Math.sin(SHAKE * D); const len = Math.hypot(...a.shoulder), R = 5 * D + Math.atan2(a.shoulder[0], a.shoulder[1]); const drop = this.standY(0.06) + len * Math.cos(R) - (y - (a.grip[0] * n + a.grip[1] * c)); const L = (a.upper + a.fore) * 0.9;
    return len * Math.sin(R) + Math.sqrt(Math.max(0.01, L * L - drop * drop)) + a.grip[0] * c - a.grip[1] * n;
  }
  /** Ankle height at which a foot pitched by `a` just touches the floor. */
  private lowest(a: number): number { const c = Math.cos(a * D), k = Math.sin(a * D); return -Math.min(...this.body.sole.map(([x, y]) => x * k + y * c)); }
  private standY(spread: number): number { return this.soleH + Math.sqrt(Math.max(0.2, 0.9985 ** 2 - (spread / 2) ** 2)); }

  private mix(g: number, f: (d: GaitData, n: Gait) => number): number { const i = Math.min(Math.floor(g), GAITS.length - 2), w = g - i; const a = GAITS[i]!, b = GAITS[i + 1]!; return lerp(f(this.lib.gaits[a], a), f(this.lib.gaits[b], b), w); }
  /** Forward kinematics of the cycle, pelvis height from the lowest foot. */
  private gaitPose(s: State, dph: number, inner = false): { f: [Foot, Foot]; py: number; st: [boolean, boolean]; rel: Array<Array<[number, number]>> } {
    const amp = 1 + 0.05 * drift(this.seed, 31, s.cyc * 1.0); const B = this.body; const stance = this.mix(s.g, (d) => d.stance);
    const st: [boolean, boolean] = [false, false]; const f: Foot[] = []; const rel: Array<Array<[number, number]>> = [];
    for (const i of [0, 1] as const) {
      const p = s.ph + dph + (i === 0 ? 0 : 0.5); const c = (j: string): number => this.mix(s.g, (_, n) => this.curves[`${n}.${j}`]!(p));
      const hip = c("hip") * amp, knee = Math.max(0, c("knee")), a = c("foot"); st[i] = p - Math.floor(p) < stance;
      const ax = B.thigh * Math.sin(hip * D) + B.shin * Math.sin((hip - knee) * D), ay = -B.thigh * Math.cos(hip * D) - B.shin * Math.cos((hip - knee) * D);
      f.push({ x: ax, y: ay, a }); rel.push(B.sole.map(([x, y]) => [ax + x * Math.cos(a * D) - y * Math.sin(a * D), ay + x * Math.sin(a * D) + y * Math.cos(a * D)]));
    }
    let py = -Math.min(...rel.flat().map((q) => q[1])); const h0 = stance * 2, half = (((s.ph + dph) * 2) % 1 + 1) % 1;
    if (h0 < 1 && half > h0 && !inner) { const q = (half - h0) / (1 - h0), H = this.mix(s.g, (d) => d.flight); py = lerp(this.gaitPose(s, dph - (half - h0) / 2 - 1e-6, true).py, this.gaitPose(s, dph + (1 - half) / 2 + 1e-6, true).py, q) + 4 * H * q * (1 - q); }
    return { f: f.map((q) => ({ x: s.x + s.dir * q.x, y: py + q.y, a: q.a })) as [Foot, Foot], py, st, rel };
  }

  private target(s: State, st: Step, t: number): { pose: Pose; done: boolean; contact: [boolean, boolean] } {
    if (st.k === "gait" || st.k === "brake") return this.locomotion(s, st, t);
    const F = s.from; const y0 = this.soleH; const L = [F.f[0].x, F.f[1].x] as const; const mid = (L[0] + L[1]) / 2; const spread = Math.abs(L[0] - L[1]);
    const feet = (): [Foot, Foot] => [{ x: L[0], y: y0, a: 0 }, { x: L[1], y: y0, a: 0 }]; const T = s.n * STEP; const top = this.standY(spread);
    const u: Upper = { ...U0 }; const both: [boolean, boolean] = [true, true];
    const arms = (a: number, e: number, w = 4): void => { u.armL = a - 3; u.armR = a; u.elL = e + 3; u.elR = e; u.wrL = u.wrR = w; };
    const alive = (k: number): void => { u.spine += 1.0 * drift(this.seed, 3, T * 0.5) * k; u.head += 3.2 * drift(this.seed, 4, T * 0.6) * k; u.armL += 1.6 * drift(this.seed, 5, T * 0.45) * k; u.armR += 1.6 * drift(this.seed, 6, T * 0.45) * k; u.elL += 2.5 * drift(this.seed, 7, T * 0.5) * k; u.elR += 2.5 * drift(this.seed, 8, T * 0.5) * k; };
    switch (st.k) {
      case "stand": {
        const w = drift(this.seed, 9, T * 0.42); // the weight goes from one foot to the other
        alive(1); u.spine -= w * 1.4; const pitch = st.pitch === undefined ? 0 : st.pitch * span(t, 0, 0.45) * (1 - span(t, st.sec - 0.4, st.sec)); u.head += pitch; u.spine -= pitch * 0.12;
        if (s.seated) { const k = { ...u }; arms(10.5, 42, 30); u.spine = k.spine + 3; u.head = k.head - 1.65; u.armL += 0.5 * k.armL; u.armR += 0.5 * k.armR; return { pose: { px: s.seat, py: s.h0, f: feet(), u, yaw: 90 * s.dir }, done: t >= st.sec - 1e-9, contact: both }; }
        return { pose: { px: mid + 0.022 * w, py: top - 0.006 * (1 - Math.abs(w)), f: feet(), u, yaw: 90 * s.dir }, done: t >= st.sec - 1e-9, contact: both };
      }
      case "turn": {
        const T0 = 0.62, k = span(t, 0.05, 0.57); const yaw = lerp(-90 * st.dir, 90 * st.dir, k); if (t >= T0) s.dir = st.dir; const dip = Math.sin(Math.PI * clamp(t / T0));
        arms(6 * dip, 9 + 9 * dip); return { pose: { px: mid, py: top - 0.035 * dip, f: feet(), u, yaw }, done: t >= T0, contact: both };
      }
      case "bend": {
        const d = 0.85, e = 0.8, end = d + st.hold + e; const k = span(t, 0, d) * (1 - span(t, d + st.hold, end)); const a = span(t, 0.08, d + 0.05) * (1 - span(t, d + st.hold - 0.05, end - 0.1));
        u.spine = 66 * k; u.head = 10 * k; arms(66 * k + 10 * a, 9 - 4 * a); alive(0.4 * k);
        return { pose: { px: mid - s.dir * 0.15 * k, py: top - 0.36 * k, f: feet(), u, yaw: 90 * s.dir }, done: t >= end, contact: both };
      }
      case "jump": {
        const c = 0.42, p = 0.16, G = 7.2 / 1.0, a = 2 * Math.sqrt((2 * st.h) / G), t2 = c + p, t3 = t2 + a, end = t3 + 0.75; const q = clamp((t - t2) / a), air = t >= t2 - 1e-9 && t < t3; const trav = s.dir * st.travel;
        const size = clamp(st.h / 0.2, 0.4, 1); const crouch = size * (t < c ? smooth(t / c) : !air && t < t2 ? 1 - clamp((t - c) / p) ** 1.25 : 0); // a small hop needs a small swing
        const z = air ? 4 * st.h * q * (1 - q) : 0; const l = t >= t3 ? t - t3 : 0; const land = size * (t >= t3 ? (l < 0.12 ? Math.sin((l / 0.12) * Math.PI / 2) : Math.exp(-(l - 0.12) * 5.5) * Math.cos((l - 0.12) * 6.5)) : 0);
        const go = t < t2 ? 0 : t < t3 ? q : 1; const tuck = air ? 0.17 * Math.sin(Math.PI * q) ** 1.3 : 0; const pitch = t < c ? 0 : t < t2 ? -46 * clamp((t - c) / p) : air ? keys([[0, -46], [0.45, -26], [0.9, 8], [1, 0]], q) : 0; const toe = this.body.sole[2]!; const roll = (a: number): number => s.dir * (toe[0] - (toe[0] * Math.cos(a * D) - toe[1] * Math.sin(a * D))); const tip = air ? roll(-46) * (1 - span(q, 0, 0.5)) : t < t2 ? roll(pitch) : 0; const lift = t < t2 && t > c ? this.lowest(pitch) - y0 : 0;
        const lead = air ? 0.10 * Math.sin(Math.PI * q) * (st.travel > 0.2 ? 1.6 : 0.5) : 0;
        u.spine = 34 * crouch + (air ? keys([[0, 0], [0.5, 9], [1, 0]], q) : 0) + 24 * land; u.head = -16 * crouch - 8 * land; const up = t < c ? -52 * smooth(t / c) : keys([[c, -52], [t2 + a * 0.3, 128], [t2 + a * 0.62, 104], [t3 + 0.12, 26], [end, 0]], t);
        arms(up * size + u.spine * 0.6, t < c ? 9 + 16 * crouch : keys([[c, 9 + 16 * size], [t2 + a * 0.3, 18], [t3, 46], [end, 9]], t));
        const f: [Foot, Foot] = [0, 1].map((i) => ({ x: L[i as 0 | 1] + trav * go + s.dir * lead + tip, y: air ? this.lowest(pitch) + z + tuck : y0 + lift, a: pitch })) as [Foot, Foot];
        const give = air ? 0.06 * q * q : t >= t3 ? 0.06 * (1 - span(l, 0, 0.7)) : 0; const pxo = -s.dir * 0.07 * crouch - s.dir * 0.05 * land; const py = air ? top + lerp(this.lowest(-46) - y0, 0, q) * 0.6 + z - give : top - give - 0.27 * crouch - 0.24 * land + (t < t2 && t > c ? lift * 0.6 : 0);
        return { pose: { px: mid + trav * go + pxo, py, f, u, yaw: 90 * s.dir }, done: t >= end, contact: air ? [false, false] : both };
      }
      case "take": case "place": {
        const arm = this.body.arm; if (!arm) throw new Error(`${st.k}: the body has no arm measures`);
        const g = st.k === "take" ? s.props[st.id]! : s.props[s.held ?? ""]; if (t < STEP / 2) s.aim = st.k === "take" ? { x: g!.x, y: g!.y } : { x: st.x, y: st.y }; const at = s.aim; // where it stood; it moves once it is held
        const gy = at.y + (g?.grip ?? 0.06); const low = at.y < 0.6;
        const T1 = low ? 1.0 : 0.7; if (t < STEP / 2) s.stay = st.at === undefined ? 0 : Math.max(0, st.at - s.n * STEP - (T1 + (st.k === "take" ? 0.2 : 0.1))); if (t < STEP / 2 && st.at !== undefined) s.late = Math.max(0, s.n * STEP + T1 + (st.k === "take" ? 0.2 : 0.1) - st.at); const stay = s.stay, G1 = T1 + stay, turned = st.at === undefined ? 0 : HANDOVER;
        const T2 = G1 + 0.28, end = T2 + (low ? 0.95 : 0.75); const k = span(t, 0, T1) * (1 - span(t, T2 + 0.04, end));
        const { spine, hip, back: sit, ahead } = this.stoop(at.y, g?.grip ?? 0.06, turned); const short = clamp((at.x - mid) * s.dir - ahead, -0.12, 0.12); // the last centimetres come from the hips
        u.spine = spine * k; u.head = (low ? 6 : 12) * k; alive(0.3 * k);
        const near = s.dir > 0 ? 1 : 0; const rest = (low ? spine - 2 : spine - 9) * k, bend = 9 + (low ? 44 : 6) * k; arms(rest, bend); // the free hand: on the knee, or out of the way
        if (low) { if (near === 1) { u.armR = spine * k + 10 * k; u.elR = 12; } else { u.armL = spine * k + 10 * k; u.elL = 12; } }
        if (t < STEP / 2) s.hand = s.held ? s.hand : near;
        const w = st.k === "take" ? span(t, 0.12, T1 - 0.06) * (1 - span(t, T2 + 0.1, end - 0.05)) : span(t, 0.05, T1 - 0.05) * (1 - span(t, T2 + 0.12, end));
        const lift = st.k === "take" ? 0.10 * span(t, T2, end) + (turned ? 0 : 0.10) * (1 - span(t, 0.3, T1 - 0.05)) : (turned ? 0 : 0.13 * (1 - span(t, 0.2, T1)) + 0.16 * span(t, T2 + 0.08, end)); const back = st.k === "place" ? 0.12 * span(t, G1 + 0.16, end) : turned ? 0.10 * (1 - span(t, G1 - 0.25, G1 + 0.16)) : 0; // the receiving hand waits a little short, then closes in
        s.reach = { x: at.x - s.dir * back, y: gy + lift, w, tilt: turned }; s.brace = low ? span(t, 0.15, T1) * (1 - span(t, T2 + 0.1, end)) : 0;
        if (st.k === "take") { s.curl = Math.max(s.curl, span(t, G1 - 0.04, G1 + 0.2)); if (t >= G1 + 0.2 - 1e-9 && !s.held) { s.held = st.id; g!.held = true; delete g!.fly; } }
        else { s.curl = 1 - span(t, G1 + 0.1, G1 + 0.3); if (t >= G1 + 0.1 - 1e-9 && s.held) { const q = s.props[s.held]!; delete q.fly; q.held = false; q.x = at.x; q.y = at.y; q.a = 0; s.held = null; } }
        const done = t >= end; if (done) { s.reach = null; s.brace = 0; }
        return { pose: { px: mid + s.dir * (short - sit) * k, py: lerp(top, Math.min(hip, top), k), f: feet(), u, yaw: 90 * s.dir }, done, contact: both };
      }
      case "point": {
        const near = s.dir > 0 ? 1 : 0; if (t < STEP / 2 && !s.held) s.hand = near; const w = span(t, 0, 0.5) * (1 - span(t, st.sec - 0.45, st.sec)); alive(1); const beat = Math.sin(Math.PI * clamp((t - 0.55) / 0.3)) + 0.7 * Math.sin(Math.PI * clamp((t - 0.95) / 0.3)); // two small stabs of the finger
        const down = Math.atan2(top + 0.62 - st.y, Math.abs(st.x - mid)) / D; u.spine = 7 * w + 1.5 * beat; u.head = clamp(down * 0.42, -20, 26) * w; s.point = { x: st.x, y: st.y - 0.07 * beat, w }; const done = t >= st.sec; if (done) s.point = null;
        return { pose: { px: mid + s.dir * 0.02 * w, py: top, f: feet(), u, yaw: 90 * s.dir }, done, contact: both };
      }
      case "dance": {
        const b = (t * st.bpm) / 60, until = ((st.sec - 0.45) * st.bpm) / 60, d = dance(b, this.seed + 3, st.move, until); const near = s.dir > 0 ? 1 : 0; const ball = this.body.sole[1]!;
        const body = span(t, 0, 0.6) * (1 - span(t, st.sec - 0.75, st.sec)), arm = span(t, 0.1, 0.85) * (1 - span(t, st.sec - 1, st.sec - 0.1)), foot = span(t, 0, 0.45) * (1 - span(t, st.sec - 0.55, st.sec)); alive(1 - body); // the knees find the beat first, the arms join; at the end the arms come down before the knees are still
        for (const [i, v] of [[near, d.lead], [1 - near, d.other]] as const) { const K = i ? (["armR", "elR", "wrR", "twR"] as const) : (["armL", "elL", "wrL", "twL"] as const); K.forEach((q, j) => { u[q] = lerp(u[q] + (j ? 0 : d.spine * body), v[j]!, arm); }); } u.spine = lerp(u.spine, d.spine, body); u.head = lerp(u.head, d.head, body);
        const F2 = ([0, 1] as const).map((i) => d.feet[i === near ? 0 : 1]! as [number, number, number]);
        const f = ([0, 1] as const).map((i) => { const [fw, up, lift] = F2[i]!; const a = -lift * foot; return { x: L[i] + s.dir * (fw + ball[0] - (ball[0] * Math.cos(a * D) - ball[1] * Math.sin(a * D))), y: this.lowest(a) + up, a }; }) as [Foot, Foot];
        return { pose: { px: mid + s.dir * d.sway * body, py: top - d.dip * body, f, u, yaw: 90 * s.dir }, done: t >= st.sec - 1e-9, contact: [F2[0]![1] < 1e-4, F2[1]![1] < 1e-4] };
      }
      case "handshake": {
        const T1 = 0.7; if (t < STEP / 2) { s.stay = Math.max(0, st.at - s.n * STEP - T1); s.late = Math.max(0, s.n * STEP + T1 - st.at); s.hand = s.dir > 0 ? 1 : 0; } const G1 = T1 + s.stay, G2 = G1 + st.sec, end = G2 + 0.65; const k = span(t, 0, T1) * (1 - span(t, G2 + 0.05, end)); const spine = 5, ahead = this.clasp(st.y);
        alive(1 - 0.6 * k); u.spine += spine * k; const pump = Math.sin(TAU * 2.3 * (t - G1 - 0.12)) * span(t, G1 + 0.08, G1 + 0.32) * (1 - span(t, G2 - 0.3, G2 - 0.02)); u.head += (3 + 2.5 * pump) * k; u.armL += spine * k; u.armR += spine * k;
        s.reach = { x: st.x - s.dir * 0.07 * (1 - span(t, G1 - 0.22, G1) + span(t, G2, G2 + 0.2)), y: st.y + 0.032 * pump, w: span(t, 0.05, T1 - 0.05) * (1 - span(t, G2 + 0.04, end - 0.05)), tilt: SHAKE }; s.curl = 0.9 * span(t, G1 - 0.06, G1 + 0.08) * (1 - span(t, G2 - 0.04, G2 + 0.14)); const done = t >= end; if (done) s.reach = null;
        return { pose: { px: mid + s.dir * clamp((st.x - mid) * s.dir - ahead, -0.1, 0.1) * k, py: top, f: feet(), u, yaw: 90 * s.dir }, done, contact: both };
      }
      case "hug": {
        const T1 = 0.85; if (t < STEP / 2) { s.stay = Math.max(0, st.at - s.n * STEP - T1); s.late = Math.max(0, s.n * STEP + T1 - st.at); } const G1 = T1 + s.stay, G2 = G1 + st.sec, end = G2 + 0.8; const open = span(t, 0, 0.55) * (1 - span(t, G2 + 0.1, end)), hold = span(t, G1 - 0.4, G1) * (1 - span(t, G2, G2 + 0.5)); const near = s.dir > 0 ? 1 : 0;
        alive(1 - open); const pat = Math.sin(TAU * 1.9 * (t - G1)) * span(t, G1 + 0.3, G1 + 0.6) * (1 - span(t, G2 - 0.3, G2)); const rock = Math.sin(TAU * 0.45 * (t - G1)) * hold; u.spine += (7 + 1.2 * rock) * hold - 3 * open * (1 - hold); u.head += 6 * hold;
        const a = [lerp(56, 58, hold), lerp(24, 80, hold) + 3 * pat, lerp(0, 8 + 5 * pat, hold), lerp(0, 73, hold)], b = [lerp(66, 54, hold), lerp(22, 80, hold), 0, lerp(0, 74, hold)]; // the forearms go around the other one, out of the picture plane
        for (const [i, v] of [[near, a], [1 - near, b]] as const) { const K = i ? (["armR", "elR", "wrR", "twR"] as const) : (["armL", "elL", "wrL", "twL"] as const); K.forEach((q, j) => { u[q] = lerp(u[q], v[j]!, open); }); }
        return { pose: { px: mid + s.dir * (0.075 + 0.006 * rock) * hold, py: top - 0.012 * hold, f: feet(), u, yaw: 90 * s.dir }, done: t >= end, contact: both };
      }
      case "steps": {
        const w = s.dir * Math.sign(st.by), far = Math.abs(st.by), n = Math.max(1, Math.ceil(far / 0.3 - 1e-9)), T1 = 0.42 / st.pace; const first = L[0] * w <= L[1] * w ? 0 : 1; // the foot that is behind goes first
        const f = ([0, 1] as const).map((i) => { let d = 0, up = 0; for (let j = 0; j <= n; j++) if ((first + j) % 2 === i) { const to = j === n ? far : (far * (j + 1)) / n, q = clamp(t / T1 - j); if (q <= 0) break; up = 0.05 * Math.sin(Math.PI * q) ** 2; d = lerp(d, to, smooth(q)); } return { x: L[i] + w * d, y: y0 + up, a: 0, up }; });
        const apart = Math.abs(f[0]!.x - f[1]!.x), end = (n + 1) * T1; const go = Math.sin(Math.PI * clamp(t / end)); alive(1); u.spine += 4 * go * Math.sign(st.by); const sw = ((f[0]!.x - f[1]!.x) * s.dir * 40); u.armR += sw; u.armL -= sw; u.elL += 8 * go; u.elR += 8 * go;
        return { pose: { px: (f[0]!.x + f[1]!.x) / 2, py: this.standY(apart) - 0.02 * go, f: f.map(({ x, y, a }) => ({ x, y, a })) as [Foot, Foot], u, yaw: 90 * s.dir }, done: t >= end - 1e-9, contact: [f[0]!.up < 1e-4, f[1]!.up < 1e-4] };
      }
      case "mouth": {
        const m = this.body.mouth!, one = st.as === "drink" ? 1.25 : 1.05, T1 = 0.75, G2 = T1 + one * st.times, end = G2 + 0.75; let k = span(t, 0, T1) * (1 - span(t, G2, end)), tip = 0; for (let i = 0; i < st.times; i++) { const q = t - T1 - i * one; tip = Math.max(tip, span(q, -0.05, 0.4) * (1 - span(q, one - 0.45, one))); }
        if (st.as === "eat") k *= 0.8 + 0.2 * tip; alive(1 - 0.7 * k); const back = st.as === "drink" ? -13 * tip : 4 * tip; u.head += back * k; u.spine += -2 * k; s.tip = st.tip * tip * k; const a = s.tip * D; const g = s.props[s.held ?? ""]?.grip ?? 0.06;
        const nx = 0, ny = this.body.arm!.shoulder[1] + 0.12, c = Math.cos(u.head * D), q = Math.sin(u.head * D); const mx = nx + (m[0] - nx) * c + (m[1] - ny) * q, my = ny - (m[0] - nx) * q + (m[1] - ny) * c; const rim = st.as === "drink" ? 0.133 - g : 0; // the near edge of the rim meets the lips
        s.reach = { x: mid + s.dir * (mx + 0.036 * Math.cos(a) + rim * Math.sin(a) - 0.005), y: top + my - rim * Math.cos(a) + 0.036 * Math.sin(a), w: k, tilt: lerp(78, 132, k) }; const done = t >= end; if (done) { s.reach = null; s.tip = 0; }
        return { pose: { px: mid, py: top, f: feet(), u, yaw: 90 * s.dir }, done, contact: both };
      }
      case "drop": {
        const w = span(t, 0, 0.35) * (1 - span(t, 0.75, 1.3)); alive(1); const K = s.hand ? (["armR", "elR"] as const) : (["armL", "elL"] as const); u[K[0]] += 24 * w; u[K[1]] += 30 * w; u.head += 13 * span(t, 0.5, 0.75) * (1 - span(t, 1, 1.4));
        if (t >= 0.42 - 1e-9 && s.held) { const q = s.props[s.held]!; q.held = false; q.a = 0; q.fly = { x: q.x, y: q.y, vx: 0, vy: 0, n: s.n }; s.held = null; } return { pose: { px: mid, py: top, f: feet(), u, yaw: 90 * s.dir }, done: t >= 1.4, contact: both };
      }
      case "throw": {
        const wait = 1; const fl = clamp(0.36 + 0.1 * Math.abs(st.x - mid), 0.45, 1.2); if (t < STEP / 2) { s.stay = Math.max(0, st.at - fl - wait - s.n * STEP); s.late = Math.max(0, s.n * STEP + wait + fl - st.at); }
        const q = t - s.stay, end = wait + 0.75; const wind = span(q, 0, 0.64) * (1 - span(q, 0.64, wait + 0.02)), go = span(q, 0.64, wait + 0.02), w = span(q, 0, 0.5) * (1 - span(q, wait + 0.12, end)); alive(1 - w);
        u.spine += -9 * wind + 11 * go * (1 - span(q, wait + 0.15, end)); u.head += 5 * wind; const o = s.hand ? (["armL", "elL"] as const) : (["armR", "elR"] as const); u[o[0]] += 34 * wind - 16 * go * w; u[o[1]] += 20 * w;
        const g = s.props[s.held ?? ""]; const px = -0.24 * wind + (0.4 + 0.12 * span(q, wait, wait + 0.16)) * go, py = this.body.arm!.shoulder[1] + 0.13 * wind + 0.1 * go + 0.16 * Math.sin(Math.PI * go) - 0.2 * span(q, wait, wait + 0.2);
        s.reach = { x: mid + s.dir * px, y: top + py, w, tilt: lerp(78, 100, go), over: true }; if (s.held && q >= wait - 1e-9 && g) { const T2 = Math.max(0.2, (st.at + s.late) - s.n * STEP); g.held = false; g.a = 0; g.fly = { x: g.x, y: g.y, vx: (st.x - g.x) / T2, vy: (st.y - g.y) / T2 + (FALL * T2) / 2, n: s.n }; s.held = null; } if (!s.held) s.curl *= 0.7;
        const done = q >= end; if (done) s.reach = null; return { pose: { px: mid + s.dir * (-0.03 * wind + 0.04 * go * w), py: top - 0.02 * w, f: feet(), u, yaw: 90 * s.dir }, done, contact: both };
      }
      case "sit": {
        const d = 1.25; const k = clamp(t / d); s.seated = t > 0.55; s.h0 = st.h; s.seat = st.x; const hx = lerp(F.px, st.x, smooth(k / 0.92)), hy = lerp(top, st.h, smooth((k - 0.06) / 0.92));
        u.spine = keys([[0, 0], [0.45, 31], [0.8, 20], [1, 3]], k); u.head = -0.55 * u.spine; arms(keys([[0, 0], [0.5, 40], [1, 9]], k) + u.spine * 0.5, keys([[0, 9], [0.5, 24], [1, 42]], k), 4 + 26 * k); alive(k * 0.9);
        return { pose: { px: hx, py: hy, f: feet(), u, yaw: 90 * s.dir }, done: t >= d + st.sec, contact: both };
      }
      case "rise": {
        const down = clamp((top - F.py) / Math.max(0.05, top - 0.72)); const d = lerp(0.55, 1.15, down); const k = clamp(t / d); if (k > 0.5) s.seated = false;
        const x1 = mid - s.dir * 0.0; u.spine = keys([[0, F.u.spine], [0.4, 12 + 24 * down], [0.75, 14], [1, 0]], k); u.head = -0.5 * u.spine; arms(keys([[0, F.u.armR], [0.35, 30], [1, 0]], k), keys([[0, F.u.elR], [0.4, 28], [1, 9]], k), lerp(F.u.wrR, 4, k));
        return { pose: { px: lerp(F.px, x1, smooth(k / 0.9)), py: lerp(F.py, top, smooth((k - 0.2 * down) / (1 - 0.2 * down))), f: feet(), u, yaw: 90 * s.dir }, done: k >= 1, contact: both };
      }
    }
  }

  private locomotion(s: State, st: Extract<Step, { k: "gait" | "brake" }>, t: number): { pose: Pose; done: boolean; contact: [boolean, boolean] } {
    let want = st.k === "gait" ? st.g : 0; let brake = st.k === "brake";
    if (st.k === "gait" && st.until !== undefined) {
      if (s.braking) brake = true;
      else if ((st.until - s.x) * s.dir < 6.5 && s.g > 0.3) { const c = this.copy(s); const b: Step = { k: "brake" }; for (let i = 0; i < 400; i++) if (this.locomotion(c, b, 0).done) break; if ((c.x - st.until) * s.dir >= 0) brake = s.braking = true; }
      if (brake) want = 0;
    }
    const rate = brake ? (s.g > 3 ? 2.2 : 1.9) : 2.0; s.g += clamp(want - s.g, -rate * STEP, rate * STEP); if (Math.abs(want - s.g) < 1e-6) s.g = want;
    const now = this.gaitPose(s, 0); const hz = this.mix(s.g, (d) => d.hz) * (1 + 0.025 * drift(this.seed, 32, s.cyc)); const dph = hz * STEP; const nx = this.gaitPose(s, dph); const phase = s.ph;
    const p = [phase - Math.floor(phase), phase + 0.5 - Math.floor(phase + 0.5)] as const; const stance = this.mix(s.g, (d) => d.stance); const air = !now.st[0] && !now.st[1];
    if (!air) { // the carrying foot pushes the body forward: it stands still, the pelvis moves
      const i = now.st[0] && (!now.st[1] || Math.min(...now.rel[0]!.map((q) => q[1])) <= Math.min(...now.rel[1]!.map((q) => q[1]))) ? 0 : 1; let j = 0; now.rel[i]!.forEach((q, k) => { if (q[1] < now.rel[i]![j]![1]) j = k; });
      const v = -(nx.rel[i]![j]![0] - now.rel[i]![j]![0]) / STEP; s.vx += (Math.max(0, v) - s.vx) * 0.22;
    }
    s.x += s.dir * s.vx * STEP;
    const drag = ([0, 1] as const).filter((i) => s.lock[i]).map((i) => s.off[i][0]); if (drag.length && !air) { const d = (drag.reduce((q, v) => q + v, 0) / drag.length) * 0.12; s.x += d; for (const i of [0, 1] as const) s.off[i][0] -= d; }
    const cur = this.gaitPose(s, 0); const f: Foot[] = [];
    for (const i of [0, 1] as const) {
      const { x, y, a } = cur.f[i]; const load = cur.st[i] && !air && s.ph + (i ? 0.5 : 0) >= s.free[i]! && (s.lock[i] !== null || y + s.off[i][1] - this.lowest(a) < 0.02); // a foot left behind lifts early
      if (load) {
        const c = Math.cos(a * D), k = Math.sin(a * D); const pts = this.body.sole.map(([sx, sy]) => [s.dir * (sx * c - sy * k), sx * k + sy * c] as const); let j = 0; pts.forEach((q, n) => { if (q[1] < pts[j]![1] - 1e-9) j = n; });
        const lk = s.lock[i]; const ax = lk ? lk.x - pts[lk.j]![0] : x + s.off[i][0]; // rolling from heel to toe: hand over the lock at the foot's present place
        if (!lk || lk.j !== j) s.lock[i] = { j, x: ax + pts[j]![0] };
        s.off[i][0] = s.lock[i]!.x - pts[j]![0] - x; const gy = -pts[j]![1] - y; s.off[i][1] += (gy - s.off[i][1]) * 0.35;
      } else { s.lock[i] = null; const e = Math.exp(-STEP / 0.1); s.off[i][0] *= e; s.off[i][1] *= e; }
      f.push({ x: x + s.off[i][0], y: Math.max(y + s.off[i][1], this.lowest(a)), a });
    }
    // the pelvis follows softly, never higher than the loaded legs can reach
    s.y += (cur.py - s.y) * 0.45; for (const i of [0, 1] as const) if (s.lock[i]) { const cap = f[i]!.y + Math.sqrt(Math.max(0.1, 0.9992 ** 2 - (f[i]!.x - s.x) ** 2)); if (cap < s.y - 0.012 && s.lock[1 - i]) { s.lock[i] = null; s.free[i] = Math.ceil(s.ph + (i ? 0.5 : 0)); } else s.y = Math.min(s.y, cap); }
    // a foot in the air never drags a locked-straight leg behind it: the knee keeps a little bend (fades in with speed)
    const reach = 0.9992 - 0.028 * clamp(s.g / 3); for (const i of [0, 1] as const) if (!s.lock[i]) { const q = f[i]!, dx = q.x - s.x, dy = q.y - s.y, d = Math.hypot(dx, dy); if (d > reach) { q.x = s.x + (dx / d) * reach; q.y = Math.max(s.y + (dy / d) * reach, this.lowest(q.a)); s.off[i] = [q.x - cur.f[i].x, q.y - cur.f[i].y]; } }
    s.brk += ((brake ? Math.min(1, s.g / 2) : 0) - s.brk) * 0.09; s.ph += dph; s.cyc += dph; const m = this.mix.bind(this, s.g); const [sw, ce, el, es] = [0, 1, 2, 3].map((n) => m((d) => d.arm[n]!)) as [number, number, number, number]; const u: Upper = { ...U0 }; const lean = m((d) => d.lean) + 1.2 * Math.min(1, s.g) * Math.cos(4 * Math.PI * phase) - 5 * s.brk;
    const vary = 1 + 0.08 * drift(this.seed, 33, s.cyc); const arm = (q: number): [number, number, number] => [ce - sw * vary * Math.cos(2 * Math.PI * (q - 0.03)) + lean, el - es * Math.cos(2 * Math.PI * (q - 0.09)), 5 - 6 * Math.min(1, s.g) * Math.sin(2 * Math.PI * (q - 0.03))];
    u.spine = lean; u.head = -0.62 * lean + 1.5 * drift(this.seed, 4, s.n * STEP * 0.6); [u.armL, u.elL, u.wrL] = arm(p[0]); [u.armR, u.elR, u.wrR] = arm(p[1]);
    // pelvis: as high as the loaded legs allow, filtered
    const done = brake ? s.g < 1e-3 : st.k === "gait" && st.until === undefined && t >= st.sec - STEP / 2; if (done) s.braking = false; if (done && brake) { s.g = 0; s.vx = 0; }
    return { pose: { px: s.x, py: s.y, f: f as [Foot, Foot], u, yaw: 90 * s.dir }, done, contact: [s.lock[0] !== null, s.lock[1] !== null] };
  }

  // ------------------------------------------------------------------------------------------------ output
  /** Upper arm and elbow that bring the wrist to a point: ahead and below the shoulder. */
  private solve(wx: number, wy: number, soft: number): [number, number] {
    const B = this.body.arm!;
    // the elbow never locks: beyond `soft` of the full length the arm only approaches straight, it does not snap to it
    const full = (B.upper + B.fore) * 0.9985, near = full * soft; const raw = Math.max(Math.hypot(wx, wy), Math.abs(B.upper - B.fore) + 1e-3); const d = raw <= near ? raw : near + (full - near) * (1 - Math.exp(-(raw - near) / (full - near))); const base = Math.atan2(wx, wy);
    const A = Math.acos(clamp((B.upper ** 2 + d * d - B.fore ** 2) / (2 * B.upper * d), -1, 1)), C = Math.acos(clamp((B.fore ** 2 + d * d - B.upper ** 2) / (2 * B.fore * d), -1, 1)); return [(base - A) / D, (A + C) / D];
  }
  /** The hands layer, on top of whatever the body does: carrying keeps the object upright, reaching puts the hand on a point. */
  private hands(s: State, p: Pose, side: number, knees: [[number, number], [number, number]]): { arm: [Limb, Limb]; grip: [number, number, number] | null } {
    const u = p.u; const out: [Limb, Limb] = [[u.armL, u.elL, u.wrL, u.twL], [u.armR, u.elR, u.wrR, u.twR]]; const B = this.body.arm; if (!B) return { arm: out, grip: null };
    const h = s.hand; const a = out[h]!; const lean = u.spine; const swing = a[0] - lean;
    // carrying: the elbow a little bent, the swing calmed, the hand kept level
    const c = s.carry; let up = lerp(a[0] - lean, 4 + 0.22 * swing, c), el = lerp(a[1], 34 + 0.15 * (a[1] - 9), c); let wr = lerp(a[2], -(up + el), c);
    const sh = (d: number): [number, number] => [d * (B.shoulder[0] * Math.cos(lean * D) + B.shoulder[1] * Math.sin(lean * D)), B.shoulder[1] * Math.cos(lean * D) - B.shoulder[0] * Math.sin(lean * D)]; const [sx, sy] = sh(side);
    const solve = this.solve.bind(this);
    if (s.brace > 0) { const o = out[1 - h]!, kn = knees[1 - h]!; const [iu, ie] = solve(kn[0] + 0.03 - sx * side, sy - kn[1] + 0.17, 0.8); const w = s.brace; o[0] = lerp(o[0] - lean, iu, w) + lean; o[1] = lerp(o[1], ie, w); o[2] = lerp(o[2], 14 - (iu + ie), w); } // just below the knee, so the elbow stays under the back
    if (s.reach && s.reach.w > 0) {
      const tc = Math.cos(s.reach.tilt * D), ts = Math.sin(s.reach.tilt * D); const [iu, ie] = solve((s.reach.x - p.px - sx) * side - (B.grip[0] * tc - B.grip[1] * ts), p.py + sy - (s.reach.y - (B.grip[0] * ts + B.grip[1] * tc)), 0.945); const w = s.reach.w;
      up = lerp(up, s.reach.over && iu < -90 ? iu + 360 : iu, w); el = lerp(el, ie, w); wr = lerp(wr, s.reach.tilt - ((s.reach.over && iu < -90 ? iu + 360 : iu) + ie), w); if (c > 0.99 || w > 0.999) wr = lerp(wr, s.reach.tilt * w - (up + el), Math.max(c, w));
    }
    if (s.point && s.point.w > 0) { const w = s.point.w; const dir = Math.atan2((s.point.x - p.px - sx) * side, p.py + sy - s.point.y) / D; up = lerp(up, dir - 5, w); el = lerp(el, 7, w); wr = lerp(wr, -1, w); }
    out[h] = [up + lean, el, wr, a[3] * (1 - c) * (1 - (s.reach?.w ?? 0)) * (1 - (s.point?.w ?? 0))]; const q1 = up * D, q2 = (up + el) * D, q3 = (up + el + wr) * D;
    const gx = sx + side * (B.upper * Math.sin(q1) + B.fore * Math.sin(q2) + B.grip[0] * Math.cos(q3) - B.grip[1] * Math.sin(q3)), gy = sy - B.upper * Math.cos(q1) - B.fore * Math.cos(q2) + B.grip[0] * Math.sin(q3) + B.grip[1] * Math.cos(q3);
    return { arm: out, grip: [p.px + gx, p.py + gy, (q3 / D) * side] };
  }

  private frame(s: State, st: Step, p: Pose, contact: [boolean, boolean], shape: Array<{ curl: number; spread: number; index: number; pocket?: boolean }>): MotionFrame {
    const t = (s.n - 1) * STEP; const B = this.body; const side = p.yaw >= 0 ? 1 : -1; const leg = (f: Foot): [number, number, number] => {
      const dx = (f.x - p.px) * side, dy = p.py - f.y; const d = clamp(Math.hypot(dx, dy), Math.abs(B.thigh - B.shin) + 1e-3, 0.99995 * (B.thigh + B.shin)); const base = Math.atan2(dx, dy);
      const a = Math.acos(clamp((B.thigh ** 2 + d * d - B.shin ** 2) / (2 * B.thigh * d), -1, 1)), b = Math.acos(clamp((B.shin ** 2 + d * d - B.thigh ** 2) / (2 * B.shin * d), -1, 1)); return [(base + a) / D, (a + b) / D, f.a];
    };
    const L = leg(p.f[0]), Rr = leg(p.f[1]); const real = (l: [number, number, number]): Foot => ({ x: p.px + side * (B.thigh * Math.sin(l[0] * D) + B.shin * Math.sin((l[0] - l[1]) * D)), y: p.py - B.thigh * Math.cos(l[0] * D) - B.shin * Math.cos((l[0] - l[1]) * D), a: l[2] }); const blink = this.blink(t); const u = p.u; const effort = clamp((s.g - 2) / 3);
    const sole = (f: Foot): [number, number, number] => { let b: [number, number, number] = [0, 9, 0]; for (const [j, [x, y]] of B.sole.entries()) { const q: [number, number, number] = [f.x + side * (x * Math.cos(f.a * D) - y * Math.sin(f.a * D)), f.y + x * Math.sin(f.a * D) + y * Math.cos(f.a * D), j]; if (q[1] < b[1] - 1e-9) b = q; } return b; };
    const H = this.hands(s, p, side, [L, Rr].map((l) => [B.thigh * Math.sin(l[0]! * D), -B.thigh * Math.cos(l[0]! * D)]) as [[number, number], [number, number]]); if (s.held && H.grip) { const q = s.props[s.held]!; const r = (H.grip[2] - side * (s.reach ? s.reach.tilt * s.reach.w : 0) + side * s.tip) * D; // the hand may turn, the object stays upright
      q.x = H.grip[0] + q.grip * Math.sin(r); q.y = H.grip[1] - q.grip * Math.cos(r); q.a = r / D; }
    const onWay = (q: [number, number, number]): [number, number, number] => [wx(q[0]), q[1], q[2]]; const cosw = Math.cos(s.way * D); const wx = (x: number): number => p.px - s.shift + (x - p.px) * cosw; // onto the way
    const props = Object.fromEntries(Object.entries(s.props).map(([k, q]) => [k, s.deep ? { x: q.held ? wx(q.x) : q.x - s.shift, y: q.y, z: q.z ?? 0, a: q.a, held: q.held } : { x: q.x, y: q.y, a: q.a, held: q.held }]));
    const name = st.k === "gait" ? (st.until !== undefined && s.braking ? "stop" : WALK_LABEL[Math.round(s.g)]!) : st.k === "brake" ? "stop" : st.k === "stand" ? (st.as ?? (st.pitch === undefined ? "idle" : "look")) : st.k === "rise" ? "stand_up" : st.k === "take" ? (st.as ?? (st.at === undefined ? "pick_up" : "receive")) : st.k === "steps" ? "step" : st.k === "mouth" ? st.as : st.k === "place" ? (st.at === undefined ? "put_down" : "give") : st.k;
    const yaw = s.veer > 0 ? lerp(p.yaw, side * (s.seen > 0 ? 1 : 179), smooth(s.veer)) : p.yaw;
    const [al, ar] = H.arm; const more = s.layers.filter((l) => l.over && l.n0 < s.n).map((l) => ` + ${l.name}`).join(""); const [cl, cr] = shape as [(typeof shape)[0], (typeof shape)[0]]; const fingers = (["thumb", "middle", "ring", "little"] as const).flatMap((f) => (["l", "r"] as const).flatMap((q) => { const v = Math.max(shape[q === "r" ? 1 : 0]!.index, s.point && s.hand === (q === "r" ? 1 : 0) ? s.point.w : 0); return v > 0 ? [[`finger_${q}_${f}_curl`, v] as const] : []; }));
    return { t, props, skill: (s.held && (st.k === "gait" || st.k === "stand") ? `${name} + carry` : name) + more, root: s.deep ? { x: p.px - s.shift, y: p.py, z: s.z, way: s.way } : { x: p.px, y: p.py }, contact: { l: contact[0], r: contact[1] }, sole: s.deep ? { l: onWay(sole(real(L))), r: onWay(sole(real(Rr))) } : { l: sole(real(L)), r: sole(real(Rr)) }, channels: {
      body_yaw: yaw, // one degree off, so that left and right stay known
      head_yaw: 0 - side * (u.turn - (90 - Math.abs(p.yaw)) * (s.open > 0 ? 1 : 0)) + (s.veer > 0 && s.seen > 0 ? p.yaw - yaw : 0), // the face keeps its direction while the body turns under it
      head_roll: side * u.roll, spine_bend: u.spine, head_pitch: u.head, breath: 0.5 + 0.5 * Math.sin(2 * Math.PI * (t * lerp(0.27, 0.62, effort))), lid_l: blink, lid_r: blink,
      arm_l_upper: al[0], arm_l_lower: al[1], wrist_l_bend: al[2], arm_r_upper: ar[0], arm_r_lower: ar[1], wrist_r_bend: ar[2], arm_l_twist: al[3], arm_r_twist: ar[3], shoulder_l_raise: u.shrug, shoulder_r_raise: u.shrug,
      hand_l_curl: Math.max(cl.curl, s.hand === 0 ? s.curl : 0), hand_r_curl: Math.max(cr.curl, s.hand === 1 ? s.curl : 0), hand_l_spread: cl.spread, hand_r_spread: cr.spread,
      ...Object.fromEntries(fingers), ...(s.open > 0 ? { x_arm_l_out: u.outL, x_arm_r_out: u.outR } : {}), ...(cl.pocket ? { x_pocket_l: 1 } : {}), ...(cr.pocket ? { x_pocket_r: 1 } : {}),
      leg_l_upper: L[0], leg_l_lower: L[1], ankle_l: L[2], leg_r_upper: Rr[0], leg_r_lower: Rr[1], ankle_r: Rr[2] } };
  }
  private blink(t: number): number { let v = 0; const c = Math.floor(t / 3.1); for (let i = c - 1; i <= c + 1; i++) { const at = (i + 0.15 + 0.7 * hash01(this.seed + 77, i + 50)) * 3.1; const q = t - at; if (q >= 0 && q < 0.2) v = Math.max(v, q < 0.06 ? q / 0.06 : q < 0.1 ? 1 : 1 - (q - 0.1) / 0.1); } return v; }
}
