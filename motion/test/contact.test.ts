import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { contact, type Body, type Look } from "../src/index.ts";

type File = { program: contact.Program; world: contact.World; stands: number[]; around?: number; approved: boolean };
const DIR = new URL("../library/programs/", import.meta.url), all = Object.fromEntries(readdirSync(DIR).map((f) => [f.replace(".json", ""), JSON.parse(readFileSync(new URL(f, DIR), "utf8")) as File]));
const ARTA: Body = { thigh: 0.4628, shin: 0.5372, arm: { shoulder: [-0.0404, 0.5771], upper: 0.2986, fore: 0.2719, grip: [0.0319, -0.1256] }, mouth: [0.154, 0.834], sole: [[-0.0743, -0.1272], [0.1554, -0.1272], [0.2522, -0.1216]] };
const MAN: Body = { thigh: 0.4948, shin: 0.5052, arm: { shoulder: [-0.0367, 0.5664], upper: 0.2961, fore: 0.3351, grip: [0.0347, -0.1369] }, mouth: [0.189, 0.79], sole: [[-0.0812, -0.0989], [0.1698, -0.1042], [0.2458, -0.075]] };
const LOOK = { side: { up: ["calm", "angry", "smile"], low: ["calm", "angry", "smile"], hands: ["relaxed", "fist", "grip"] } } as unknown as Look;
const says = (f: () => unknown): string => { try { f(); return ""; } catch (e) { return (e as Error).message; } };
const run = (name: string, b: Body, seed = 1) => { const j = all[name]!; const p = contact.plan(j.program, j.world, b, { around: j.around ?? 0, stands: j.stands, seed }); return { j, p, fr: contact.act(p, b, LOOK, { seed }) }; };

describe("a body and the things of the world", { timeout: 240000 }, () => {
  it.each(Object.keys(all).flatMap((n) => [[n, "Arta", ARTA], [n, "man", MAN]] as const))("%s, %s: what is held stays in the hand, feet stay, nothing jumps", (name, _, body) => {
    const { p, fr } = run(name, body), { q, n } = p.solved; expect(p.solved.miss).toBeLessThan(0.01);
    for (let f = 0; f < fr.length; f++) for (const h of [0, 1]) if (p.moments[f]!.grip[h]! >= 1) { const s = contact.where(q, f * n, p.moments[f]!.hands[h]!); expect(Math.hypot(fr[f]!.hands[h]![0] - s[0], fr[f]!.hands[h]![1] - s[1]), `hand ${h} at ${f}`).toBeLessThan(0.01); }
    for (let f = 1; f < fr.length; f++) { for (const k of [0, 1]) if (p.moments[f]!.feet[k]!.kind === "stand" && p.moments[f - 1]!.feet[k]!.kind === "stand") expect(Math.abs(q[f * n + 3 + 3 * k]! - q[(f - 1) * n + 3 + 3 * k]!), `foot ${k} at ${f}`).toBeLessThan(0.006); for (const [c, most] of [["spine_bend", 12], ["arm_r_upper", 34], ["arm_l_upper", 34], ["leg_r_upper", 16], ["leg_l_upper", 16]] as const) expect(Math.abs(fr[f]!.channels[c]! - fr[f - 1]!.channels[c]!), `${c} at ${f}`).toBeLessThan(most); }
    for (const v of fr) for (const x of Object.values(v.channels)) expect(Number.isFinite(x)).toBe(true);
  });
  it("a blow lands on what it is meant for, at the moment that is announced", () => { const { p } = run("split_log", MAN), { q, n } = p.solved; const hits = p.beats.filter((b) => b.what === "hit"); expect(hits).toHaveLength(3); for (const h of hits) { const e = contact.where(q, h.t * n, { of: 0, at: [0.09, 0.5] }); expect(Math.hypot(e[0], e[1] - 0.42)).toBeLessThan(0.01); const up = Math.max(...Array.from({ length: 20 }, (_, k) => contact.where(q, (h.t - k) * n, { of: 0, at: [0.09, 0.5] })[1])); expect(up).toBeGreaterThan(1.7); /* what is heavy is lifted over the head */ } });
  it("another body does the same thing in its own way", () => { const a = run("water_plant", ARTA), b = run("water_plant", MAN); const at = Math.round(a.fr.length * 0.5); expect(Math.abs(a.fr[at]!.channels.arm_r_lower! - b.fr[at]!.channels.arm_r_lower!)).toBeGreaterThan(1); });
  it("the same seed gives the same movement", () => { expect(run("water_plant", ARTA, 3).fr).toEqual(run("water_plant", ARTA, 3).fr); });
});

