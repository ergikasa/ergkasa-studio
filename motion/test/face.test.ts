import { describe, expect, it } from "vitest";
import { isHumanoidChannel } from "../../contracts/src/character.ts";
import { FEELINGS, face, visemesOf, type Feeling } from "../src/index.ts";

const moods = Object.keys(FEELINGS) as Feeling[];
describe("face", () => {
  it("writes only channels of the contract or its x_ extensions, all between 0 and 1", () => {
    for (const m of moods) for (const f of face({ feel: [{ t: 0.2, is: m }], say: [{ t: 0.5, text: "Maybe we should think about it, you know?" }] }, 240))
      for (const [k, v] of Object.entries(f)) { expect(isHumanoidChannel(k), k).toBe(true); expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(1); }
  });
  it("goes from any feeling to any other without a jump", () => {
    for (const a of moods) for (const b of moods) {
      const f = face({ feel: [{ t: 0, is: a }, { t: 0.7, is: b }, { t: 0.8, is: a }] }, 120);
      for (let i = 1; i < f.length; i++) for (const k of new Set([...Object.keys(f[i]!), ...Object.keys(f[i - 1]!)])) if (k !== "au02") expect(Math.abs((f[i]![k] ?? 0) - (f[i - 1]![k] ?? 0)), `${a}>${b} ${k}`).toBeLessThan(0.25);
    }
  });
  it("closes the lips on p, b and m, opens the jaw on a", () => {
    const u = visemesOf("Mama, bob!"); const f = face({ feel: [], say: [{ t: 0, text: "Mama, bob!" }] }, 120);
    for (const q of u) { const at = f[Math.round((q.t + q.sec / 2) * 60)]!; if (q.v === "pp") expect(at.jaw_open!).toBeLessThan(0.35); if (q.v === "aa") expect(at.jaw_open!).toBeGreaterThan(0.8); }
  });
  it("ends with the mouth shut and keeps the feeling while speaking", () => {
    const u = visemesOf("Here you go!"); const end = u.at(-1)!; const f = face({ feel: [{ t: 0, is: "happy" }], say: [{ t: 0.4, text: "Here you go!" }] }, 180);
    expect(f[Math.ceil((0.4 + end.t + end.sec + 0.1) * 60)]!.jaw_open).toBe(0); expect(f[45]!.au12!).toBeGreaterThan(0.9);
  });
  it("a quiet voice opens the mouth less, with the same sounds", () => { const say = (loud?: number) => face({ feel: [], say: [{ t: 0, text: "Mama", ...(loud ? { loud } : {}) }] }, 60); const a = say(), b = say(0.6); const top = (f: typeof a) => Math.max(...f.map((q) => q.jaw_open!)); expect(top(b)).toBeCloseTo(top(a) * 0.6, 1); expect(Math.max(...b.map((q) => q.viseme_aa ?? 0))).toBeGreaterThan(0.9); });
  it("takes real timings instead of the guessed ones", () => { const f = face({ feel: [], say: [{ t: 0, text: "x", units: [{ t: 1, sec: 0.2, v: "aa" }] }] }, 90); expect(f[30]!.jaw_open).toBe(0); expect(f[66]!.jaw_open!).toBeGreaterThan(0.9); });
});
