/**
 * Composition: little actions that are nothing but other skills in a row. The engine unfolds them before it checks and
 * performs a script, and reports every part, so a composition can never hide a part that failed.
 */
import type { Goal, Script } from "./types.ts";

export type Composed =
  | { do: "greet" } | { do: "farewell"; /** Where to walk off to. */ x?: number }
  | { do: "explain"; sec?: number } | { do: "argue"; sec?: number } | { do: "celebrate" }
  | { do: "be_shocked" } | { do: "double_jump" } | { do: "hop" } | { do: "stumble" } | { do: "trip"; x: number };
type Line = Script[number];
const V = (n: number): number => Math.round(n * 1000) / 1000;
export const COMPOSITIONS: { [K in Composed["do"]]: (g: Extract<Composed, { do: K }>) => Script } = {
  greet: () => [{ do: "wave", sec: 1.6 }, { do: "nod" }],
  farewell: (g) => [{ do: "nod" }, { do: "wave", sec: 2 }, ...(g.x === undefined ? [] : [{ do: "go", x: g.x } as Line])],
  explain: (g) => { const s = g.sec ?? 5; return [{ do: "talk", sec: V(s * 0.6), energy: 1 }, { do: "open_arms", sec: 1.4 }, { do: "talk", sec: V(Math.max(0.8, s * 0.4)), energy: 1 }]; },
  argue: (g) => { const s = g.sec ?? 5; return [{ do: "talk", sec: V(s * 0.5), energy: 1.4 }, { do: "shake_fist", sec: 1.4 }, { do: "talk", sec: V(s * 0.5), energy: 1.4 }, { do: "react", feeling: "angry" }]; },
  celebrate: () => [{ do: "excited", sec: 1.2 }, { do: "jump", height: 0.2, travel: 0, with: { do: "react", feeling: "happy", sec: 1.6 } }, { do: "react", feeling: "happy" }, { do: "clap", sec: 1.8 }],
  be_shocked: () => [{ do: "head_recoil" }, { do: "step", by: -0.3, pace: 1.3, with: { do: "react", feeling: "surprised", sec: 2 } }],
  double_jump: () => [{ do: "jump", height: 0.16, travel: 0.1, cut: 1.12 }, { do: "jump", height: 0.3, travel: 0.2 }],
  hop: () => [{ do: "jump", height: 0.07, travel: 0 }],
  stumble: () => [{ do: "step", by: 0.75, pace: 1.9, with: { do: "flail" } }],
  trip: (g) => [{ do: "go", x: g.x }, { do: "step", by: 0.75, pace: 1.9, with: { do: "flail" } }],
};
export const isComposed = (name: string): name is Composed["do"] => Object.hasOwn(COMPOSITIONS, name);
/** Unfolds one goal; anything that is not a composition stays as it is. */
export const unfold = (g: Line): Script => isComposed(String(g.do)) ? (COMPOSITIONS[g.do as Composed["do"]] as (q: Goal) => Script)(g) : [g];
