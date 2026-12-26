import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { HUMANOID_CHANNELS } from "../../contracts/src/character.ts";
import { GAITS, HANDOVER, MotionEngine, type Body, type Goal, type MotionFrame, type Script } from "../src/index.ts";

const lib = JSON.parse(readFileSync(new URL("../library/gaits.json", import.meta.url), "utf8"));
const sole = [[-0.074, -0.127], [0.155, -0.127], [0.252, -0.122]] as const;
/** Different proportions, nothing else: the skills must work for all of them. */
const BODIES: Record<string, Body> = {
  /** Measured from the second drawn character. */
  man: { thigh: 0.4948, shin: 0.5052, sole: [[-0.081, -0.099], [0.17, -0.104], [0.246, -0.075]] },
  reference: { thigh: 0.463, shin: 0.537, sole },
  long_thigh: { thigh: 0.54, shin: 0.46, sole },
  big_feet: { thigh: 0.5, shin: 0.5, sole: [[-0.1, -0.16], [0.2, -0.16], [0.33, -0.15]] },
};
const run = (s: Script, b: Body = BODIES.reference!, seed = 7): MotionFrame[] => new MotionEngine(b, lib, seed).run(s);
const LEGS = ["leg_l_upper", "leg_l_lower", "leg_r_upper", "leg_r_lower"];
/** Largest change between two frames (1/60 s), and the largest one-frame snap of the pelvis. */
const check = (f: MotionFrame[]): { slip: number; sink: number; leg: number; upper: number; root: number } => {
  let slip = 0, sink = 0, leg = 0, upper = 0, root = 0;
  for (let i = 1; i < f.length; i++) {
    const a = f[i - 1]!, b = f[i]!; const flip = Math.sign(a.channels.body_yaw!) !== Math.sign(b.channels.body_yaw!);
    for (const s of ["l", "r"] as const) { sink = Math.min(sink, b.sole[s][1]); if (!flip && a.contact[s] && b.contact[s] && a.sole[s][2] === b.sole[s][2]) slip = Math.max(slip, Math.abs(a.sole[s][0] - b.sole[s][0])); }
    if (!flip) for (const c of LEGS) leg = Math.max(leg, Math.abs(a.channels[c]! - b.channels[c]!));
    for (const c of ["spine_bend", "head_pitch"]) upper = Math.max(upper, Math.abs(a.channels[c]! - b.channels[c]!));
    if (i > 1) { const z = f[i - 2]!; root = Math.max(root, Math.abs(b.root.x - 2 * a.root.x + z.root.x), Math.abs(b.root.y - 2 * a.root.y + z.root.y)); }
  }
  return { slip, sink, leg, upper, root };
};
const SKILLS: Record<string, Goal[]> = {
  idle: [{ do: "idle", sec: 3 }], look: [{ do: "look", pitch: -20, sec: 1.5 }],
  ...Object.fromEntries(GAITS.slice(1).map((g) => [g, [{ do: "move", gait: g, sec: 5 }, { do: "stop" }] as Goal[]])),
  turn: [{ do: "turn", to: "left" }, { do: "turn", to: "right" }], bend: [{ do: "bend", hold: 0.3 }], jump: [{ do: "jump", height: 0.28, travel: 1 }],
  sit: [{ do: "sit", x: 0.2, height: 0.7, facing: "right", sec: 1 }, { do: "stand_up" }],
};

describe("every skill, on every body", () => {
  for (const [bn, body] of Object.entries(BODIES)) for (const [name, s] of Object.entries(SKILLS))
    it(`${name} / ${bn}`, () => {
      const c = check(run([{ do: "idle", sec: 0.3 }, ...s, { do: "idle", sec: 0.5 }], body));
      expect(c.sink, "through the floor").toBeGreaterThan(-0.002);
      expect(c.slip, "planted foot slides").toBeLessThan(0.03);
      expect(c.leg, "leg snaps, degrees per frame").toBeLessThan(30);
      expect(c.upper).toBeLessThan(8);
      expect(c.root, "pelvis snaps").toBeLessThan(0.09);
    });
});

describe("contract", () => {
  it("writes only erkasa.humanoid/1 channels, always finite", () => {
    for (const f of run([{ do: "move", gait: "run", sec: 1 }, { do: "sit", x: 9, height: 0.7, facing: "right", sec: 0.5 }]))
      for (const [k, v] of Object.entries(f.channels)) { expect(HUMANOID_CHANNELS).toContain(k); expect(Number.isFinite(v)).toBe(true); }
  });
  it("is deterministic, and another seed moves differently", () => {
    const s: Script = [{ do: "move", gait: "walk", sec: 3 }, { do: "stop" }, { do: "idle", sec: 2 }];
    expect(run(s)).toEqual(run(s)); expect(run(s, undefined, 8)).not.toEqual(run(s));
  });
  it("does not repeat itself: two walk cycles are not the same", () => {
    const f = run([{ do: "move", gait: "walk", sec: 8 }]).slice(180); const amp = (a: number): number => Math.max(...f.slice(a, a + 66).map((q) => q.channels.leg_l_upper!));
    expect(Math.abs(amp(0) - amp(130))).toBeGreaterThan(0.05);
  });
});

