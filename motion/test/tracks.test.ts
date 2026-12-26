import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { Track } from "../../contracts/src/render-package.ts";
import { evaluate } from "../../contracts/src/evaluate.ts";
import { HUMANOID_CHANNELS } from "../../contracts/src/character.ts";
import { MotionEngine, toTracks, type Body, type Control, type Placing } from "../src/index.ts";
const gaits = JSON.parse(readFileSync(new URL("../library/gaits.json", import.meta.url), "utf8")); const BODY: Body = { thigh: 0.4628, shin: 0.5372, arm: { shoulder: [-0.0404, 0.5771], upper: 0.2986, fore: 0.2719, grip: [0.0319, -0.1256] }, sole: [[-0.0743, -0.1272], [0.1554, -0.1272], [0.2522, -0.1216]] };
const frames = new MotionEngine(BODY, gaits, 1).perform([{ do: "idle", sec: 0.5 }, { do: "go", x: 2, gait: "walk" }, { do: "idle", sec: 0.5 }], 0, "right").frames; const AT: Placing = { actor: "arta", leg: 1000, hips: 1.127, x: 540, floor: 1700, scale: 0.5 };
const ALL: Control[] = HUMANOID_CHANNELS.map((channel) => ({ channel, range: [-400, 400], rest: 0 })); const get = (r: ReturnType<typeof toTracks>, n: string) => r.tracks.find((t) => t.channel === n)!;

describe("motion written as tracks of a film", () => {
  it("every track is what the contract asks for, one for each channel, on the frames of the film", () => { const r = toTracks(frames, ALL, AT); expect(new Set(r.tracks.map((t) => t.channel)).size).toBe(r.tracks.length); for (const t of r.tracks) { expect(Track.safeParse(t).success, t.channel).toBe(true); expect(t.rate).toBe(30); expect(t.values).toHaveLength(Math.ceil(frames.length / 2)); } });
  it("read back, a frame of the film has the values of the engine", () => { const r = toTracks(frames, ALL, { ...AT, start: 2 }); for (const f of [0, 17, 40, 71]) for (const n of ["leg_l_upper", "leg_r_lower", "arm_l_upper", "spine_bend"]) expect(evaluate(Track.parse(get(r, `channel.${n}`)), 2 + f / 30)).toBeCloseTo(frames[f * 2]!.channels[n]!, 3); });
  it("she stands on the floor and goes as far as she should", () => { const r = toTracks(frames, ALL, AT), x = get(r, "root.x").values, y = get(r, "root.y").values; expect(x[0]).toBeCloseTo(540, 1); expect(x.at(-1)! - x[0]!).toBeGreaterThan(960); expect(Math.abs(x.at(-1)! - 1540)).toBeLessThan(40); expect(Math.abs(y[0]! - 1700)).toBeLessThan(12); });
  it("what the character cannot do is named, not dropped in silence", () => { const r = toTracks(frames, ALL.filter((c) => !/^leg_/.test(c.channel)), AT); expect(r.lost.map((l) => l.channel)).toEqual(expect.arrayContaining(["leg_l_upper", "leg_r_lower"])); expect(Math.abs(r.lost.find((l) => l.channel === "leg_l_lower")!.most)).toBeGreaterThan(20); expect(r.tracks.some((t) => t.channel.startsWith("channel.leg_"))).toBe(false); });
  it("a value outside the range of the character is refused with the moment", () => { expect(() => toTracks(frames, ALL.map((c) => (c.channel === "leg_l_lower" ? { ...c, range: [-5, 10] as const } : c)), AT)).toThrow(/leg_l_lower: .* at \d+\.\d+ s, but the character goes from -5 to 10/); });
  it("in a place with depth the camera says where she is seen and how big: feet on the floor of the picture, smaller further away", () => {
    const view = { x: 0, far: 9, eye: 1.62, leg: 520, cx: 540, horizon: 770 }; const deep = frames.map((f, i) => ({ ...f, root: { ...f.root, x: 0, z: (6 * i) / frames.length } })); const r = toTracks(deep, ALL, { ...AT, view }), y = get(r, "root.y").values, k = get(r, "root.scale").values;
    expect(k[0]).toBeCloseTo(0.52, 3); const n = deep.length - (deep.length % 2 ? 1 : 2), z = deep[n]!.root.z!, q = 9 / (9 + z); expect(k.at(-1)).toBeCloseTo(0.52 * q, 3); for (const [i, zz] of [[0, 0], [y.length - 1, z]] as const) expect(Math.abs(y[i]! - (770 + 1.62 * 520 * (9 / (9 + zz))))).toBeLessThan(12); expect(get(r, "root.x").values.every((x) => x === 540)).toBe(true);
  });
  it("a start between two frames, a rate that does not fit and the way into the depth are refused", () => { expect(() => toTracks(frames, ALL, { ...AT, start: 0.01 })).toThrow(/on a frame/); expect(() => toTracks(frames, ALL, { ...AT, fps: 25 })).toThrow(/25/); expect(() => toTracks(frames.map((f) => ({ ...f, root: { ...f.root, z: 2 } })), ALL, AT)).toThrow(/depth/); expect(() => toTracks([], ALL, AT)).toThrow(/no frames/); });
});
