/**
 * The register of skills: what a character can be asked to do, and how sure we are of it. The engine refuses everything
 * that is not here as `tested` or `partial`, so a movement can be missing, but never missing in silence.
 *
 *   tested      built, and a test of its own passes (test/skills.test.ts refuses a `tested` skill without one)
 *   partial     works, with a gap that `why` names
 *   missing     could be built on what exists; nobody has yet
 *   impossible  needs something the engine or the drawings do not have; `why` says what
 */
import type { Body, Goal } from "./types.ts";
import { GESTURES, REACTIONS, isPlain, type Gesture, type PlainGesture } from "./gestures.ts";

export type Status = "tested" | "partial" | "missing" | "impossible";
export interface Skill {
  status: Status; group: "body" | "objects" | "gestures" | "emotions" | "together" | "head" | "social";
  /** Free hands it needs, whether it can be done sitting, whether it can lie over another movement (`with`). */
  hands?: 0 | 1 | 2; seated?: boolean; over?: boolean;
  /** Drawings without which it looks wrong: hand shapes. */
  shapes?: string[];
  /** Heads drawn from these angles; without them the engine refuses. */
  views?: number[];
  body_views?: number[];
  why?: string;
}
const T = (group: Skill["group"], o: Partial<Skill> = {}): Skill => ({ status: "tested", group, ...o });
const P = (group: Skill["group"], why: string, o: Partial<Skill> = {}): Skill => ({ status: "partial", group, why, ...o });
const M = (group: Skill["group"], why: string): Skill => ({ status: "missing", group, why });
const X = (group: Skill["group"], why: string): Skill => ({ status: "impossible", group, why });
const g = (n: keyof typeof GESTURES): Partial<Skill> => ({ hands: GESTURES[n].hands, seated: GESTURES[n].seated, over: true });
export const SKILLS = {
  idle: T("body", { seated: true }), move: T("body"), go: T("body"), stop: T("body"), bend: T("body"), jump: T("body"), sit: T("body"), stand_up: T("body"),
  turn: P("body", "goes through the front view without a 3/4 drawing, so it looks like a quick switch"),
  face_viewer: T("body", { body_views: [45] }), face_side: T("body"),
  dance: T("body", { hands: 2 }),
  look: P("head", "up and down only; to the side there is look_side", { seated: true }),
  pick_up: T("objects", { hands: 1, shapes: ["grip"] }), put_down: T("objects", { shapes: ["grip"] }), give: T("objects", { shapes: ["grip"] }), receive: T("objects", { hands: 1, shapes: ["grip"] }),
  point: T("objects", { shapes: ["point"] }),
  wave: T("gestures", { ...g("wave"), shapes: ["open"] }), clap: T("gestures", { ...g("clap"), shapes: ["open"] }), cross_arms: T("gestures", g("cross_arms")), shrug: T("gestures", { ...g("shrug"), shapes: ["open"] }), nod: T("gestures", g("nod")),
  talk: T("gestures", { hands: 1, seated: true, over: true, shapes: ["open", "point"] }),
  react: T("emotions", { seated: true, over: true }),
  play: T("gestures", { seated: true, over: true }),
  handshake: P("together", "the script says where and when; nothing brings two characters together by itself", { hands: 1 }),
  hug: P("together", "the script says where and when, and the arms do not press the other body", { hands: 2 }),
  show: T("gestures", { ...g("show"), shapes: ["open"] }),
  raise_hand: T("gestures", { ...g("raise_hand"), shapes: ["open"] }), lower_hand: T("gestures", { seated: true }), look_ahead: T("head", { seated: true }), open_arms: T("gestures", { ...g("open_arms"), shapes: ["open"] }), hands_on_hips: T("gestures", g("hands_on_hips")), shake_fist: T("gestures", { ...g("shake_fist"), shapes: ["fist"] }),
  reach_forward: T("gestures", g("reach_forward")), reach_back: T("gestures", g("reach_back")), beckon: T("gestures", { ...g("beckon"), shapes: ["open"] }), snap_fingers: P("gestures", "no drawing of the fingers that snap; the fist stands in for it", { ...g("snap_fingers"), shapes: ["fist"] }),
  look_side: P("head", "only to the side of the camera; the other side needs a head drawn from behind", { ...g("look_side"), views: [45] }), shake_head: T("head", { ...g("shake_head"), views: [45, 90] }), tilt_head: T("head", { ...g("tilt_head"), views: [45] }), look_at_camera: T("head", { ...g("look_at_camera"), views: [45, 90] }), look_over_shoulder: P("head", "the shoulders do not turn with the head", { ...g("look_over_shoulder"), views: [45, 90, 135] }),
  head_drop: T("head", g("head_drop")), head_raise: T("head", g("head_raise")), head_recoil: T("head", g("head_recoil")),
  excited: T("emotions", { ...g("excited"), shapes: ["fist"] }), frustrated: T("emotions", g("frustrated")), nervous: T("emotions", g("nervous")), confused: T("emotions", g("confused")), confident: T("emotions", g("confident")), disappointed: T("emotions", g("disappointed")), exhausted: T("emotions", g("exhausted")), curious: T("emotions", g("curious")), relieved: T("emotions", g("relieved")),
  think: T("social", g("think")), listen: T("social", g("listen")), apologize: T("social", g("apologize")), call_out: T("social", { ...g("call_out"), shapes: ["open"] }), wait: T("social", g("wait")),
  greet: T("social", { hands: 1, shapes: ["open"] }), farewell: T("social", { hands: 1, shapes: ["open"] }), explain: T("social", { hands: 2, shapes: ["open", "point"] }), argue: T("social", { hands: 1, shapes: ["open", "point", "fist"] }), celebrate: T("social", { hands: 2, shapes: ["open", "fist"] }), be_shocked: T("social", { shapes: ["open"] }),
  step: T("body"), dodge: T("body", g("dodge")), flail: T("body", { ...g("flail"), shapes: ["open"] }), hop: T("body"), double_jump: P("body", "two jumps in a row, not a second push in the air"), stumble: T("body", { hands: 2, shapes: ["open"] }), trip: P("body", "a walk that turns into a stumble; no foot catches on a real obstacle", { hands: 2, shapes: ["open"] }),
  drink: T("objects", { shapes: ["grip"] }), eat: P("objects", "no chewing, and the food does not get smaller", { shapes: ["grip"] }), drop: P("objects", "falls to the floor only, not onto a table", { shapes: ["grip"] }), throw: T("objects", { shapes: ["grip"] }), catch: T("objects", { hands: 1, shapes: ["grip"] }),
  push: P("objects", "the body only: no object moves with it", { ...g("push"), over: false, shapes: ["open"] }), pull: P("objects", "the body only: no object moves with it", { ...g("pull"), over: false, shapes: ["fist"] }),
  // ---- known, not built
  climb_stairs: M("body", "feet on steps of different heights"), kneel: M("body", "a knee as a support"), fall: M("body", "contact of the body with the floor"), lie_down: M("body", "contact of the body with the floor"), crawl: M("body", "hands as supports"), slide: M("body", "a foot that glides on purpose"), roll: M("body", "contact of the back with the floor"),
  phone: M("objects", "holding an object at the ear"), open_door: M("objects", "an object that turns around an axis"), close_door: M("objects", "an object that turns around an axis"), write: M("objects", "a pen that follows a line on a surface"), lean_on: M("objects", "a hand resting on a surface"),
  facepalm: M("gestures", "a hand on the face"), laugh: M("emotions", "a body rhythm with the voice"), cry: M("emotions", "tears and hands on the face"),
  high_five: M("together", "a point that two hands hit"), kiss: M("together", "two heads that meet"),
  // ---- impossible with what there is
  spin: X("body", "needs views between side and front"), 
  thumb_up: X("gestures", "needs a drawing of the hand with the thumb out"), thumb_down: X("gestures", "needs a drawing of the hand with the thumb out"), count_on_fingers: X("gestures", "needs drawings of single fingers"),
  carry_with_two_hands: X("objects", "the hands layer solves one hand for one object"), type_on_keyboard: X("objects", "needs drawings of single fingers"),
} as const satisfies Record<string, Skill>;
export type SkillName = keyof typeof SKILLS;
export const skill = (name: string): Skill | undefined => Object.hasOwn(SKILLS, name) ? SKILLS[name as SkillName] : undefined;