describe("planner", () => {
  it("goes to a place, ahead and behind, near and far", () => {
    for (const x of [0.6, 3, 9, 24, -5]) { const f = run([{ do: "go", x }, { do: "idle", sec: 0.6 }]); expect(Math.abs(f.at(-1)!.root.x - x), `to ${x}`).toBeLessThan(0.35); }
  });
  it("picks a faster gait for a longer way", () => {
    const top = (x: number): number => Math.max(...run([{ do: "go", x }]).map((f) => (GAITS as readonly string[]).indexOf(f.skill))); expect(top(1.8)).toBeLessThan(top(12)); expect(top(12)).toBeLessThan(top(30));
  });
  it("stands up before it walks when it is seated", () => {
    const names = [...new Set(run([{ do: "sit", x: 4, height: 0.7, facing: "right", sec: 0.5 }, { do: "move", gait: "walk", sec: 1 }]).map((f) => f.skill))]; expect(names.indexOf("stand_up")).toBeGreaterThan(names.indexOf("sit")); 
  });
});

describe("interruption", () => {
  it("any skill can be cut at any moment without a snap", () => {
    const next: Goal[] = [{ do: "move", gait: "walk", sec: 1.2 }, { do: "idle", sec: 0.8 }, { do: "turn", to: "left" }];
    const bad: string[] = [];
    for (const [n, s] of Object.entries(SKILLS)) for (const cut of [0.2, 0.45, 0.62, 0.8, 1.1]) for (const g of next) {
      const c = check(run([{ do: "idle", sec: 0.3 }, { ...s[0]!, cut }, g, { do: "idle", sec: 0.4 }]));
      if (c.sink < -0.002 || c.leg > 32 || c.root > 0.09 || c.upper > 9) bad.push(`${n}@${cut}->${g.do} leg ${c.leg.toFixed(1)} root ${c.root.toFixed(3)} upper ${c.upper.toFixed(1)} sink ${c.sink.toFixed(3)}`);
    }
    expect(bad).toEqual([]);
  });
});

/** The two drawn characters, measured. */
const ARTA: Body = {"thigh": 0.4628, "shin": 0.5372, "arm": {"shoulder": [-0.0404, 0.5771], "upper": 0.2986, "fore": 0.2719, "grip": [0.0319, -0.1256]}, "sole": [[-0.0743, -0.1272], [0.1554, -0.1272], [0.2522, -0.1216]]} as unknown as Body;
const MAN: Body = {"thigh": 0.4948, "shin": 0.5052, "arm": {"shoulder": [-0.0367, 0.5664], "upper": 0.2961, "fore": 0.3351, "grip": [0.0347, -0.1369]}, "sole": [[-0.0812, -0.0989], [0.1698, -0.1042], [0.2458, -0.075]]} as unknown as Body;
describe("objects", () => {
  const glass = { x: 2.6, y: 0, grip: 0.058 }; const ARMS = ["arm_r_upper", "arm_r_lower", "arm_l_upper", "arm_l_lower"];
  const go = (s: Script, b: Body, props = { glass }): MotionFrame[] => new MotionEngine(b, lib, 7).run(s, 0, "right", props);
  const arms = (f: MotionFrame[]): number => { let m = 0; for (let i = 1; i < f.length; i++) if (Math.sign(f[i]!.channels.body_yaw!) === Math.sign(f[i - 1]!.channels.body_yaw!)) for (const c of ARMS) m = Math.max(m, Math.abs(f[i]!.channels[c]! - f[i - 1]!.channels[c]!)); return m; };
  for (const [n, b] of Object.entries({ arta: ARTA, man: MAN })) for (const [w, x0, y0, x1, y1] of [["floor to table", 2.6, 0, 6.1, 1], ["table to floor", 3, 1, 6, 0], ["shelf to table, behind", 3, 1.25, -2, 0.95], ["low stool", 1.4, 0.4, 4, 1]] as const)
    it(`carries a glass: ${w} / ${n}`, () => {
      const f = go([{ do: "pick_up", id: "glass" }, { do: "put_down", x: x1, y: y1 }, { do: "idle", sec: 0.5 }], b, { glass: { x: x0, y: y0, grip: 0.058 } });
      let taken = 0, left = 0;
      for (let i = 1; i < f.length; i++) {
        const a = f[i - 1]!.props.glass!, c = f[i]!.props.glass!;
        if (a.held !== c.held) { expect(Math.hypot(a.x - c.x, a.y - c.y), "jumps when it changes hands").toBeLessThan(0.004); if (c.held) taken++; else left++; }
        if (!a.held && !c.held) expect([c.x, c.y]).toEqual([a.x, a.y]);
        if (c.held) { expect(Math.abs(c.a), "spills").toBeLessThan(8); expect(f[i]!.channels[Math.sign(f[i]!.channels.body_yaw!) > 0 ? "hand_r_curl" : "hand_r_curl"]! + f[i]!.channels.hand_l_curl!).toBeGreaterThan(0.5); }
        expect(c.y, "through the floor").toBeGreaterThan(-0.004);
      }
      expect([taken, left]).toEqual([1, 1]); expect(f.at(-1)!.props.glass!.x).toBeCloseTo(x1, 3); expect(f.at(-1)!.props.glass!.y).toBeCloseTo(y1, 3);
      const c = check(f); expect(c.sink).toBeGreaterThan(-0.002); expect(c.slip).toBeLessThan(0.03); expect(c.leg).toBeLessThan(30); expect(c.root).toBeLessThan(0.09); expect(arms(f), "arm snaps").toBeLessThan(22);
    });
  it("can be interrupted while picking up: before the grasp the glass stays, after it the glass comes along", () => {
    const base = go([{ do: "pick_up", id: "glass" }], ARTA); const t0 = base.find((f) => f.skill === "pick_up")!.t;
    for (const [dt, held] of [[0.4, false], [0.9, false], [1.4, true], [1.9, true]] as const) {
      const f = go([{ do: "pick_up", id: "glass", cut: t0 + dt }, { do: "move", gait: "walk", sec: 1.5 }, { do: "stop" }], ARTA); expect(f.at(-1)!.props.glass!.held, `cut at ${dt}`).toBe(held);
      const c = check(f); expect(c.leg).toBeLessThan(32); expect(c.root).toBeLessThan(0.09); expect(arms(f)).toBeLessThan(22);
    }
  });
  it("never refuses quietly: nothing to take, nothing to put down", () => {
    expect(() => go([{ do: "pick_up", id: "nothing" }, { do: "idle", sec: 0.2 }], ARTA)).toThrow(/there is no "nothing"/); expect(() => go([{ do: "put_down", x: 3, y: 1 }, { do: "idle", sec: 0.2 }], ARTA)).toThrow(/nothing in the hand/);
  });
});

