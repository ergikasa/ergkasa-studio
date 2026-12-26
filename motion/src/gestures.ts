/**
 * Gestures: a layer over whatever the body does. A gesture is data (poses and curves in degrees and seconds); it never
 * knows the character. It owns the arms by a weight that grows and fades, and adds to the back, head, shoulders and hips,
 * so it can lie over standing, sitting or walking, follow another gesture, or be cut at any moment.
 *
 *   up  upper arm from the chest's down line, forward positive      el  elbow      wr  wrist
 *   tw  how far the bent forearm turns inwards, out of the picture plane (it looks shorter)
 */
import { clamp, cyclic, drift, hash01, keys, lerp, span } from "./math.ts";
import type { Feeling } from "./face.ts";

/** A constant, a loop over one period (phase, value), or keys in seconds from the start. */
export type Track = number | { c: ReadonlyArray<readonly [number, number]> } | { k: ReadonlyArray<readonly [number, number]> };
export interface ArmTrack { up: Track; el: Track; wr?: Track; tw?: Track; /** Away from the body to the side; only used when the body is turned to the viewer. */ out?: Track }
export interface Touch { at: "chin" | "mouth" | "chest" | "hip" | "head"; hand: number; /** Offset in legs, a loop or keys. */ dx?: Track; dy?: Track }
export interface Gesture {
  /** Seconds to come and to go, and how long it lasts when nobody says. */
  in: number; out: number; sec: number;
  /** Free hands it needs. */
  hands: 0 | 1 | 2;
  /** Can it be done sitting? */
  seated: boolean;
  loop?: number; lead?: ArmTrack; other?: ArmTrack;
  spine?: Track; head?: Track; /** The head turns towards the camera, in degrees from the profile, and leans to a shoulder. */ turn?: Track; roll?: Track; shrug?: Track; /** Hips down and forward, in legs. */ dip?: Track; sway?: Track;
  /** A hand that rests on the body: the engine finds the arm for these proportions. `hand` = angle of the hand, 0 hangs down, 90 forward, 180 up. */
  touch?: { lead?: Touch; other?: Touch };
  /** Hand shapes, 0..1. */
  curl?: number; spread?: number;
}
const both = (a: ArmTrack, b: ArmTrack = a): Pick<Gesture, "lead" | "other"> => ({ lead: a, other: b });
export const GESTURES = {
  wave: { in: 0.42, out: 0.45, sec: 2.2, hands: 1, seated: true, loop: 0.56, spread: 1, lead: { up: { c: [[0, 98], [0.5, 102]] }, el: { c: [[0, 22], [0.5, 62]] }, wr: { c: [[0.1, 14], [0.6, -16]] } }, head: { k: [[0, 0], [0.35, -5], [0.7, 4], [1.1, 0]] }, spine: -2 },
  clap: { in: 0.38, out: 0.4, sec: 2.2, hands: 2, seated: true, loop: 0.4, spread: 1, ...both({ up: { c: [[0, 40], [0.45, 33]] }, el: { c: [[0, 74], [0.12, 68], [0.45, 48], [0.82, 64]] }, wr: 6 }, { up: { c: [[0, 40], [0.45, 45]] }, el: { c: [[0, 74], [0.12, 80], [0.45, 100], [0.82, 84]] }, wr: -4 }), dip: { c: [[0, 0.012], [0.5, 0]] }, head: { c: [[0, 3], [0.5, -2]] } },
  cross_arms: { in: 0.6, out: 0.5, sec: 2.6, hands: 2, seated: true, ...both({ up: -4, el: 92, wr: 8, tw: 58 }, { up: 12, el: 98, wr: 0, tw: 58 }), spine: -3, shrug: { k: [[0, 0], [0.45, 0.35], [0.9, 0.08]] } },
  shrug: { in: 0.26, out: 0.36, sec: 1.35, hands: 2, seated: true, spread: 1, ...both({ up: 14, el: 78, wr: -34 }, { up: 26, el: 70, wr: -34 }), shrug: 1, head: 7, spine: -3, dip: 0.012 },
  nod: { in: 0.12, out: 0.2, sec: 0.95, hands: 0, seated: true, head: { k: [[0, 0], [0.2, 15], [0.42, -2], [0.62, 10], [0.85, 0]] }, spine: { k: [[0, 0], [0.2, 2], [0.42, 0], [0.62, 1.5], [0.85, 0]] } },
  react_happy: { in: 0.4, out: 0.45, sec: 2, hands: 1, seated: true, loop: 0.42, curl: 1, ...both({ up: { c: [[0, 172], [0.5, 182]] }, el: { c: [[0, 14], [0.5, 4]] } }, { up: { c: [[0, 126], [0.5, 138]] }, el: { c: [[0, 34], [0.5, 12]] } }), spine: { c: [[0, -4], [0.5, -9]] }, head: -9, dip: { c: [[0, 0.055], [0.5, 0]] } },
  react_sad: { in: 0.9, out: 0.8, sec: 3, hands: 0, seated: true, spine: { k: [[0, 9], [0.9, 13], [1.5, 10], [2.4, 15]] }, head: { k: [[0, 12], [1, 21], [1.5, 17], [2.4, 23]] }, shrug: { k: [[0, 0], [0.9, -0.3], [1.5, 0.35], [2.3, -0.7]] }, dip: 0.02 },
  react_surprised: { in: 0.18, out: 0.55, sec: 1.8, hands: 1, seated: true, spread: 1, ...both({ up: { k: [[0, 30], [0.24, 50], [1.2, 42]] }, el: { k: [[0, 60], [0.24, 98], [1.2, 88]] }, wr: -26 }, { up: { k: [[0, 30], [0.28, 58], [1.2, 48]] }, el: { k: [[0, 60], [0.28, 90], [1.2, 82]] }, wr: -26 }), spine: { k: [[0, -4], [0.26, -13], [0.9, -8]] }, head: -5, shrug: { k: [[0, 0.3], [0.24, 0.8], [1, 0.35]] }, sway: { k: [[0, 0], [0.3, -0.05], [1, -0.035]] } },
  react_angry: { in: 0.3, out: 0.5, sec: 2.2, hands: 1, seated: true, loop: 0.62, curl: 1, ...both({ up: { c: [[0, -12], [0.35, -4]] }, el: { c: [[0, 42], [0.35, 56]] } }, { up: { c: [[0, -6], [0.45, 2]] }, el: { c: [[0, 46], [0.45, 58]] } }), spine: { c: [[0, 11], [0.35, 7]] }, head: { c: [[0, 7], [0.35, 2]] }, shrug: 0.45, dip: { c: [[0, 0.018], [0.35, 0]] } },
  react_afraid: { in: 0.24, out: 0.6, sec: 2.2, hands: 1, seated: true, loop: 0.13, curl: 1, ...both({ up: { c: [[0, 22], [0.5, 24]] }, el: { c: [[0, 112], [0.5, 114.5]] }, tw: 24 }, { up: { c: [[0, 36], [0.5, 34]] }, el: { c: [[0, 110], [0.5, 107.5]] }, tw: 20 }), spine: { c: [[0, 9], [0.5, 9.7]] }, head: { c: [[0, 9], [0.5, 10]] }, shrug: 0.95, dip: 0.07, sway: -0.06 },
  // ---- arms and hands
  raise_hand: { in: 0.5, out: 0.5, sec: 2.2, hands: 1, seated: true, spread: 1, lead: { up: 126, el: 24, wr: 4 }, head: -3, spine: -2 },
  /** Holds something up beside the head for the viewer to see. */
  show: { in: 0.36, out: 0.45, sec: 2.2, hands: 1, seated: true, loop: 1.7, spread: 1, lead: { up: { c: [[0, 74], [0.5, 77]] }, el: { c: [[0, 62], [0.5, 57]] }, wr: 0 }, head: { c: [[0, -2], [0.5, 1]] } },
  open_arms: { in: 0.55, out: 0.55, sec: 2, hands: 2, seated: true, spread: 1, ...both({ up: { k: [[0, 40], [0.6, 74], [1.6, 70]] }, el: 20, wr: -12 }, { up: { k: [[0, 40], [0.65, 92], [1.6, 88]] }, el: 16, wr: -8 }), spine: -5, head: -5, sway: 0.02 },
  hands_on_hips: { in: 0.55, out: 0.5, sec: 2.6, hands: 2, seated: false, touch: { lead: { at: "hip", hand: 28 }, other: { at: "hip", hand: 28, dx: 0.02 } }, spine: -4, head: -2 },
  snap_fingers: { in: 0.35, out: 0.4, sec: 1.7, hands: 1, seated: true, loop: 0.55, curl: 1, lead: { up: { c: [[0, 58], [0.18, 52], [0.6, 60]] }, el: { c: [[0, 82], [0.18, 70], [0.6, 84]] }, wr: { c: [[0, 18], [0.18, -20], [0.6, 14]] } }, head: { c: [[0, 0], [0.18, 4], [0.6, 0]] } },
  shake_fist: { in: 0.35, out: 0.45, sec: 2, hands: 1, seated: true, loop: 0.34, curl: 1, lead: { up: { c: [[0, 66], [0.5, 74]] }, el: { c: [[0, 92], [0.5, 68]] }, wr: 0 }, spine: 6, head: 4, shrug: 0.25 },
  reach_forward: { in: 0.6, out: 0.6, sec: 1.9, hands: 1, seated: true, spread: 0, lead: { up: 84, el: 6, wr: -4 }, spine: 11, head: -4, sway: 0.03, dip: 0.02 },
  reach_back: { in: 0.6, out: 0.6, sec: 1.9, hands: 1, seated: true, lead: { up: -56, el: 8, wr: 0 }, spine: 5, head: 3, sway: -0.02 },
  push: { in: 0.4, out: 0.55, sec: 2.2, hands: 2, seated: false, spread: 1, ...both({ up: { k: [[0, 44], [0.5, 48], [1.1, 82]] }, el: { k: [[0, 92], [0.5, 88], [1.1, 14]] }, wr: { k: [[0, 40], [1.1, 62]] } }), spine: { k: [[0, 0], [0.5, 2], [1.1, 17]] }, head: { k: [[0, 0], [1.1, -5]] }, sway: { k: [[0, -0.02], [0.5, -0.04], [1.1, 0.05]] }, dip: 0.05 },
  pull: { in: 0.45, out: 0.5, sec: 2.2, hands: 2, seated: false, curl: 1, ...both({ up: { k: [[0, 76], [0.55, 80], [1.25, 4]] }, el: { k: [[0, 10], [0.55, 8], [1.25, 92]] } }, { up: { k: [[0, 80], [0.55, 84], [1.25, 10]] }, el: { k: [[0, 10], [0.55, 8], [1.25, 88]] } }), spine: { k: [[0, 6], [0.55, 10], [1.25, -9]] }, sway: { k: [[0, 0.02], [0.55, 0.03], [1.25, -0.05]] }, dip: { k: [[0, 0], [0.6, 0.05], [1.4, 0.06]] } },
  beckon: { in: 0.4, out: 0.4, sec: 2, hands: 1, seated: true, loop: 0.62, spread: 1, lead: { up: { c: [[0, 52], [0.5, 56]] }, el: { c: [[0, 44], [0.45, 98]] }, wr: { c: [[0, -14], [0.45, 24]] } }, head: { c: [[0, 0], [0.45, -4]] } },
  // ---- head and trunk
  head_drop: { in: 0.5, out: 0.6, sec: 2, hands: 0, seated: true, head: 25, spine: 4, shrug: -0.3 },
  head_raise: { in: 0.5, out: 0.6, sec: 2, hands: 0, seated: true, head: -21, spine: -2 },
  head_recoil: { in: 0.1, out: 0.45, sec: 1.1, hands: 0, seated: true, head: { k: [[0, -4], [0.14, -17], [0.6, -8]] }, spine: { k: [[0, 0], [0.16, -8], [0.6, -5]] }, shrug: { k: [[0, 0], [0.16, 0.4], [0.6, 0.2]] } },
  dodge: { in: 0.16, out: 0.45, sec: 1.2, hands: 0, seated: false, spine: { k: [[0, 6], [0.24, 40], [0.6, 36]] }, head: { k: [[0, 4], [0.24, -8]] }, dip: { k: [[0, 0.05], [0.24, 0.26], [0.65, 0.24]] }, sway: { k: [[0, 0], [0.24, -0.13], [0.65, -0.11]] }, shrug: 0.5 },
  flail: { in: 0.26, out: 0.5, sec: 1.4, hands: 2, seated: false, loop: 0.42, spread: 1, ...both({ up: { c: [[0, 40], [0.5, 96]] }, el: { c: [[0, 30], [0.5, 18]] } }, { up: { c: [[0, 100], [0.5, 34]] }, el: { c: [[0, 16], [0.5, 34]] } }), spine: { k: [[0, 10], [0.22, 24], [0.7, 14], [1, 2]] }, head: { k: [[0, 0], [0.25, -14], [1, 0]] } },
  look_side: { in: 0.34, out: 0.38, sec: 1.8, hands: 0, seated: true, turn: { k: [[0, 40], [0.4, 56], [1.2, 52]] }, head: { k: [[0, 3], [0.2, 4], [0.45, 0]] } },
  look_at_camera: { in: 0.4, out: 0.42, sec: 2, hands: 0, seated: true, turn: { k: [[0, 80], [0.45, 92], [1.4, 89]] }, head: { k: [[0, 4], [0.22, 5], [0.5, 0]] } },
  shake_head: { in: 0.28, out: 0.35, sec: 1.9, hands: 0, seated: true, loop: 0.56, turn: { c: [[0, 74], [0.5, 10]] }, head: 3, spine: 1 },
  tilt_head: { in: 0.4, out: 0.42, sec: 2, hands: 0, seated: true, turn: 48, roll: { k: [[0, 6], [0.5, 14], [1.5, 12]] }, head: -2 },
  look_over_shoulder: { in: 0.5, out: 0.5, sec: 2.2, hands: 0, seated: true, turn: { k: [[0, 110], [0.55, 137], [1.5, 134]] }, spine: -3, shrug: { k: [[0, 0], [0.5, 0.3]] }, head: { k: [[0, 5], [0.25, 6], [0.6, 0]] } },
  // ---- body language
  excited: { in: 0.3, out: 0.4, sec: 2.2, hands: 1, seated: true, loop: 0.3, curl: 1, ...both({ up: { c: [[0, 24], [0.5, 30]] }, el: { c: [[0, 112], [0.5, 102]] }, tw: 14 }, { up: { c: [[0, 34], [0.5, 28]] }, el: { c: [[0, 102], [0.5, 112]] }, tw: 14 }), spine: { c: [[0, 2], [0.5, -3]] }, head: -5, dip: { c: [[0, 0.05], [0.5, 0.005]] }, shrug: 0.25 },
  frustrated: { in: 0.35, out: 0.55, sec: 2.8, hands: 1, seated: true, curl: 0.4, ...both({ up: { k: [[0, 40], [0.4, 66], [1, 64], [1.35, 8]] }, el: { k: [[0, 80], [0.4, 100], [1, 104], [1.35, 14]] }, wr: 0 }, { up: { k: [[0, 40], [0.45, 72], [1.05, 70], [1.4, 12]] }, el: { k: [[0, 80], [0.45, 96], [1.05, 100], [1.4, 14]] }, wr: 0 }), spine: { k: [[0, 0], [0.45, -5], [1.05, -6], [1.45, 10], [2.1, 6]] }, head: { k: [[0, 0], [0.45, -12], [1.05, -14], [1.5, 14], [2.2, 10]] }, shrug: { k: [[0, 0], [0.5, 0.7], [1.05, 0.7], [1.45, -0.4]] }, dip: { k: [[0, 0], [1.1, 0], [1.45, 0.035]] } },
  nervous: { in: 0.5, out: 0.5, sec: 3, hands: 2, seated: true, loop: 0.7, ...both({ up: { c: [[0, 16], [0.5, 20]] }, el: { c: [[0, 78], [0.5, 86]] }, wr: { c: [[0, 14], [0.5, -10]] }, tw: 34 }, { up: { c: [[0, 26], [0.5, 22]] }, el: { c: [[0, 82], [0.5, 74]] }, wr: { c: [[0, -8], [0.5, 14]] }, tw: 34 }), spine: { k: [[0, 4], [0.8, 7], [1.6, 4], [2.4, 7]] }, head: { k: [[0, 4], [0.7, 13], [1.2, -3], [1.7, 12], [2.5, 6]] }, shrug: 0.5, sway: { c: [[0, 0.012], [0.5, -0.012]] } },
  confused: { in: 0.5, out: 0.5, sec: 2.6, hands: 1, seated: true, loop: 0.4, touch: { lead: { at: "head", hand: 206, dx: { c: [[0, 0], [0.5, 0.018]] }, dy: { c: [[0, 0], [0.5, 0.022]] } } }, head: { k: [[0, 0], [0.5, 9], [1.4, 4], [2, 9]] }, spine: 3, shrug: { k: [[0, 0], [0.6, 0.35]] } },
  confident: { in: 0.6, out: 0.6, sec: 2.8, hands: 2, seated: false, touch: { lead: { at: "hip", hand: 28 }, other: { at: "hip", hand: 28, dx: 0.02 } }, spine: { k: [[0, -2], [0.8, -9], [1.8, -7]] }, head: { k: [[0, 0], [0.8, -7], [1.8, -4]] }, shrug: { k: [[0, 0.3], [0.9, -0.5]] } },
  disappointed: { in: 0.5, out: 0.7, sec: 3, hands: 0, seated: true, spine: { k: [[0, -2], [0.5, -4], [1.2, 13], [2.2, 11]] }, head: { k: [[0, 0], [0.5, -8], [1.2, 20], [1.7, 14], [2.2, 20]] }, shrug: { k: [[0, 0], [0.5, 0.5], [1.2, -0.7]] }, dip: { k: [[0, 0], [0.6, 0], [1.2, 0.035]] } },
  exhausted: { in: 0.8, out: 0.8, sec: 3.8, hands: 0, seated: true, loop: 1.25, spine: { c: [[0, 34], [0.45, 27]] }, head: { c: [[0, 16], [0.45, 7]] }, shrug: { c: [[0, -0.5], [0.45, 0.5]] }, dip: { c: [[0, 0.13], [0.45, 0.115]] }, sway: -0.05 },
  curious: { in: 0.5, out: 0.5, sec: 2.6, hands: 1, seated: true, touch: { lead: { at: "chin", hand: 172 } }, spine: { k: [[0, 4], [0.7, 15], [1.8, 18]] }, head: { k: [[0, 0], [0.6, -9], [1.8, -6]] }, sway: 0.02 },
  relieved: { in: 0.5, out: 0.6, sec: 2.9, hands: 1, seated: true, spread: 0, touch: { lead: { at: "chest", hand: 128 } }, spine: { k: [[0, 0], [0.7, -6], [1.5, 6], [2.3, 3]] }, head: { k: [[0, 0], [0.7, -10], [1.5, 9], [2.3, 0]] }, shrug: { k: [[0, 0], [0.7, 0.8], [1.5, -0.6]] }, dip: { k: [[0, 0], [0.7, 0], [1.5, 0.03]] } },
  // ---- with others
  think: { in: 0.55, out: 0.5, sec: 3, hands: 2, seated: true, touch: { lead: { at: "chin", hand: 176, dy: { k: [[0, 0], [1.4, 0], [1.6, -0.014], [1.8, 0], [2, -0.014], [2.2, 0]] } } }, other: { up: 14, el: 96, wr: 4, tw: 40 }, head: { k: [[0, 0], [0.6, -9], [1.6, -7], [2.2, 3]] }, spine: 2 },
  listen: { in: 0.5, out: 0.5, sec: 3.4, hands: 2, seated: true, ...both({ up: 10, el: 66, wr: 6, tw: 40 }, { up: 16, el: 64, wr: 0, tw: 40 }), spine: { k: [[0, 0], [0.8, 5]] }, head: { k: [[0, 0], [0.9, 3], [1.1, 11], [1.32, 2], [1.52, 8], [1.8, 2], [2.5, 2], [2.7, 10], [2.95, 2]] } },
  apologize: { in: 0.55, out: 0.6, sec: 2.8, hands: 1, seated: true, spread: 0, touch: { lead: { at: "chest", hand: 128 } }, spine: { k: [[0, 4], [0.9, 18], [1.8, 15]] }, head: { k: [[0, 6], [0.9, 18], [1.8, 10]] }, shrug: 0.2 },
  call_out: { in: 0.4, out: 0.45, sec: 2.2, hands: 1, seated: true, spread: 1, touch: { lead: { at: "mouth", hand: 150, dx: 0.065, dy: -0.01 } }, spine: { k: [[0, -4], [0.45, -7], [0.7, 8], [1.6, 6]] }, head: { k: [[0, -4], [0.45, -10], [0.7, -7]] } },
  wait: { in: 0.6, out: 0.5, sec: 4, hands: 2, seated: false, ...both({ up: -4, el: 92, wr: 8, tw: 58 }, { up: 12, el: 98, wr: 0, tw: 58 }), head: { k: [[0, 0], [0.9, -13], [1.6, -11], [2.1, 14], [2.9, 12], [3.4, 0]] }, spine: { k: [[0, 0], [1, -4], [2.1, 2], [3.2, -2]] }, sway: { k: [[0, 0], [1, 0.025], [2.3, -0.025], [3.4, 0]] }, shrug: { k: [[0, 0], [1.4, 0], [1.8, 0.45], [2.4, -0.2]] } },
} as const satisfies Record<string, Gesture>;
export type GestureName = keyof typeof GESTURES;
/** Gestures that are asked for by their own name; the reactions go through `react`. */
export type PlainGesture = Exclude<GestureName, `react_${string}`>;
export const isPlain = (n: string): n is PlainGesture => Object.hasOwn(GESTURES, n) && !n.startsWith("react_");
export const REACTIONS: Partial<Record<Feeling, GestureName>> = { happy: "react_happy", sad: "react_sad", surprised: "react_surprised", angry: "react_angry", afraid: "react_afraid" };

