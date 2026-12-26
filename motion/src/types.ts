import type { Feeling } from "./face.ts";
import type { Dance, PlainGesture } from "./gestures.ts";
import type { Composed } from "./compose.ts";
import type { Accompany } from "./skills.ts";
/**
 * What a character must tell the skills about its body: proportions only, in units of its own leg (thigh + shin = 1).
 * Nothing about how it looks. y is up, x is forward.
 */
export interface Body {
  thigh: number;
  shin: number;
  /** Sole points relative to the ankle, foot flat: heel, ball, toe tip. */
  sole: ReadonlyArray<readonly [number, number]>;
  /** Needed only by skills that use the hands. The shoulder is relative to the hip joint, standing straight. */
  arm?: { shoulder: readonly [number, number]; upper: number; fore: number; /** Middle of the closed hand relative to the wrist, hand hanging. */ grip: readonly [number, number] };
  /** The lips relative to the hip joint, standing straight: for drinking, thinking, calling. */
  mouth?: readonly [number, number];
  /** The drawing turned to the viewer, for hands that touch the body there: half the width of the shoulders and their height, the arm with the hand, height of the mouth, how many degrees the trunk stays turned away, and how far its arms hang off the body. */
  front?: { shoulder: readonly [number, number]; upper: number; fore: number; hand: number; mouth: number; yaw: number; away?: number };
  /** Angles from which the head is drawn: 0 = profile, 90 = towards the camera, 135 = back over the shoulder. Absent: profile only. */
  head_views?: readonly number[];
  /** The same for the body: 45 = halfway to the camera. Absent: profile only. */
  body_views?: readonly number[];
}
/** Something that can be carried. x and y are the middle of its base; `grip` is how high above it the hand closes. */
export interface Prop { x: number; y: number; grip: number; z?: number }
export const GAITS = ["stand", "walk_slow", "walk", "walk_fast", "run", "sprint"] as const;
export type Gait = (typeof GAITS)[number];
/** What a caller (the Director, a test, a person) can ask for. Lengths are in legs. */
export type Goal =
  | { do: "idle"; sec: number }
  | { do: "look"; pitch: number; sec: number }
  | { do: "move"; gait: Exclude<Gait, "stand">; sec: number }
  | { do: "stop" }
  | { do: "turn"; to: "left" | "right" }
  | { do: "bend"; hold: number }
  | { do: "jump"; height: number; travel: number }
  /** Picks the gait from the distance; turns around first when the place is behind. */
  | { do: "go"; x: number; /** How far from the picture plane, in legs: 0 = where everything happens by default, positive = further from the viewer. */ z?: number; gait?: Exclude<Gait, "stand"> }
  /** Goes to the seat when needed, faces away from it and sits. `x` = the middle of the seat, `height` from the floor. */
  | { do: "sit"; x: number; height: number; facing: "left" | "right"; sec: number }
  | { do: "stand_up" }
  /** Goes to the object, reaches down (or up) to where it stands and closes the hand on it. It is carried until put down. */
  | { do: "pick_up"; id: string }
  /** Puts the carried object on a surface. */
  | { do: "put_down"; x: number; y: number }
  /** Points at a place with the index finger. */
  | { do: "point"; x: number; y: number; sec: number }
  /**
   * Handing over: `give` brings the carried object to a point and lets go at the moment `at` (seconds of the scene);
   * `receive` has a hand there at the same moment and closes it. Two characters, one point, one time.
   */
  | { do: "give"; x: number; y: number; at: number }
  | { do: "receive"; id: string; x: number; y: number; at: number }
  /** Gestures (src/gestures.ts). They also lie over other goals: see `with`. */
  | { do: PlainGesture; sec?: number; /** For `look_side`: the character's own left or right. Absent: the side of the camera. */ to?: "left" | "right"; /** Stay in the pose while other goals go on, until `lower_hand`. */ keep?: boolean }
  /** A move made of key poses (src/moves.ts) that the engine has learnt. */
  | { do: "play"; move: string }
  /** Ends a pose that was kept. */
  | { do: "lower_hand" }
  /** Turns the head back after a kept look to the side or to the camera. */
  | { do: "look_ahead" }
  /** Turns the body halfway to the viewer, to talk to them, and back to the profile. Walking turns back by itself. */
  | { do: "face_viewer" } | { do: "face_side" }
  /** Small steps forward (positive) or backward without turning. */
  | { do: "step"; by: number; /** 1 = calm. */ pace?: number }
  /** The held object goes to the mouth and back; `times` for more than one sip or bite. */
  | { do: "drink" | "eat"; times?: number }
  | { do: "drop" }
  /** Throws the held object so that it is at a place at a moment; `catch` has a hand there. */
  | { do: "throw"; x: number; y: number; at: number }
  | { do: "catch"; id: string; x: number; y: number; at: number }
  /** Whole little actions made of the others (src/compose.ts). */
  | Composed
  /** What the body does with a feeling; the face is separate (src/face.ts). */
  | { do: "react"; feeling: Feeling; sec?: number }
  /** Hands and head while speaking. `beats`: stressed moments, in seconds from the start. */
  | { do: "talk"; sec: number; energy?: number; beats?: readonly number[]; /** Hands stay in front of the body, for a close shot. */ near?: boolean }
  | { do: "dance"; sec: number; bpm?: number; move?: Dance }
  /** Two people: hands meet at a point, or chests at a place, at the moment `at`; `sec` = how long it is held. */
  | { do: "handshake"; x: number; y: number; at: number; sec?: number }
  | { do: "hug"; x: number; at: number; sec?: number };
export type Script = Array<Goal & { /** Give up on this goal after so many seconds and go on with the next one. */ cut?: number; /** A gesture on top of it: walk and wave, sit and talk. */ with?: Accompany }>;
/** One evaluated moment: erkasa.humanoid/1 channel values and where the pelvis is. */
export interface PropFrame { x: number; y: number; z?: number; /** Tilt in degrees, 0 = upright. */ a: number; held: boolean }
export interface MotionFrame { t: number; props: Record<string, PropFrame>; skill: string; root: { x: number; y: number; /** Only when the scene uses depth: distance, and the angle of the way against the picture plane in degrees. */ z?: number; way?: number }; channels: Record<string, number>; contact: { l: boolean; r: boolean }; /** Lowest sole point of each foot: x, height, which point. */ sole: { l: [number, number, number]; r: [number, number, number] } }