describe("two characters", () => {
  const g = 0.058; const at = 9;
  for (const [n, from, to] of [["arta to man", ARTA, MAN], ["man to arta", MAN, ARTA]] as const) for (const y of [1.05, 1.24])
    it(`hands a glass over at one point and one moment: ${n}, height ${y}`, () => {
      const giver = new MotionEngine(from, lib, 7), taker = new MotionEngine(to, lib, 21); const x = 3.4;
      const a = giver.run([{ do: "pick_up", id: "glass" }, { do: "give", x, y, at }, { do: "idle", sec: 0.8 }], 0, "right", { glass: { x: 1.6, y: 0, grip: g } });
      const b = taker.run([{ do: "idle", sec: at - 1.2 }, { do: "receive", id: "glass", x, y, at }, { do: "idle", sec: 0.8 }], x + taker.stoop(y, g, HANDOVER).ahead - 0.03, "left", { glass: { x: 0, y: 9, grip: g } });
      const ia = a.findIndex((f, i) => i > 0 && a[i - 1]!.props.glass!.held && !f.props.glass!.held), ib = b.findIndex((f) => f.props.glass!.held);
      expect(Math.abs(ia - ib), "lets go and takes at the same moment").toBeLessThanOrEqual(1);
      const p = a[ia - 1]!.props.glass!, q = b[ib]!.props.glass!; expect(Math.hypot(p.x - q.x, p.y - q.y), "same place").toBeLessThan(0.006);
      for (const f of [...a, ...b]) if (f.props.glass!.held) expect(Math.abs(f.props.glass!.a), "stays upright").toBeLessThan(8);
      for (const f of [a, b]) { const c = check(f); expect(c.leg).toBeLessThan(30); expect(c.root).toBeLessThan(0.09); expect(c.slip).toBeLessThan(0.03); }
    });
  it("points: the finger line passes through the place, only the index is straight", () => {
    for (const b of [ARTA, MAN]) for (const [x, y] of [[1.6, 0.1], [2, 1.7], [3, 1]] as const) {
      const f = new MotionEngine(b, lib, 3).run([{ do: "point", x, y, sec: 2.4 }])[84]!; const c = f.channels, r = Math.PI / 180, a = b.arm!; const l = c.spine_bend! * r;
      const sx = f.root.x + a.shoulder[0] * Math.cos(l) + a.shoulder[1] * Math.sin(l), sy = f.root.y + a.shoulder[1] * Math.cos(l) - a.shoulder[0] * Math.sin(l); const q1 = (c.arm_r_upper! - c.spine_bend!) * r, q2 = q1 + c.arm_r_lower! * r, q3 = q2 + c.wrist_r_bend! * r;
      const wx = sx + a.upper * Math.sin(q1) + a.fore * Math.sin(q2), wy = sy - a.upper * Math.cos(q1) - a.fore * Math.cos(q2); const want = Math.atan2(x - wx, wy - y); expect(Math.abs(want - q3) / r, `${x},${y}`).toBeLessThan(8);
      expect(c.finger_r_middle_curl!).toBeGreaterThan(0.9); expect(c.finger_r_index_curl ?? 0).toBe(0);
    }
  });
});