/** The same gestures for a body turned to the viewer: hands beside the body and the face, not in front of them. */
export const OPEN: Partial<Record<GestureName, Pick<Gesture, "lead" | "other">>> = {
  wave: { lead: { up: { c: [[0, 26], [0.5, 20]] }, out: 49, el: { c: [[0, 124], [0.5, 140]] }, tw: { c: [[0, -110], [0.5, -103]] }, wr: { c: [[0.1, 10], [0.6, -10]] } } },
  raise_hand: { lead: { up: 14, out: 66, el: 96, tw: -80, wr: 0 } },
  clap: { lead: { up: { c: [[0, 19], [0.45, 13]] }, out: { c: [[0, 21], [0.45, 25]] }, el: { c: [[0, 88], [0.45, 98]] }, tw: { c: [[0, 14], [0.45, 4]] }, wr: 0 }, other: { up: { c: [[0, 24], [0.45, 18]] }, out: { c: [[0, 12], [0.45, 20]] }, el: { c: [[0, 98], [0.45, 108]] }, tw: { c: [[0, 52], [0.45, 48]] }, wr: 0 } },
  cross_arms: { lead: { up: 9, out: 6, el: 112, tw: 92, wr: 0 }, other: { up: 17, out: -6, el: 106, tw: 88, wr: 0 } },
  shrug: { lead: { up: 7, out: 16, el: 88, tw: -48, wr: -4 }, other: { up: 19, out: 6, el: 90, tw: -3, wr: -4 } },
  show: { lead: { up: 3, out: 17, el: { c: [[0, 106], [0.5, 103]] }, tw: -41, wr: 0 } },
  open_arms: { lead: { up: 12, out: 28, el: 85, tw: -46, wr: -4 }, other: { up: 32, out: 10, el: 87, tw: -1, wr: -4 } },
  hands_on_hips: { lead: { up: 2, out: 31, el: 73, tw: 18, wr: 0 }, other: { up: 1, out: 30, el: 92, tw: 50, wr: 0 } },
  confident: { lead: { up: 2, out: 31, el: 73, tw: 18, wr: 0 }, other: { up: 1, out: 30, el: 92, tw: 50, wr: 0 } },
  shake_fist: { lead: { up: 16, out: 46, el: { c: [[0, 122], [0.5, 98]] }, tw: -50, wr: 0 } },
  snap_fingers: { lead: { up: 20, out: 32, el: { c: [[0, 116], [0.18, 100], [0.6, 118]] }, tw: -40, wr: { c: [[0, 16], [0.18, -18], [0.6, 12]] } } },
  beckon: { lead: { up: 34, out: 12, el: { c: [[0, 58], [0.45, 108]] }, tw: 0, wr: { c: [[0, -14], [0.45, 24]] } } },
  think: { lead: { up: 34, out: 14, el: 138, tw: 44, wr: 12 }, other: { up: 16, out: 8, el: 92, tw: 74, wr: 0 } },
  curious: { lead: { up: 34, out: 14, el: 138, tw: 44, wr: 12 } },
  confused: { lead: { up: 26, out: 74, el: { c: [[0, 138], [0.5, 142]] }, tw: -66, wr: 20 } },
  relieved: { lead: { up: 6, out: 22, el: 116, tw: 64, wr: 6 } }, apologize: { lead: { up: 6, out: 22, el: 116, tw: 64, wr: 6 } },
  call_out: { lead: { up: 26, out: 60, el: 136, tw: -30, wr: 0 } },
  listen: { lead: { up: 6, out: 10, el: 72, tw: 62, wr: 0 }, other: { up: 6, out: 10, el: 72, tw: 62, wr: 0 } },
  nervous: { lead: { up: { c: [[0, 12], [0.5, 16]] }, out: 12, el: { c: [[0, 84], [0.5, 92]] }, tw: 62, wr: 0 }, other: { up: { c: [[0, 18], [0.5, 14]] }, out: 12, el: { c: [[0, 90], [0.5, 82]] }, tw: 62, wr: 0 } },
  excited: { lead: { up: { c: [[0, 14], [0.5, 20]] }, out: 20, el: { c: [[0, 122], [0.5, 112]] }, tw: 6 }, other: { up: { c: [[0, 20], [0.5, 14]] }, out: 20, el: { c: [[0, 112], [0.5, 122]] }, tw: 6 } },
  frustrated: { lead: { up: { k: [[0, 10], [0.4, 14], [1, 14], [1.35, 4]] }, out: { k: [[0, 20], [0.4, 48], [1, 46], [1.35, 8]] }, el: { k: [[0, 80], [0.4, 128], [1, 130], [1.35, 14]] }, tw: { k: [[0, -30], [0.4, -50], [1.35, 0]] } }, other: { up: { k: [[0, 10], [0.4, 14], [1.05, 14], [1.4, 4]] }, out: { k: [[0, 20], [0.4, 48], [1.05, 46], [1.4, 8]] }, el: { k: [[0, 80], [0.4, 128], [1.05, 130], [1.4, 14]] }, tw: { k: [[0, -30], [0.4, -50], [1.4, 0]] } } },
  react_happy: { lead: { up: 8, out: { c: [[0, 104], [0.5, 113]] }, el: { c: [[0, 66], [0.5, 46]] }, tw: -90 }, other: { up: 8, out: { c: [[0, 111], [0.5, 102]] }, el: { c: [[0, 48], [0.5, 68]] }, tw: -90 } },
  react_surprised: { lead: { up: 11, out: { k: [[0, 16], [0.24, 30], [1.2, 27]] }, el: { k: [[0, 70], [0.24, 106], [1.2, 100]] }, tw: -42, wr: -6 }, other: { up: { k: [[0, 6], [0.28, 14], [1.2, 13]] }, out: { k: [[0, 16], [0.28, 30], [1.2, 27]] }, el: { k: [[0, 70], [0.28, 106], [1.2, 100]] }, tw: -40, wr: -6 } },
  react_angry: { lead: { up: { c: [[0, -8], [0.35, 0]] }, out: 20, el: { c: [[0, 44], [0.35, 58]] }, tw: 34 }, other: { up: { c: [[0, -4], [0.45, 2]] }, out: 20, el: { c: [[0, 48], [0.45, 60]] }, tw: 34 } },
  react_afraid: { lead: { up: { c: [[0, 20], [0.5, 22]] }, out: 12, el: { c: [[0, 126], [0.5, 128.5]] }, tw: 34 }, other: { up: { c: [[0, 24], [0.5, 22]] }, out: 12, el: { c: [[0, 122], [0.5, 119.5]] }, tw: 34 } },
};