describe("in, take, work, put away, out: one movement", { timeout: 240000 }, () => {
  it.each([["Arta", ARTA], ["man", MAN]] as const)("%s walks with feet that stay where they stand, never under the ground, and the hips rise and fall", (_, body) => {
    const { p, fr } = run("scene_water_plant", body), { q, n } = p.solved; expect(p.steps.length).toBeGreaterThan(12); const come = p.stages[0]!; const high: number[] = [];
    for (let f = 1; f < fr.length; f++) for (const k of [0, 1]) { const o = f * n + 3 + 3 * k, a = q[o + 2]!; for (const s of body.sole) expect(q[o + 1]! + s[0] * Math.sin(a) + s[1] * Math.cos(a), `foot ${k} at ${f}`).toBeGreaterThan(-0.006); }
    for (let f = come.from + 25; f < come.to - 35; f++) high.push(fr[f]!.root.y); expect(Math.max(...high) - Math.min(...high)).toBeGreaterThan(0.01); expect(Math.max(...high) - Math.min(...high)).toBeLessThan(0.06); for (const v of fr.slice(1).map((v, i) => v.root.x - fr[i]!.root.x)) expect(v).toBeGreaterThan(-0.02);
  });
  it("the thing is where it was until it is taken, and stays where it was put", () => { const { p, fr } = run("scene_water_plant", MAN); const at = (id: string) => p.stages.find((s) => s.id === id)!; for (let f = 0; f < at("take").from; f++) expect(Math.hypot(fr[f]!.things[0]![0] + 2.1, fr[f]!.things[0]![1] - 1.05)).toBeLessThan(0.004); for (let f = at("let go").from; f < fr.length; f++) { expect(fr[f]!.things[0]![0]).toBeCloseTo(1.75, 2); expect(fr[f]!.things[0]![1]).toBeCloseTo(1.03, 2); expect(Math.abs(fr[f]!.things[0]![2])).toBeLessThan(0.03); } });
  it("the hand is already on its way while the last step lands", () => { const { p, fr } = run("scene_water_plant", ARTA); const take = p.stages[1]!.from, land = p.steps.filter((s) => s < take).at(-1)!; const far = (f: number): number => Math.hypot(fr[f]!.hands[0][0] + 2.1, fr[f]!.hands[0][1] - 1.05); expect(far(land)).toBeGreaterThan(0.05); expect(far(land)).toBeLessThan(far(land - 8) - 0.02); expect(Math.hypot(fr[take]!.hands[0][0] - fr[take]!.things[0]![0], fr[take]!.hands[0][1] - fr[take]!.things[0]![1])).toBeLessThan(0.005); });
});

describe("what cannot be done is refused with a reason", () => {
  const w = all.water_plant!; const wrong = (stages: contact.Stage[]): string => says(() => contact.plan({ ...w.program, stages }, w.world, ARTA, { around: 0 }));
  it("before anything is computed", () => {
    expect(wrong([])).toMatch(/there is no stage/); expect(wrong([{ id: "x", keep: [["hand_near", "hold", "bucket.handle"]] }])).toMatch(/there is no "bucket.handle"/); expect(wrong([{ id: "x", keep: [["hand_near", "lick" as never, "can.handle"]] }])).toMatch(/unknown relation "lick"/);
    expect(wrong([{ id: "x", keep: [], go: "moon" }])).toMatch(/there is no "moon" to go to/); expect(wrong([{ id: "x", keep: [["foot_near", "hold", "can.handle"]] }])).toMatch(/only a hand holds/); expect(wrong([{ id: "x", keep: [], do: ["can.spout", "pour", "plant"] }])).toMatch(/nobody holds the can/); expect(wrong([{ id: "x", keep: [["hand_near", "hold", "can.handle"], ["hand_near", "touch", "plant"]] }])).toMatch(/asked for twice/);
  });
  it("when no place to stand is good enough", { timeout: 120000 }, () => { const j = all.split_log!; const far = { ...j.world, places: [{ id: "log", at: [0, 3.4] as [number, number], dir: 90 }] }; expect(says(() => contact.plan(j.program, far, ARTA, { around: 0, stands: [0.6, 0.9] }))).toMatch(/no place to stand from which split a log can be done/); });
});
