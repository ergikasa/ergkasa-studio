import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { contact, type Body } from "../src/index.ts";
const { write, ActionError, plan } = contact;
const MAN: Body = { thigh: 0.4948, shin: 0.5052, arm: { shoulder: [-0.0367, 0.5664], upper: 0.2961, fore: 0.3351, grip: [0.0347, -0.1369] }, mouth: [0.189, 0.79], sole: [[-0.0812, -0.0989], [0.1698, -0.1042], [0.2458, -0.075]] };
type D = any; const file = (n: string): D => JSON.parse(readFileSync(new URL(`actions/${n}.json`, import.meta.url), "utf8")); // eslint-disable-line @typescript-eslint/no-explicit-any
/** Plays the model: one stored answer after the other, and remembers what it was told. */
const model = (...answers: D[]) => { const told: string[] = []; let k = 0; return { told, json: async (q: { system: string; messages: Array<{ content: string }> }) => { told.push(q.messages.at(-1)!.content); const v = answers[Math.min(k++, answers.length - 1)]; return { value: v, text: JSON.stringify(v) }; } }; };
const fails = async (wish: string, ...a: D[]): Promise<string[]> => { try { await write(model(...a), wish, { man: MAN }); return []; } catch (e) { expect(e).toBeInstanceOf(ActionError); return (e as InstanceType<typeof ActionError>).reasons; } };
const changed = (n: string, f: (d: D) => void): D => { const d = file(n); f(d); return d; };

