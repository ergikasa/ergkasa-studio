import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { isHumanoidChannel } from "../../contracts/src/character.ts";
import { DOES, FEELINGS, LIMITS, MOODS, captionsOf, face, type FaceScript, type Feeling, moodOf, planShort, readShort, seenFrom, visemesOf, type Mood, type Move, type Short } from "../src/index.ts";
const gaits = JSON.parse(readFileSync(new URL("../library/gaits.json", import.meta.url), "utf8"));
const SOLE = [[-0.06, -0.09], [0.13, -0.1], [0.2, -0.09]] as const;
const ARM = { shoulder: [0.02, 0.62], upper: 0.36, fore: 0.31, grip: [0.02, -0.1] } as const;
const BODY = { thigh: 0.46, shin: 0.54, sole: SOLE, arm: ARM, mouth: [0.12, 0.95] as const, head_views: [0, 45, 90, 135], body_views: [0, 45, 68] };
const DREAM = "Tema: pse harrojmë ëndrrat\n1. A e di pse i harron ëndrrat? (kurioze)\n2. Shumica zhduken sapo zgjohesh! (e habitur)\n3. Truri nuk i ruan mirë gjatë gjumit. (e qetë)\n4. Dhe pas pak minutash, nuk mban mend asgjë. (e trishtuar)\n5. Shkruaje menjëherë! (e gëzuar)";
const moods = Object.keys(MOODS) as Mood[];

describe("reading what a person typed", () => {
  it("sentences with a mood, in Albanian", () => { const s = readShort(DREAM); expect(s.topic).toBe("pse harrojmë ëndrrat"); expect(s.lang).toBe("sq"); expect(s.lines.map((l) => l.mood)).toEqual(["curious", "surprised", "calm", "sad", "happy"]); expect(s.lines[0]!.text).toBe("A e di pse i harron ëndrrat?"); });
  it("every mood has names in both languages, and no name means two moods", () => { const all = moods.flatMap((m) => [...MOODS[m].names]); expect(new Set(all).size).toBe(all.length); for (const m of moods) for (const n of MOODS[m].names) expect(moodOf(`e ${n}`)).toBe(m); expect(moodOf("e zemëruar")).toBe("angry"); });
  it("says everything that is wrong at once, with the line", () => { expect(() => readShort("1. Hello (happy)\n2. No mood here\n3. What (purple)")).toThrow(/line 2: no mood[\s\S]*line 3: unknown mood "purple"/); });
});

describe("a place and a thing in the hand", () => {
  const src = "Vendi: dhomë gjumi\n1. Prandaj mbaj një fletore pranë krevatit. [fletore] (e sigurt)\n2. Shkruaje ëndrrën menjëherë, para se të ikë! [fletore e hapur] (e gëzuar)\n3. Natën e mirë. (e qetë)";
  it("are read", () => { const s = readShort(src); expect(s.place).toBe("bedroom"); expect(s.lines.map((l) => l.shows)).toEqual(["notebook", "open_notebook", undefined]); expect(s.lines[0]!.text).toBe("Prandaj mbaj një fletore pranë krevatit."); expect(readShort("1. Hi. (happy)").place).toBeUndefined(); });
  it("are refused when there is no drawing", () => { expect(() => readShort("Place: moon\n1. Hi. [horse] (happy)")).toThrow(/unknown place "moon"[\s\S]*line 1: no drawing of "horse"/); });
  it("the hand is already up when the thing appears, and stays up while it is there", () => { const p = planShort(readShort(src), BODY, gaits); expect(p.acts.slice(0, 2)).toEqual(["show", "show"]); expect(p.things).toHaveLength(2); expect(p.things[0]!.from).toBe(0); expect(p.things[1]!.from).toBe(p.things[0]!.to); expect(p.things[1]!.to).toBeLessThan(p.starts[2]!); for (let i = 1; i < 3; i++) expect(p.starts[i]! - Math.max(...p.captions.filter((c) => c.from < p.starts[i]! - 0.01).map((c) => c.to))).toBeGreaterThan(0.15); expect(Math.max(...p.captions.filter((c) => c.from < p.things[1]!.to).map((c) => c.to))).toBeLessThan(p.things[1]!.to); for (const f of p.frames.slice(2, Math.round(p.things[1]!.to * 60))) { const up = f.channels.arm_r_lower!; expect(up).toBeGreaterThan(80); } });
  it("a thing shown last stays up to the last picture", () => { const p = planShort({ lines: [{ text: "Look at this one.", mood: "happy", shows: "phone" }] }, BODY, gaits); expect(p.sec).toBeGreaterThan(p.captions.at(-1)!.to + 0.8); expect(p.frames.at(-1)!.channels.arm_r_lower).toBeGreaterThan(80); });
});

