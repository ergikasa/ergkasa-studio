/** The body and the things of the world: an interaction as data, solved for one body, drawn by the Character Runtime. */
export { POSE, RELATIONS, SELF, check, plan, type Beat, type Fact, type Feature, type Place, type Plan, type Program, type Relation, type Stage, type Thing, type World } from "./program.ts";
export { act, type ActFrame } from "./act.ts";
export { FPS, knee, where, type Solved, type Spot } from "./solve.ts";
export { ActionError, LEG, actionSchema, actionSystem, beyondContacts, left, tasteOf, write, type Action, type Drawn, type Item, type Setting, type Shape } from "./write.ts";
export type { Ask as AskLike } from "../story.ts";
export { FEELS, camera, captions, cut, feelings, taleSchema, taleSystem, tell, type Caption as TaleCaption, type Feel, type Line, type Shot, type Size, type Tale, type Told, type View } from "./tell.ts";