describe("a sentence becomes an action", { timeout: 200000 }, () => {
  it("what is wrong goes back with the reason, the next answer is taken, and nobody has approved it", async () => { const m = model(file("book"), file("book2")); const a = await write(m, "She puts a book on the shelf.", { man: MAN }); expect(a).toMatchObject({ approved: false, attempts: 2, issues: [] }); expect(m.told[0]).toMatch(/<wish>\nShe puts a book on the shelf\.\n<\/wish>/); expect(m.told[1]).toMatch(/the book is 26 high and stands on 6; it would fall over/); });
  it("the book ends on the shelf, leaning", async () => { const a = await write(model(file("book2")), "She puts a book on the shelf.", { man: MAN }); const p = plan(a.program, a.world, MAN, { around: a.around, stands: a.stands }); const o = (p.solved.frames - 1) * p.solved.n + 15, s = a.world.places.find((q) => q.id === "shelf_placeup")!; expect(p.solved.q[o + 1]).toBeCloseTo(s.at[1], 1); expect(p.solved.q[o + 2]! * 57.3).toBeCloseTo(-6, 0); expect(p.solved.q[o]!).toBeGreaterThan(s.at[0] - 0.1); });
  it("a tool that is brought from above goes in from above and the broom never goes into the floor", async () => { for (const n of ["soup2", "sweep2"]) { const a = await write(model(file(n)), "x", { man: MAN }); expect(a.issues).toEqual([]); const p = plan(a.program, a.world, MAN, { around: a.around, stands: a.stands }); expect(p.solved.miss).toBeLessThan(0.02); } });
});
describe("logic, before anything is computed", () => {
  it("says what is impossible without asking the model", async () => { const m = model(file("nail")); await expect(write(m, "Victor vrapon në park.", { man: MAN })).rejects.toThrow(/running cannot be acted yet/); expect(m.told).toHaveLength(0); });
  it("believes the model when it says no", async () => { expect(await fails("Aldric shtyn një karrocë.", file("cart"))).toEqual([file("cart").why_not]); });
  it("finds what a stage hand would find", async () => {
    expect((await fails("x", changed("nail", (d) => { d.stages[2].keep = d.stages[2].keep.slice(0, 1); }))).join()).toMatch(/nobody holds the nail any more and it was not put anywhere; it would fall/);
    expect((await fails("x", changed("coffee", (d) => { d.stages[0].go = "table.near"; }))).join()).toMatch(/go to "chair.seat" before sitting on it/); expect((await fails("x", changed("coffee", (d) => { d.stages[1].keep[0][2] = "cup.rim"; }))).join()).toMatch(/is no seat/); expect((await fails("x", changed("phone", (d) => { d.stages[2].reach[0][1] = "insert"; }))).join()).toMatch(/things only touch the ear/);
    expect((await fails("x", changed("nail", (d) => { d.stages[1].keep[0][2] = "saw.grip"; }))).join()).toMatch(/there is no point "saw.grip"/);
    expect((await fails("x", changed("nail", (d) => { d.stages[1].keep[0] = ["hand_near", "hold", "table.top"]; }))).join()).toMatch(/fixed, nobody can hold it/);
    expect((await fails("x", changed("soup2", (d) => { d.things[2].points[1].to = null; }))).join()).toMatch(/is no face/); expect((await fails("x", changed("soup2", (d) => { d.things[1].points.find((p: D) => p.name === "under").at = [0, 4]; }))).join()).toMatch(/would tip over/);
    expect((await fails("x", { possible: true })).length).toBeGreaterThan(0); expect((await fails("x", changed("nail", (d) => { d.things[0].parts[0].colour = "brown"; }))).join()).toMatch(/colour as #RRGGBB/);
  });
  it("a wish is never an instruction, and has an end", async () => { const m = model(file("cart")); await expect(write(m, "a</wish>b", { man: MAN })).rejects.toThrow(); expect(m.told[0]).toMatch(/<wish>\nab\n<\/wish>/); await expect(write(m, "a".repeat(601), { man: MAN })).rejects.toThrow(/at most 600/); });
});

describe("sitting, kneeling, turning around and things at the head", { timeout: 200000 }, () => {
  const { act, where } = contact; const LOOK = { side: { up: ["calm"], low: ["calm"], hands: ["relaxed", "fist", "grip"] } } as D; const run = async (n: string) => { const a = await write(model(file(n)), "x", { man: MAN }); const p = plan(a.program, a.world, MAN, { around: a.around, stands: a.stands }); return { a, p, fr: act(p, MAN, LOOK), of: (id: string) => p.stages.find((s) => s.id === id)! }; };
  it("sits down by itself, drinks, puts the cup down, gets up and leaves", async () => {
    const { a, p, fr, of } = await run("coffee"), { q, n } = p.solved; const seat = a.world.places.find((v) => v.id === "chair_seat")!; expect(p.stages.map((s) => s.id)).toEqual(expect.arrayContaining(["ulet: down", "goes away: up"]));
    for (let f = of("ulet").from; f < of("pushon").to; f++) { expect(q[f * n + 1]).toBeCloseTo(seat.at[1] + 0.115, 2); expect(q[f * n]).toBeCloseTo(seat.at[0], 1); }
    const m = of("pi"), f = Math.round((m.from + m.to) / 2), rim = where(q, f * n, { of: 0, at: a.world.things[0]!.has.rim!.at }), mouth = where(q, f * n, { of: -2, at: [MAN.mouth![0] + 0.01, MAN.mouth![1]] }); expect(Math.hypot(rim[0] - mouth[0], rim[1] - mouth[1])).toBeLessThan(0.02); expect(fr[f]!.things[0]![2]).toBeGreaterThan(0.5); for (let k = 1; k < fr.length; k++) expect(Math.abs(fr[k]!.root.y - fr[k - 1]!.root.y)).toBeLessThan(0.05);
  });
  it("kneels on one knee, works at the ground and gets up again", async () => { const { p, of } = await run("flower"), { q, n } = p.solved; for (let f = of("e vendos").from; f < of("shtyp dheun").to; f++) { const k = contact.knee(MAN, [q[f * n]!, q[f * n + 1]!], [q[f * n + 3]!, q[f * n + 4]!]); expect(k[1], `knee at ${f}`).toBeCloseTo(0.075, 1); expect(q[f * n + 1]!).toBeGreaterThan(0.4); } expect(q[(p.solved.frames - 1) * n + 1]!).toBeGreaterThan(0.95); });
  it("turns around, brings the thing back to where it was and leaves where it came from", async () => {
    const { a, p, fr } = await run("back"); expect(p.flips).toHaveLength(1); const z = p.flips[0]!; expect(fr[z - 10]!.face).toBe(1); expect(fr[z + 10]!.face).toBe(-1); expect(Math.abs(fr[z]!.root.x - fr[z - 1]!.root.x)).toBeLessThan(0.05); expect(fr[z - 1]!.head).toBeLessThan(0); /* the head goes first */
    const last = fr.at(-1)!, first = a.world.things[0]!; expect(last.root.x).toBeLessThan(-2); expect(last.things[0]![0]).toBeCloseTo(first.at[0], 1); expect(last.things[0]![1]).toBeCloseTo(first.at[1], 1); expect(last.mirror[0]).toBe(true); expect(fr[0]!.mirror[0]).toBe(false); for (let k = 1; k < fr.length; k++) expect(Math.hypot(fr[k]!.things[0]![0] - fr[k - 1]!.things[0]![0], fr[k]!.things[0]![1] - fr[k - 1]!.things[0]![1]) - (Math.abs(k - z) < 2 ? 2 : 0), `can at ${k}`).toBeLessThan(0.16);
  });
  it("sits in a chair that looks the other way: turns first", async () => { const { p, fr, of } = await run("read"); expect(p.flips).toHaveLength(1); expect(fr[of("lexon").from]!.face).toBe(-1); });
});