export type Code = "UNKNOWN" | "MISSING" | "IMPOSSIBLE" | "BAD_VALUE" | "NEEDS_ARMS" | "NOT_OVER" | "HAND_FULL" | "HANDS_EMPTY" | "NO_SUCH_OBJECT" | "OUT_OF_REACH" | "NOT_REACHED" | "NOTHING_KEPT" | "NEEDS_HEAD" | "NEEDS_VIEW" | "LATE" | "NO_MORE_TIME";
export class Refusal extends Error { readonly code: Code; constructor(code: Code, message: string) { super(message); this.name = "Refusal"; this.code = code; } }
/** What became of one goal. Only `done` means that it was carried out as asked. */
export interface Outcome { index: number; do: string; /** The composition this goal is a part of. */ of?: string; /** The accompanying gesture, when this line is about it. */ over?: true; status: "done" | "partial" | "cut" | "failed" | "not_started"; from?: number; to?: number; code?: Code; message?: string }

const num = (v: unknown, lo: number, hi: number, name: string, optional = false): void => {
  if (v === undefined && optional) return; if (typeof v !== "number" || !Number.isFinite(v) || v < lo || v > hi) throw new Refusal("BAD_VALUE", `${name} must be a number from ${lo} to ${hi}, not ${String(v)}`);
};
export const known = (name: unknown): Skill => {
  const s = skill(String(name)); if (!s) throw new Refusal("UNKNOWN", `"${String(name)}" is not in the register of skills`);
  if (s.status === "missing") throw new Refusal("MISSING", `"${String(name)}" is not built yet: ${s.why}`); if (s.status === "impossible") throw new Refusal("IMPOSSIBLE", `"${String(name)}" cannot be done now: ${s.why}`); return s;
};
/** Everything that can be known before a single frame is made. Throws a Refusal. */
export const checkGoal = (goal: Goal & { cut?: number; with?: Accompany }, body: Body): void => {
  const q = goal as unknown as Record<string, unknown>; const s = known(goal.do); const n = (k: string, lo: number, hi: number, o = false): void => num(q[k], lo, hi, `${goal.do}.${k}`, o);
  const plain: Gesture | undefined = isPlain(goal.do) ? GESTURES[goal.do] : undefined; const arms = (s.group === "objects" || s.group === "together") && !plain; if ((arms || plain?.touch) && !body.arm) throw new Refusal("NEEDS_ARMS", `${goal.do}: this body has no arm measures`);
  if ((goal.do === "drink" || goal.do === "eat" || [plain?.touch?.lead, plain?.touch?.other].some((q) => q && ["chin", "mouth", "head"].includes(q.at))) && !body.mouth) throw new Refusal("NEEDS_HEAD", `${goal.do}: this body does not say where the mouth is`);
  if (s.body_views?.some((v) => !body.body_views?.includes(v))) throw new Refusal("NEEDS_VIEW", `${goal.do}: this character has no body drawn at ${s.body_views.join(", ")} degrees`);
  if (s.views?.some((v) => !body.head_views?.includes(v))) throw new Refusal("NEEDS_VIEW", `${goal.do}: this character has no head drawn at ${s.views.filter((v) => !body.head_views?.includes(v)).join(", ")} degrees`);
  n("cut", 0, 600, true); const sec = (lo: number, o = false): void => n("sec", lo, 600, o); const place = (): void => { n("x", -1e4, 1e4); n("y", -0.01, 3); }; const at = (): void => n("at", 0, 1e4);
  switch (goal.do) {
    case "idle": sec(0.01); break;
    case "look": sec(0.8); n("pitch", -35, 40); break;
    case "move": sec(0.05); if (!["walk_slow", "walk", "walk_fast", "run", "sprint"].includes(goal.gait)) throw new Refusal("BAD_VALUE", `move.gait: "${String(goal.gait)}" is not a gait`); break;
    case "turn": if (goal.to !== "left" && goal.to !== "right") throw new Refusal("BAD_VALUE", "turn.to must be left or right"); break;
    case "go": n("x", -1e4, 1e4); break;
    case "bend": n("hold", 0, 600); break;
    case "jump": n("height", 0.03, 0.5); n("travel", 0, 1.8); break;
    case "sit": n("x", -1e4, 1e4); n("height", 0.4, 0.95); sec(0); break;
    case "pick_up": break;
    case "put_down": place(); break;
    case "point": place(); sec(1); break;
    case "give": case "receive": case "throw": case "catch": place(); at(); break;
    case "step": n("by", -1.5, 1.5); if (Math.abs(goal.by) < 0.05) throw new Refusal("BAD_VALUE", "step.by is too small to be a step"); n("pace", 0.6, 2.2, true); break;
    case "drink": case "eat": n("times", 1, 6, true); break;
    case "handshake": n("x", -1e4, 1e4); n("y", 1.1, 1.5); at(); sec(0.6, true); break;
    case "hug": n("x", -1e4, 1e4); at(); sec(0.6, true); break;
    case "dance": sec(1.5); n("bpm", 70, 170, true); break;
    case "talk": sec(0.8); n("energy", 0.2, 1.5, true); break;
    case "react": if (!REACTIONS[goal.feeling]) throw new Refusal("BAD_VALUE", `react: no body reaction for "${String(goal.feeling)}"`); sec(GESTURES[REACTIONS[goal.feeling]!].in + GESTURES[REACTIONS[goal.feeling]!].out + 0.2, true); break;
    default: if (plain) sec(goal.do === "nod" ? 0.9 : plain.in + plain.out + 0.2, true);
  }
  if (goal.with) { const w = known(goal.with.do); if (!w.over) throw new Refusal("NOT_OVER", `"${goal.with.do}" cannot lie over another movement`); num(goal.with.after, 0, 600, "with.after", true); checkGoal({ ...goal.with, ...(goal.with.do === "talk" ? { sec: goal.with.sec ?? 2 } : {}) } as Goal, body); if (arms || goal.do === "dance") throw new Refusal("NOT_OVER", `"${goal.do}" needs the arms itself; "${goal.with.do}" cannot lie over it`); }
};
export type Accompany = Extract<Goal, { do: PlainGesture | "react" | "play" }> & { after?: number } | { do: "talk"; sec?: number; energy?: number; beats?: readonly number[]; near?: boolean; after?: number };

/** The register for one drawn character: what its drawings lack lowers `tested` to `partial`. */
export const skillsOf = (c: { body: Body; shapes: readonly string[] }): Record<SkillName, Skill> => Object.fromEntries(Object.entries(SKILLS).map(([n, s0]) => {
  const s = s0 as Skill; const lack = (s.shapes ?? []).filter((q) => !c.shapes.includes(q)); if ((s.group === "objects" || s.group === "together") && !c.body.arm && (s.status === "tested" || s.status === "partial")) return [n, { ...s, status: "impossible", why: "the body has no arm measures" }];
  if (s.body_views?.some((v) => !c.body.body_views?.includes(v))) return [n, { ...s, status: "impossible", why: `no body drawn at ${s.body_views.join(", ")} degrees` }];
  if (s.views?.some((v) => !c.body.head_views?.includes(v))) return [n, { ...s, status: "impossible", why: `no head drawn at ${s.views.join(", ")} degrees` }];
  return [n, lack.length && s.status === "tested" ? { ...s, status: "partial", why: `no drawing of the hand: ${lack.join(", ")}` } : s];
})) as Record<SkillName, Skill>;