/** What a gesture asks for at one moment. Arms: up, el, wr, tw. */
export interface Asked { lead: number[] | null; other: number[] | null; spine: number; head: number; shrug: number; dip: number; sway: number; turn?: number; roll?: number; curl: number; spread: number; index: number; open?: [number[] | null, number[] | null]; touch?: Array<{ at: Touch["at"]; hand: number; dx: number; dy: number } | null>; /** Lead and other hand: in the pocket now. */ inside?: [boolean, boolean]; /** Down on one knee, 0..1. */ kneel?: number }
const loops = new WeakMap<object, (p: number) => number>();
const at = (v: Track | undefined, t: number, phase: number): number => {
  if (v === undefined) return 0; if (typeof v === "number") return v; if ("k" in v) return keys(v.k, t);
  let f = loops.get(v); if (!f) loops.set(v, (f = cyclic(v.c))); return f(phase);
};
const arm = (a: ArmTrack | undefined, t: number, p: number): number[] | null => a ? [at(a.up, t, p), at(a.el, t, p), at(a.wr, t, p), at(a.tw, t, p)] : null;
const wide = (a: ArmTrack | undefined, t: number, p: number): number[] | null => a ? [...arm(a, t, p)!, at(a.out, t, p)] : null;
/** A gesture as a function of time. No two rounds of a loop take exactly as long. */
export const ask = (g: Gesture, seed: number, open?: Pick<Gesture, "lead" | "other">) => (t: number): Asked => {
  const p = g.loop ? t / g.loop + 0.05 * drift(seed, 51, t / g.loop / 2) : 0;
  return { lead: arm(g.lead, t, p), other: arm(g.other, t, p), spine: at(g.spine, t, p), head: at(g.head, t, p), shrug: at(g.shrug, t, p), dip: at(g.dip, t, p), sway: at(g.sway, t, p), turn: at(g.turn, t, p), roll: at(g.roll, t, p), curl: g.curl ?? 0, spread: g.spread ?? 0, index: 0,
    ...(open ? { open: [wide(open.lead, t, p), wide(open.other, t, p)] as [number[] | null, number[] | null] } : {}),
    ...(g.touch ? { touch: [g.touch.lead, g.touch.other].map((q) => q ? { at: q.at, hand: q.hand, dx: at(q.dx, t, p), dy: at(q.dy, t, p) } : null) } : {}) };
};