describe("captions", () => {
  const T = ["So turn off the notifications you do not need.", "Put your phone down for a second.", "Shkruaje ëndrrën menjëherë, para se të ikë!", "Wait... really?", "Mosmarrëveshjendërkombëtare ndodh."];
  it.each(T)("%s", (t) => { const c = captionsOf(t); expect(c.flat().join(" ")).toBe(t); for (const rows of c) { expect(rows.length).toBeLessThanOrEqual(2); for (const r of rows) if (r.includes(" ")) expect(r.length).toBeLessThanOrEqual(LIMITS.row); } });
  it("no lonely short word when the sentence can be shared out evenly", () => { const w = captionsOf("So turn off the notifications you do not need.").map((r) => r.join(" ").length); expect(Math.min(...w)).toBeGreaterThan(12); });
});

describe("a planned short", () => {
  const plan = (s: Short, seed = 1) => planShort(s, BODY, gaits, seed);
  it("is the same every time, and starts with her facing the viewer", () => { const s = readShort(DREAM); const a = plan(s); expect(JSON.stringify(plan(s))).toBe(JSON.stringify(a)); for (const f of a.frames) expect(f.channels.body_yaw).toBeCloseTo(22, 3); expect(a.starts[0]).toBeLessThan(0.6); });
  it("the hands keep moving and nothing jumps", () => { const f = plan(readShort(DREAM)).frames; for (let i = 1; i < f.length; i++) for (const k of ["arm_r_upper", "arm_l_upper", "arm_r_lower", "arm_l_lower", "x_arm_r_out", "x_arm_l_out"]) expect(Math.abs(f[i]!.channels[k]! - f[i - 1]!.channels[k]!)).toBeLessThan(16); });
  it.each(moods)("mood %s works first, in the middle, last, short and long", (m) => {
    const o = moods[(moods.indexOf(m) + 3) % moods.length]!; const long = "This one is a much longer sentence, so that she has time to say it with her hands.";
    const p = plan({ lines: [{ text: "Look!", mood: m }, { text: long, mood: o }, { text: long, mood: m }, { text: long, mood: m }, { text: "Yes.", mood: m }] });
    expect(p.report.every((r) => r.status === "done")).toBe(true);
    for (let i = 1; i < p.shots.length; i++) { expect(p.shots[i]!.size).not.toBe(p.shots[i - 1]!.size); expect(p.shots[i]!.from).toBeCloseTo(p.shots[i - 1]!.to, 6); }
    expect(p.shots.at(-1)!.to).toBe(p.sec); for (let i = 1; i < p.captions.length; i++) expect(p.captions[i]!.from).toBeGreaterThanOrEqual(p.captions[i - 1]!.to - 1e-6); expect(p.captions.at(-1)!.to).toBeLessThan(p.sec);
    for (let i = 1; i < p.starts.length; i++) expect(p.starts[i]! - Math.max(...p.captions.filter((c) => c.from < p.starts[i]! - 0.01).map((c) => c.to))).toBeGreaterThan(0.15); // one line is over before the next begins
  });
  it("the mouth moves while a caption is up and is closed at the end", () => { const p = plan(readShort(DREAM)); for (const c of p.captions) expect(Math.max(...p.frames.slice(Math.round(c.from * 60), Math.round(c.to * 60)).map((f) => f.channels.jaw_open!))).toBeGreaterThan(0.15); expect(p.frames.at(-1)!.channels.jaw_open).toBeLessThan(0.02); });
  it("the same gesture is not used twice in a row when the mood has another", () => { const p = plan({ lines: Array.from({ length: 6 }, () => ({ text: "Listen to this one.", mood: "angry" as const })) }); for (let i = 1; i < p.acts.length; i++) expect(p.acts[i]).not.toBe(p.acts[i - 1]); });
  it("a greeting is waved", () => { expect(plan({ lines: [{ text: "Hi, I am Arta.", mood: "happy" }] }).acts).toEqual(["wave"]); expect(plan({ lines: [{ text: "History is fun.", mood: "happy" }] }).acts).not.toContain("wave"); });
  it("refuses what it cannot do", () => {
    expect(() => plan({ lines: [] })).toThrow(/at least one/); expect(() => plan({ lines: [{ text: "?!", mood: "calm" }] })).toThrow(/line 1: no words/); expect(() => plan({ lines: [{ text: "a ".repeat(100), mood: "calm" }] })).toThrow(/at most 140/);
    expect(() => planShort({ lines: [{ text: "Hi", mood: "calm" }] }, { ...BODY, body_views: [0] }, gaits)).toThrow(/NEEDS_VIEW|drawn|view/i);
  });
});
describe("finer faces", () => {
  const at = (is: Feeling, look?: FaceScript["look"]) => face({ feel: [{ t: -1, is }], ...(look ? { look } : {}) }, 120);
  it("every feeling asks for something no other one asks for", () => { const all = (Object.keys(FEELINGS) as Feeling[]).map((f) => JSON.stringify(Object.entries(FEELINGS[f]).sort())); expect(new Set(all).size).toBe(all.length); });
  it("only channels of the contract or its extensions", () => { for (const f of Object.keys(FEELINGS) as Feeling[]) for (const k of Object.keys(at(f)[60]!)) expect(isHumanoidChannel(k), k).toBe(true); });
  it("a glance goes there and comes back, and keeps the feeling", () => { const f = at("proud", [{ t: 0.5, sec: 0.5, to: -1 }]); expect(f[20]!.x_look ?? 0).toBeCloseTo(0, 5); expect(f[50]!.x_look).toBeCloseTo(-1, 5); expect(f[119]!.x_look ?? 0).toBeCloseTo(0, 5); expect(f[50]!.au12).toBe(1); for (let i = 1; i < f.length; i++) expect(Math.abs((f[i]!.x_look ?? 0) - (f[i - 1]!.x_look ?? 0))).toBeLessThan(0.35); });
  it("she looks at what she shows, and only then", () => { const glance = (shows?: "phone") => planShort({ lines: [{ text: "Look at this one, it is new.", mood: "confident", ...(shows ? { shows } : {}) }] }, BODY, gaits).frames.filter((f) => (f.channels.x_look ?? 0) < -0.9).length; expect(glance("phone")).toBeGreaterThan(25); expect(glance("phone")).toBeLessThan(45); expect(glance()).toBe(0); });
});
it("Albanian letters are all said", () => { const sq = visemesOf("ëndrre", 0, 1, "sq"); expect(sq.map((u) => u.v)).toEqual(["e", "nn", "dd", "rr", "e", "sil"]); // rr is one sound
  expect(visemesOf("fletore", 0, 1, "sq").filter((u) => u.v === "e")).toHaveLength(2); expect(visemesOf("dhe", 0, 1, "sq")[0]!.v).toBe("th"); expect(visemesOf("7").filter((u) => u.v !== "sil").length).toBeGreaterThan(0); });

