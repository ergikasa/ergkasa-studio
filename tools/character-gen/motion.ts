/**
 * The TypeScript side of character-gen: the motion engine and the Character Runtime, as they are in the studio.
 *   fit BODY.json                    how much longer the arms must be for the approved movements (at most 12%)
 *   check PACKAGE BODY.json          loads the package, runs its self-check, tries every approved movement
 *   show PACKAGE BODY.json NAME OUT  a sheet of poses (OUT.png) and, when FFmpeg is there, a film (OUT.mp4)
 */
import { spawn, spawnSync } from "node:child_process";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  actorFrame,
  drawCharacter,
  evaluate,
  loadCharacter,
  selfCheck,
} from "../../character/src/runtime/index.ts";
import * as M from "../../motion/src/index.ts";

type Json = any;
const REPO = fileURLToPath(new URL("../../", import.meta.url));
const J = (f: string): Json => JSON.parse(readFileSync(f, "utf8"));
const gaits = J(join(REPO, "motion/library/gaits.json"));
const dir = join(REPO, "motion/library/moves");
const moves: Json[] = readdirSync(dir)
  .sort()
  .map((f) => J(join(dir, f)));

function cannot(body: Json): string[] {
  const no: string[] = [];
  for (const move of moves) {
    try {
      const engine = new M.MotionEngine(body, gaits, 7);
      engine.learn(move);
      const r = engine.perform([
        { do: "idle", sec: 0.3 },
        { do: "play", move: move.name },
        { do: "idle", sec: 0.3 },
      ] as Json);
      if (!r.ok) no.push(`${move.name} (${(r.report as Json[]).find((q) => q.status !== "done")?.message})`);
    } catch (e) {
      no.push(`${move.name} (${(e as Error).message})`);
    }
  }
  return no;
}

function fit(file: string): void {
  const body = J(file).body;
  const longer = (k: number): Json => ({
    ...body,
    arm: {
      ...body.arm,
      upper: body.arm.upper * k,
      fore: body.arm.fore * k,
      grip: body.arm.grip.map((v: number) => v * k),
    },
  });
  let k = 1;
  let no = cannot(body);
  let best = { missing: no, k: 1 };
  while (no.length && k < 1.12) {
    k = Math.round((k + 0.02) * 100) / 100;
    no = cannot(longer(k));
    if (no.length < best.missing.length) best = { missing: no, k };
  }
  console.log(JSON.stringify({ longer: best.k, cannot: best.missing }));
}

async function check(pkg: string, file: string): Promise<void> {
  const c = await loadCharacter(pkg);
  const findings = [...c.warnings, ...selfCheck(c)];
  const no = cannot(J(file).body);
  console.log(JSON.stringify({ findings, moves: moves.length, cannot: no }));
}

const SCRIPT: Json[] = [
  { do: "idle", sec: 0.6 },
  { do: "move", gait: "walk", sec: 2.4 },
  { do: "move", gait: "run", sec: 1.6 },
  { do: "stop" },
  { do: "jump", height: 0.3, travel: 0.3 },
  { do: "idle", sec: 0.3 },
  { do: "play", move: "tie_shoe" },
  { do: "idle", sec: 0.3 },
  { do: "wave" },
  { do: "play", move: "wipe_forehead" },
  { do: "bend", hold: 0.6 },
  { do: "dance", sec: 3 },
  { do: "idle", sec: 0.6 },
];