// ------------------------------------------------------------------------------------------------ talking
/** Poses of hands that accompany speech: lead arm, other arm, open hand, straight index. */
const TALK: Record<string, { lead: number[]; other: number[]; spread?: number; index?: number; head: number }> = {
  rest: { lead: [8, 46, 4, 12], other: [6, 38, 4, 12], head: 0 },
  palm: { lead: [32, 62, -26, 0], other: [6, 42, 4, 12], spread: 1, head: 3 },
  both: { lead: [30, 68, -22, 0], other: [40, 60, -22, 0], spread: 1, head: 4 },
  wide: { lead: [50, 40, -20, 0], other: [42, 50, -20, 0], spread: 1, head: -4 },
  beat: { lead: [20, 76, 6, 8], other: [6, 42, 4, 12], head: 5 },
  index: { lead: [40, 88, 0, 0], other: [6, 42, 4, 12], index: 1, head: 2 },
  self: { lead: [6, 112, 10, 48], other: [6, 40, 4, 12], spread: 1, head: 5 },
};
/** The same poses for a body turned to the viewer: up, el, wr, tw, out. */
// Hands up beside the chest rather than far out: a phone screen is narrow.
const TALK_OPEN: Record<string, { lead: number[]; other: number[] }> = {
  rest: { lead: [5, 36, 0, 6, 12], other: [6, 52, 0, 42, 10] }, palm: { lead: [7, 95, -4, -45, 18], other: [6, 54, 0, 42, 10] }, both: { lead: [7, 97, -4, -40, 15], other: [22, 98, -4, -2, 7] }, wide: { lead: [8, 88, -4, -46, 20], other: [23, 90, -4, -2, 8] },
  beat: { lead: [14, 98, 0, 12, 14], other: [6, 54, 0, 42, 10] }, index: { lead: [18, 124, 0, -30, 24], other: [6, 54, 0, 42, 10] }, self: { lead: [6, 116, 6, 64, 20], other: [6, 54, 0, 42, 10] },
};
const MOVES = Object.keys(TALK).filter((k) => k !== "rest");
/** Hands that stay in front of the body, for a close shot. */
const NEAR = ["beat", "index", "self"];
export interface Stroke { t: number; hold: number; is: string; amp: number }
/** When the hands move while someone speaks and what they do. `beats`: moments that are stressed, if the voice is known. */
export const strokes = (sec: number, seed: number, beats?: readonly number[], near = false): Stroke[] => {
  const out: Stroke[] = []; let last = "", before = "", t = 0.32;
  for (let i = 0; i < 400; i++) {
    if (beats) { const n = beats.find((b) => b >= (out.length ? out.at(-1)!.t + 0.6 : 0.2)); if (n === undefined) break; t = n; }
    if (t > sec - 0.5) break;
    const free = near ? NEAR.filter((m) => m !== last) : MOVES.filter((m) => m !== last && m !== before); const is = free[Math.floor(hash01(seed + 5, i) * free.length)]!; // never one of the last two
    out.push({ t, hold: 0.22 + 0.4 * hash01(seed + 6, i), is, amp: 0.78 + 0.4 * hash01(seed + 7, i) }); before = last; last = is;
    t += 0.95 + 0.95 * hash01(seed + 8, i);
  }
  out.forEach((s, i) => { const n = out[i + 1]; if (n) s.hold = clamp(n.t - s.t - 0.52, 0.06, s.hold); }); // the next one needs time to come
  return out;
};
export const askTalk = (sec: number, seed: number, energy: number, beats?: readonly number[], near = false) => {
  const S = strokes(sec, seed, beats, near); if (near) for (const q of S) q.amp = Math.min(q.amp, 1 / Math.max(energy, 1)); // however heated, the hand stays clear of the face
  return (t: number): Asked => {
    const mix = (get: (p: (typeof TALK)[string], is: string) => number, soft = 1): number => {
      const r = get(TALK.rest!, "rest"); const K: Array<[number, number]> = [[0, r]];
      S.forEach((s, i) => { const v = r + (get(TALK[s.is]!, s.is) - r) * (soft ? s.amp * energy : 1); const next = S[i + 1]?.t ?? Infinity; K.push([s.t, v], [s.t + s.hold, v]); if (next < Infinity && next - s.t - s.hold > 0.95) K.push([s.t + s.hold + 0.42, r + (v - r) * 0.25]); });
      const a = S.at(-1); if (a) K.push([a.t + a.hold + 0.5, r]); return keys(K.map(([q, v], i) => i && q - K[i - 1]![0] < 0.02 ? [K[i - 1]![0] + 0.02, v] as [number, number] : [q, v] as [number, number]), t);
    };
    const hit = S.reduce((q, s) => q + s.amp * Math.sin(Math.PI * clamp((t - s.t + 0.08) / 0.36)) ** 2, 0) * energy; // the hand falls on the stressed word, the head goes with it
    const a = (w: "lead" | "other"): number[] => [0, 1, 2, 3].map((j) => mix((p) => p[w][j]!) + (j === 1 ? -7 * hit : j === 0 ? -2 * hit : 0));
    const o = (w: "lead" | "other"): number[] => [0, 1, 2, 3, 4].map((j) => mix((_, is) => TALK_OPEN[is]![w][j]!) + (j === 1 ? -6 * hit : 0));
    return { open: [o("lead"), o("other")], lead: a("lead"), other: a("other"), spine: 2 * energy + 1.4 * hit, head: mix((p) => p.head) + 3.5 * hit, shrug: 0, dip: 0, sway: 0.006 * hit, curl: 0, spread: mix((p) => p.spread ?? 0, 0), index: mix((p) => p.index ?? 0, 0) };
  };
};