describe("coming, leaving and movements that a line asks for", { timeout: 30000 }, () => {
  const SWEAT = "Tema: pse djersitemi\nVendi: park\n1. Pse djersitemi kur kemi vapë? {vjen, fshin djersën} (kurioze)\n2. Trupi yt ka mbi dy milionë gjëndra djerse. (e habitur)\n3. Uji avullon dhe e merr nxehtësinë me vete. (e sigurt)\n4. Kur bën vapë, mos harro të pish ujë. {përshëndet, ikën} (e gëzuar)";
  const move = (n: string) => JSON.parse(readFileSync(new URL(`../library/moves/${n}.json`, import.meta.url), "utf8")) as Move; const MOVE = { wipe_forehead: move("wipe_forehead"), look_far: { ...move("look_far"), approved: false } };
  const DEEP_BODY = { ...BODY, body_views: [0, 45, 68, 90, -90], front: { shoulder: [0.182, 0.657] as const, upper: 0.34, fore: 0.31, hand: 0.12, mouth: 0.95, yaw: 22 } }; const plan = (src: string, seed = 1) => planShort(readShort(src), DEEP_BODY, gaits, seed, MOVE);
  it("are read from braces, in both languages, and leave the sentence clean", () => { const s = readShort(SWEAT); expect(s.place).toBe("park"); expect(s.lines[0]).toEqual({ text: "Pse djersitemi kur kemi vapë?", mood: "curious", does: ["comes", "wipe_forehead"] }); expect(s.lines[3]!.does).toEqual(["wave", "leaves"]); expect(readShort("Place: park\n1. Hello there. {comes and waves} (happy)").lines[0]!.does).toEqual(["comes", "wave"]); });
  it("she is already walking and speaking when the film begins, and arrives before the second line", () => { for (const seed of [1, 2, 3]) { const p = plan(SWEAT, seed); expect(p.acts[0]).toBe("comes+wipe_forehead"); expect(p.starts[0]).toBeLessThan(0.3); const at = (t: number) => p.frames[Math.round(t * 60)]!; expect(at(0).skill).toMatch(/walk/); expect(at(0).root.z!).toBeGreaterThan(3); expect(seenFrom(at(0.5))).toBe("front"); expect(Math.abs(at(p.starts[1]!).root.z!)).toBeLessThan(0.35); expect(p.frames.some((f) => f.skill.includes("walk + wipe_forehead"))).toBe(true); } });
  it("leaves after the last word, seen from behind, in a shot of its own", () => { const p = plan(SWEAT); const s = p.shots.at(-1)!; expect(s.size).toBe("walk"); expect(p.shots[0]!.size).toBe("walk"); expect(s.from).toBeGreaterThanOrEqual(p.captions.at(-1)!.to - 0.05); expect(seenFrom(p.frames.at(-1)!)).toBe("back"); expect(p.frames.at(-1)!.root.z!).toBeGreaterThan(2); expect(p.shots.slice(1, -1).some((q) => q.size === "walk")).toBe(false); for (let i = 1; i < p.shots.length; i++) expect(p.shots[i]!.from).toBeCloseTo(p.shots[i - 1]!.to, 9); });
  it("no line begins before the one before it has ended, and nothing jumps", () => { const p = plan(SWEAT); for (let i = 1; i < p.starts.length; i++) expect(p.starts[i]!).toBeGreaterThan(Math.max(...p.captions.filter((c) => c.from < p.starts[i]! - 0.01).map((c) => c.to)) - 0.05); for (let i = 1; i < p.frames.length; i++) { const a = p.frames[i - 1]!, b = p.frames[i]!; expect(Math.abs(a.root.z! - b.root.z!)).toBeLessThan(0.05); expect(Math.abs(a.channels.spine_bend! - b.channels.spine_bend!)).toBeLessThan(6); } });
  it("while she comes and speaks her face is towards the viewer", () => { const p = plan(SWEAT); for (const f of p.frames.slice(0, Math.round(p.shots.at(-1)!.from * 60) - 5)) expect(Math.abs(f.channels.body_yaw! + f.channels.head_yaw!), f.t.toFixed(2)).toBeLessThan(5); });
  it("a gesture asked for takes the place of the one of the mood, also standing and in a room", () => { const p = plan("1. Oh, it is so hot in here today! {wipes the sweat} (worried)\n2. Open a window, please, will you? {claps} (happy)"); expect(p.acts).toEqual(["wipe_forehead", "clap"]); expect(p.place).toBe("room"); });
  it("what cannot be is refused, with the line and the reason", () => {
    const no = (src: string): string => { try { plan(src); return ""; } catch (e) { return (e as Error).message; } };
    expect(no("1. Hi you. {comes} (happy)")).toMatch(/line 1: nobody can come or leave in "room"/); expect(no("Place: park\n1. Hi you. (happy)\n2. And me. {comes} (happy)")).toMatch(/line 2: she can only come in the first/); expect(no("Place: park\n1. Hi you. {leaves} (happy)\n2. And me. (happy)")).toMatch(/line 1: she can only leave in the last/);
    expect(no("Place: park\n1. Hi you. {looks far} (happy)")).toMatch(/has not been approved/); expect(no("Place: park\n1. Hi you. {stretches} (happy)")).toMatch(/was not given/); expect(no("Place: park\n1. Hi you. {waves, claps} (happy)")).toMatch(/one gesture/); expect(no("Place: park\n1. Hi you. [phone] {waves} (happy)")).toMatch(/cannot hold/); expect(no("Place: park\n1. Hi you. {flies} (happy)")).toMatch(/line 1: cannot do "flies"/);
    expect(() => planShort(readShort(SWEAT), BODY, gaits, 1, MOVE)).toThrow(/NEEDS_VIEW/);
  });
  it("no word means two things", () => { const all = Object.values(DOES).flat(); expect(new Set(all).size).toBe(all.length); });
});
