import { readFileSync, writeFileSync } from "node:fs";
import { MotionEngine, type Body, type Script } from "../src/index.ts";
const [bodyFile, out] = process.argv.slice(2) as [string, string];
const lib = JSON.parse(readFileSync(new URL("../library/gaits.json", import.meta.url), "utf8")); const { body, seat } = JSON.parse(readFileSync(bodyFile, "utf8")) as { body: Body; seat: number };
const BENCH = 58;
const script: Script = [
  { do: "idle", sec: 2.6 }, { do: "look", pitch: -22, sec: 1.5 }, { do: "look", pitch: 20, sec: 1.4 },
  { do: "move", gait: "walk_slow", sec: 2.6 }, { do: "move", gait: "walk", sec: 2.4 }, { do: "move", gait: "walk_fast", sec: 2.4 }, { do: "move", gait: "run", sec: 2.4 }, { do: "move", gait: "sprint", sec: 2.4 }, { do: "stop" }, { do: "idle", sec: 0.7 },
  { do: "bend", hold: 0.35 }, { do: "idle", sec: 0.4 }, { do: "jump", height: 0.26, travel: 0 }, { do: "jump", height: 0.3, travel: 1.3 }, { do: "idle", sec: 0.5 },
  { do: "sit", x: BENCH, height: seat, facing: "right", sec: 1.6 }, { do: "stand_up" }, { do: "turn", to: "left" }, { do: "idle", sec: 0.8 }, { do: "turn", to: "right" },
  { do: "sit", x: BENCH, height: seat, facing: "right", sec: 5, cut: 0.62 }, { do: "move", gait: "walk", sec: 2.4 }, { do: "stop" }, { do: "idle", sec: 0.8 },
];
const f = new MotionEngine(body, lib, 7).run(script); writeFileSync(out, JSON.stringify({ bench: BENCH, seat, frames: f }));
let last = ""; for (const q of f) if (q.skill !== last) { console.log(q.t.toFixed(2).padStart(6), q.skill.padEnd(10), "x", q.root.x.toFixed(2)); last = q.skill; }