// ------------------------------------------------------------------------------------------------ dancing
export const DANCES = ["bounce", "step", "arms_up", "roll"] as const;
export type Dance = (typeof DANCES)[number];
/** Arms and feet are both named by side of the camera (lead, other): the opposite arm answers a leg whichever way one faces. */
export interface DancePose { lead: number[]; other: number[]; spine: number; head: number; dip: number; sway: number; /** Lead and other foot: forward, up, heel lift in degrees. */ feet: [number[], number[]] }
const TAU = Math.PI * 2;
/** Down on the beat, up between beats, the knees almost straight at the top. */
const pulse = (b: number, deep = 1): number => 0.005 + 0.031 * deep * (1 + Math.cos(TAU * b));
const heel = (q: number, by: number): number => by * Math.max(0, q) ** 2;
/** A step of two beats: out, down on the beat with the weight on it, back home. Zero at both ends. */
const step2 = (q: number): { fwd: number; up: number; weight: number; push: number } => ({ fwd: span(q, 0.06, 0.74) * (1 - span(q, 1.26, 1.94)), up: Math.sin(Math.PI * clamp((q - 0.06) / 0.68)) ** 2 + Math.sin(Math.PI * clamp((q - 1.26) / 0.68)) ** 2, weight: span(q, 0.5, 1.02) * (1 - span(q, 1.02, 1.54)), /** The back heel comes up only while the front foot stands. */ push: span(q, 0.84, 1.03) * (1 - span(q, 1.03, 1.22)) });
/** `go` is 0 when there is no time for a whole step: then the feet stay and only the body dances. The hips lead, the chest, arms and head follow a little later. */
const DANCE: Record<Dance, (b: number, go: number) => DancePose> = {
  bounce: (b) => {
    const s = Math.sin(Math.PI * b), a = Math.sin(Math.PI * (b - 0.13)); // the heel that lifts brings its knee forward, the other arm goes with it
    return { lead: [3 - 25 * a, 86 - 9 * a, 0, 16], other: [3 + 25 * a, 86 + 9 * a, 0, 16], spine: 3 + 2.4 * Math.cos(TAU * (b - 0.1)), head: 3.5 * Math.cos(TAU * (b - 0.17)), dip: pulse(b), sway: 0.012 * Math.sin(TAU * (b + 0.1)), feet: [[0, 0, heel(s, 24)], [0, 0, heel(-s, 24)]] };
  },
  step: (b, go) => {
    const m = ((b % 4) + 4) % 4; const A = step2(m), B = step2(m - 2), la = step2(m - 0.14), lb = step2(m - 2.14); const W = (A.weight + B.weight) * go, d = (la.fwd - lb.fwd) * go;
    return { lead: [5 - 30 * d, 80 - 10 * d, 0, 10], other: [5 + 30 * d, 80 + 10 * d, 0, 10], spine: 3 + 4 * W + 1.5 * Math.cos(TAU * (b - 0.1)), head: 3 * Math.cos(TAU * (b - 0.17)) - 2 * W, dip: pulse(b, 0.75), sway: 0.115 * W, feet: [[0.25 * A.fwd * go, 0.05 * A.up * go, 16 * B.push * go], [0.25 * B.fwd * go, 0.05 * B.up * go, 16 * A.push * go]] };
  },
  arms_up: (b) => {
    const s = Math.sin(Math.PI * b), r = (q: number): number => 0.5 - 0.5 * Math.cos(TAU * q), l = Math.sin((Math.PI * b) / 2); // the hands push up between the beats, in front of the head and never above it
    return { lead: [52 + 17 * r(b - 0.1), 102 - 17 * r(b - 0.1), 0, 0], other: [61 + 17 * r(b - 0.16), 94 - 17 * r(b - 0.16), 0, 0], spine: -2 + 3 * l, head: -3 + 3 * Math.cos(TAU * (b - 0.17)), dip: pulse(b), sway: 0.018 * l, feet: [[0, 0, heel(s, 18)], [0, 0, heel(-s, 18)]] };
  },
  roll: (b, go) => {
    const q = b - 0.1, c = Math.cos(TAU * q), n = Math.sin(TAU * q), l = 0.5 - 0.5 * Math.cos(Math.PI * b); const m = ((b % 4) + 4) % 4, A = step2(m), B = step2(m - 2); // the forearms turn around each other while the free foot taps
    return { lead: [26 + 9 * c, 92 + 15 * n, 0, 12], other: [26 - 9 * c, 92 - 15 * n, 0, 12], spine: 2 + 8 * l, head: 1 - 5 * l, dip: pulse(b, 0.8) + 0.018 * l, sway: -0.016 * l, feet: [[0.13 * A.fwd * go, 0.035 * A.up * go, 0], [0.13 * B.fwd * go, 0.035 * B.up * go, 0]] };
  },
};
/** The dance at a moment, `beat` counted from the start: a new move every four beats, never the same twice in a row. `until`: the beat by which both feet must be home. */
export const dance = (beat: number, seed: number, only?: Dance, until = Infinity): DancePose & { move: Dance } => {
  const pick = (i: number): Dance => { if (only) return only; let q = Math.floor(hash01(seed + 40, 0) * 4); for (let k = 1; k <= i; k++) q = (q + 1 + Math.floor(hash01(seed + 40, k) * 3)) % 4; return DANCES[q]!; };
  const w0 = Math.floor(beat / 2) * 2; const go = w0 >= 2 && w0 + 2 <= until ? 1 : 0; // steps come whole or not at all
  const i = Math.max(0, Math.floor(beat / 4)), f = beat - i * 4; const move = pick(i); const A = DANCE[move](beat, go); if (f < 3.4 && (f > 0.6 || i === 0)) return { ...A, move };
  const other = f < 1 ? i - 1 : i + 1; const w = 0.5 + 0.5 * (f < 1 ? span(f, -0.6, 0.6) * 2 - 1 : 1 - span(f, 3.4, 4.6) * 2); const B = DANCE[pick(other)](beat, go); const L = (a: number, b: number): number => lerp(b, a, w); const V = (a: number[], b: number[]): number[] => a.map((v, n) => L(v, b[n]!));
  return { lead: V(A.lead, B.lead), other: V(A.other, B.other), spine: L(A.spine, B.spine), head: L(A.head, B.head), dip: L(A.dip, B.dip), sway: L(A.sway, B.sway), feet: A.feet, move }; // every move has both feet home when it changes: nothing to blend, nothing slides
};