async function show(pkg: string, file: string, name: string, out: string): Promise<void> {
  const { createCanvas, GlobalFonts } = createRequire(join(REPO, "character/package.json"))(
    "@napi-rs/canvas",
  );
  const { fontFiles } = await import("../../film/src/style.ts");
  for (const f of fontFiles()) GlobalFonts.registerFromPath(f, "Montserrat");
  const c = await loadCharacter(pkg);
  const look = J(join(pkg, "reports/look.json"));
  const body = J(file).body;
  const able = new Set(moves.map((m) => m.name));
  for (const q of cannot(body)) able.delete(q.split(" ")[0]);
  const engine = new M.MotionEngine(body, gaits, 7);
  for (const m of moves) engine.learn(m);
  const script = SCRIPT.filter((q) => q.do !== "play" || able.has(q.move));
  const r = engine.perform(script as Json);
  const frames = M.drawAll(r.frames, body, look) as Json[];
  const controls = (c.manifest.controls as Json[]).concat([
    { channel: "body_yaw", range: [-180, 180], rest: 90 },
  ]);
  const scale = 520 / c.manifest.identity.height;
  const draw = (g: Json, i: number, x: number, floor: number): void => {
    const f = frames[Math.min(i, frames.length - 1)];
    const at = { actor: "a", leg: look.leg, hips: look.hips, x, floor, scale };
    const { tracks } = M.toTracks(
      [{ ...f, root: { x: 0, y: f.root.y } }] as Json,
      controls as Json,
      at as Json,
    );
    const s = actorFrame(c, { tracks } as Json, "a", 1e-6) as Json;
    drawCharacter(c, g, evaluate(c, { channels: s.channels }), {
      x: s.root.x,
      y: s.root.y,
      scale: s.root.scale,
    });
    g.setTransform(1, 0, 0, 1, 0, 0);
  };
  const report = r.report as Json[];
  const at = (what: string, part: number, nth = 0): number | undefined => {
    const n = script.flatMap((q, k) => ((q.move ?? q.do) === what ? [k] : []))[nth];
    const q = n === undefined ? undefined : report[n];
    return q && Math.round((q.from + (q.to - q.from) * part) * 60);
  };
  const poses: Array<[string, number | undefined]> = [
    ["qëndron", 20],
    ["ecën", at("move", 0.55)],
    ["vrapon", at("move", 0.6, 1)],
    ["kërcen", at("jump", 0.5)],
    ["lidh këpucën", at("tie_shoe", 0.5)],
    ["përshëndet", at("wave", 0.5)],
    ["fshin ballin", at("wipe_forehead", 0.5)],
    ["përkulet", at("bend", 0.55)],
    ["vallëzon", at("dance", 0.6)],
  ];
  const shown = poses.filter((p): p is [string, number] => p[1] !== undefined);
  const W = 330;
  const H = 640;
  const sheet = createCanvas(W * shown.length, H);
  const g = sheet.getContext("2d");
  g.fillStyle = "#efe9df";
  g.fillRect(0, 0, sheet.width, H);
  shown.forEach(([label, i], n) => {
    draw(g, i, W * (n + 0.5), H - 40);
    g.fillStyle = "#1d2433";
    g.font = "500 18px Montserrat";
    g.textAlign = "center";
    g.fillText(label, W * (n + 0.5), H - 10);
  });
  g.font = "800 24px Montserrat";
  g.textAlign = "left";
  g.fillText(name, 14, 32);
  writeFileSync(`${out}.png`, sheet.toBuffer("image/png"));

  // every expression, large: with open eyes, and below with shut ones
  const S = 360;
  const low: string[] = look.side.low;
  const up: string[] = look.side.up;
  const all = createCanvas(S * low.length, S * 2);
  const h = all.getContext("2d");
  h.fillStyle = "#efe9df";
  h.fillRect(0, 0, all.width, all.height);
  const k = S / (c.manifest.identity.height * 0.31);
  low.forEach((mouth, i) => {
    for (const shut of [0, 1]) {
      const one = createCanvas(S, S);
      const u = Math.max(0, up.indexOf(mouth));
      const channels = { body_yaw: 90, x_side_up: u, x_side_low: i, x_side_shut: shut ? u : -1 };
      const to = { x: S * 0.42, y: c.manifest.identity.height * k + 14, scale: k };
      drawCharacter(c, one.getContext("2d") as Json, evaluate(c, { channels }), to);
      h.drawImage(one, S * i, S * shut);
    }
    h.fillStyle = "#1d2433";
    h.font = "500 18px Montserrat";
    h.fillText(mouth, S * i + 12, 26);
  });
  writeFileSync(join(dirname(out), "expressions.png"), all.toBuffer("image/png"));

  const ffmpeg = process.env["ERKASA_FFMPEG"] ?? "ffmpeg";
  if (spawnSync(ffmpeg, ["-version"], { stdio: "ignore" }).status !== 0) {
    console.log(JSON.stringify({ film: false }));
    return;
  }
  const film = createCanvas(960, 720);
  const v = film.getContext("2d");
  // prettier-ignore
  const args = ["-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgba", "-s", "960x720", "-r", "30", "-i", "-", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "18", "-movflags", "+faststart", `${out}.mp4`];
  const p = spawn(ffmpeg, args, { stdio: ["pipe", "ignore", "inherit"] });
  const done = new Promise<number | null>((ok) => p.on("close", ok));
  for (let i = 0; i < frames.length; i += 2) {
    v.fillStyle = "#efe9df";
    v.fillRect(0, 0, 960, 720);
    v.fillStyle = "#d9d0c2";
    v.fillRect(0, 660, 960, 3);
    draw(v, i, 480, 660);
    v.fillStyle = "#1d2433";
    v.font = "800 24px Montserrat";
    v.textAlign = "center";
    v.fillText(name, 480, 40);
    if (!p.stdin.write(Buffer.from(film.data()))) await new Promise((ok) => p.stdin.once("drain", ok));
  }
  p.stdin.end();
  if ((await done) !== 0) throw new Error("FFmpeg could not write the film");
  console.log(JSON.stringify({ film: true, seconds: Math.round(frames.length / 6) / 10 }));
}

const [mode, ...a] = process.argv.slice(2) as [string, ...string[]];
if (mode === "fit") fit(a[0] as string);
else if (mode === "check") await check(a[0] as string, a[1] as string);
else if (mode === "show") await show(a[0] as string, a[1] as string, a[2] as string, a[3] as string);
else if (mode === "check-engine") console.log(moves.length);
else throw new Error("fit | check | show");
