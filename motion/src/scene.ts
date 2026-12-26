/**
 * Two people in one scene (draft): who says what, in; two bodies, faces, captions and shots, out.
 *
 *   Arta: Have you seen my phone? (worried)
 *   Burri: No, I have not. {shrugs} (calm)
 *
 * It uses the moods, movements and captions of a short (`short.ts`) and adds what two people need: where each one
 * stands, when each one speaks, what the other one does meanwhile, and whom the camera shows. Fixed rules; it does not
 * understand the text. One body never knows of the other: both only follow the same clock.
 */
import { MotionEngine, type GaitLibrary } from "./engine.ts";
import { withFace, type FaceScript, type Feeling, type Lang } from "./face.ts";
import { GESTURES, REACTIONS, type GestureName } from "./gestures.ts";
import { hash01 } from "./math.ts";
import type { Move } from "./moves.ts";
import { COMPACT, DEEP, ENTER, GAP, LEAVE, LIMITS, MOODS, PACE, POCKET, cuesOf, isLow, lasts, plain, readShort, takeOut, type Caption, type Doing, type Mood, type Place, type ShortLine, type Size, type Thing } from "./short.ts";
import type { Outcome } from "./skills.ts";
import type { Body, Goal, MotionFrame, Script } from "./types.ts";

type Act = Goal["do"];
/** Someone who can be in a scene. `leg`: the length of this body's leg in the unit of the scene (the leg of whoever is listed first). */
export interface Player { name: string; /** Other words people write for them. */ names?: readonly string[]; /** Written with the masculine form of a mood in Albanian. */ male?: boolean; body: Body; leg: number }
export interface SceneLine extends ShortLine { /** Index in the cast. */ who: number; /** Said to the viewer although the other one is there. */ viewer?: true }
export interface Scene { topic?: string; place?: Place; lang?: Lang; lines: readonly SceneLine[] }
/** `two`: both of them, head to feet. The others show one person, as in a short. */
export interface SceneShot { from: number; to: number; size: Size | "two"; /** Whom it shows; null = both or the whole place. */ who: number | null; line: number }
export interface ScenePlan { sec: number; place: Place; cast: Array<{ name: string; leg: number; frames: MotionFrame[]; report: Outcome[]; /** On stage from / to. */ from: number; to: number }>; captions: Array<Caption & { who: number }>; shots: SceneShot[]; starts: number[]; acts: string[]; things: Array<{ is: Thing; who: number; pocket?: true; from: number; to: number }> }

/** How far apart two people stand who talk to each other: an arm reaches out without touching. In legs of the scene. */
export const APART = 1.08;
/** Where the one on the left stands: the two of them have the middle of the place between them. */
export const LEFT = -0.4;
/** How far outside a person starts who comes from the side, and how long before the first word: seen from there on. */
const OUT = 1.6, WALKS = 0.95, SEEN = 0.45;
/** Taking turns: a breath longer than between two sentences of one person. */
const TURNS = 0.26;
/** Seconds to turn to the viewer or to the other one. */
const ROUND = 0.35;
/** What each mood does beside somebody, seen from the side: nothing that reaches far towards the other one, and no hand before the mouth that speaks. */
const BESIDE: Record<Mood, readonly Act[]> = { calm: ["talk"], happy: ["talk", "clap"], excited: ["excited", "clap"], curious: ["talk"], surprised: ["react", "talk"], sad: ["disappointed", "talk"], angry: ["hands_on_hips", "cross_arms"], confident: ["hands_on_hips", "talk"], confused: ["confused", "shrug"], worried: ["nervous", "talk"] };
/** What the listener's face and head answer to a mood. */
const ANSWER: Record<Mood, { feeling: Feeling; act?: "nod" | "head_recoil" }> = { calm: { feeling: "neutral", act: "nod" }, happy: { feeling: "happy", act: "nod" }, excited: { feeling: "happy", act: "nod" }, curious: { feeling: "curious" }, surprised: { feeling: "surprised", act: "head_recoil" }, sad: { feeling: "worried" }, angry: { feeling: "surprised", act: "head_recoil" }, confident: { feeling: "curious", act: "nod" }, confused: { feeling: "curious" }, worried: { feeling: "worried", act: "nod" } };
const TO_VIEWER = ["to the viewer", "to camera", "nga kamera", "kameres", "shikuesit"];

const HEAD = /^[\s>]*(?:\d+[.)]|[-*•])?\s*\**([\p{L}][\p{L} ]{0,24}?)\**\s*:\s*(.+)$/u;
const FIELD = /^(topic|tema|place|vendi)$/;
const find = (cast: readonly Pick<Player, "name" | "names">[], word: string): number => cast.findIndex((c) => [c.name, ...(c.names ?? [])].some((n) => plain(n) === plain(word)));
/** Is this the text of a scene: does a line begin with the name of someone in the cast? */
export const isScene = (src: string, cast: readonly Pick<Player, "name" | "names">[]): boolean => src.split(/\r?\n/).some((l) => { const m = HEAD.exec(l); return !!m && find(cast, m[1]!) >= 0; });
/** Reads a scene: the form of a short, with the name of the speaker and a colon before every sentence, and `{to the viewer}` / `{nga kamera}` when it is not meant for the other one. */
export function readScene(src: string, cast: readonly Pick<Player, "name" | "names">[], moves: Readonly<Record<string, Move>> = {}): Scene {
  const wrong: string[] = []; const who: number[] = [], viewer: boolean[] = [], rest: string[] = [];
  for (const raw of src.split(/\r?\n/)) {
    if (!raw.trim()) continue; const m = HEAD.exec(raw); if (m && FIELD.test(plain(m[1]!))) { rest.push(raw); continue; }
    const n = who.length + 1; const k = m ? find(cast, m[1]!) : -1; if (k < 0) wrong.push(m ? `line ${n}: nobody called "${m[1]}"; known: ${cast.map((c) => c.name).join(", ")}` : `line ${n}: who says it? Write the name and a colon first`);
    let to = false; const text = (m ? m[2]! : raw).replace(/\{([^}]*)\}/, (_, inside: string) => { const left = inside.split(/\s*,\s*/).filter((w) => { const v = TO_VIEWER.includes(plain(w)); to ||= v; return !v; }); return left.length ? `{${left.join(", ")}}` : ""; });
    who.push(k); viewer.push(to); rest.push(`- ${text}`);
  }
  let s: ReturnType<typeof readShort> | undefined; try { s = readShort(rest.join("\n"), moves); } catch (e) { wrong.push((e as Error).message); }
  if (wrong.length) throw new Error(wrong.join("\n")); return { ...s!, lines: s!.lines.map((l, i) => ({ ...l, who: who[i]!, ...(viewer[i] ? { viewer: true as const } : {}) })) };
}

/** One of the two while the scene is laid out: a script that only ever grows at its end. */
interface Part { p: Player; k: number; dir: 1 | -1; /** Place where it stands, in its own legs. */ home: number; x0: number; z0?: number; script: Array<Script[number]>; end: number; /** On stage, on the clock of the bodies. */ from: number; to: number; /** On the way out: nobody speaks to them any more. */ gone: boolean; front: boolean; feel: FaceScript["feel"]; say: NonNullable<FaceScript["say"]>; look: NonNullable<FaceScript["look"]>; used: Map<string, number>; last: string }

export function planScene(scene: Scene, cast: readonly Player[], gaits: GaitLibrary, seed = 1, moves: Readonly<Record<string, Move>> = {}): ScenePlan {
  const lang = scene.lang ?? "en", lines = scene.lines, place = scene.place ?? "room", end = lines.length - 1; const wrong: string[] = [];
  const seen = [...new Set(lines.map((l) => l.who))]; const askedOf = (l: SceneLine): string | undefined => l.does?.find((d) => d !== "comes" && d !== "leaves"); const lowOf = (l: SceneLine): boolean => { const g = askedOf(l); return !!g && !!moves[g] && isLow(moves[g], cast[l.who]!.body); }; const does = (l: SceneLine, d: Doing): boolean => !!l.does?.includes(d); const canFace = (k: number): boolean => (cast[k]!.body.body_views ?? []).some((v) => v >= 45 && v < 90); const deepWalk = (k: number, v: 90 | -90): boolean => DEEP.has(place) && !!cast[k]!.body.body_views?.includes(v);
  if (!lines.length) wrong.push("a scene needs at least one line"); if (lines.length > LIMITS.lines) wrong.push(`${lines.length} lines; at most ${LIMITS.lines}`); if (seen.length > 2) wrong.push(`${seen.length} people speak; at most 2`);
  lines.forEach((l, i) => {
    const at = `line ${i + 1}`, name = cast[l.who]?.name ?? "?"; if (!cast[l.who]) { wrong.push(`${at}: there is nobody number ${l.who} in the cast`); return; } if (!/[a-zëç0-9]/i.test(l.text)) wrong.push(`${at}: no words`); if (l.text.length > LIMITS.chars) wrong.push(`${at}: ${l.text.length} characters; at most ${LIMITS.chars}`); if (!Object.hasOwn(MOODS, l.mood)) wrong.push(`${at}: unknown mood "${l.mood}"`);
    if (does(l, "comes") && lines.slice(0, i).some((q) => q.who === l.who)) wrong.push(`${at}: ${name} is already there and cannot come again`); if (does(l, "leaves") && lines.slice(i + 1).some((q) => q.who === l.who)) wrong.push(`${at}: ${name} still speaks later and cannot leave here`);
    if ((does(l, "comes") || does(l, "leaves")) && !DEEP.has(place)) wrong.push(`${at}: nobody can come or leave in "${place}"; only in: ${[...DEEP].join(", ")}`); if (l.viewer && !canFace(l.who)) wrong.push(`${at}: ${name} is only drawn from the side and cannot speak to the viewer`); if (l.shows && !canFace(l.who)) wrong.push(`${at}: ${name} is only drawn from the side and cannot hold up "${l.shows}"`); if (l.shows && l.does) wrong.push(`${at}: ${name} cannot hold something and do that at once`);
    if (l.pocket) { if (!moves[POCKET]) wrong.push(`${at}: the movement "${POCKET}" was not given`); else if (!moves[POCKET].approved) wrong.push(`${at}: the movement "${POCKET}" has not been approved yet`); }
    const g = askedOf(l); if (g && l.does!.filter((d) => d !== "comes" && d !== "leaves").length > 1) wrong.push(`${at}: one gesture for one line`); if (g && !Object.hasOwn(GESTURES, g)) { if (!moves[g]) wrong.push(`${at}: the movement "${g}" was not given`); else if (!moves[g]!.approved) wrong.push(`${at}: the movement "${g}" has not been approved yet`); else if (does(l, "comes") && lowOf(l)) wrong.push(`${at}: "${g}" goes down to the floor: ${name} cannot do it on the way`); }
  });
  if (wrong.length) throw new Error(wrong.join("\n"));

  // the one who speaks first stands on the left; whoever only comes later waits outside the picture
  const parts: Part[] = seen.map((k, n) => { const p = cast[k]!, dir = n ? -1 : 1, home = (LEFT + (n ? APART : 0)) / p.leg, i = lines.findIndex((l) => l.who === k), comes = does(lines[i]!, "comes"), deep = comes && i === 0 && deepWalk(k, 90); return { p, k, dir: dir as 1 | -1, home, x0: home - (comes && !deep ? (dir * OUT) / p.leg : 0), ...(deep ? { z0: 3 } : {}), script: [], end: 0, from: comes ? Infinity : 0, to: Infinity, gone: false, front: false, feel: [], say: [], look: [], used: new Map(), last: "" }; });
  const partOf = (who: number): Part => parts.find((q) => q.k === who)!;
  const learnt = (a: Part): Map<string, number> => { const e = new MotionEngine(a.p.body, gaits, 1); return new Map([...new Set(lines.filter((l) => l.who === a.k).map(askedOf))].filter((g): g is string => !!g && !!moves[g]).map((g) => [g, e.learn(moves[g]!).sec])); }; const knows = new Map(parts.map((a) => [a, learnt(a)]));
  const takes = new Map(lines.flatMap((l, i) => l.pocket ? [[i, takeOut(moves[POCKET]!, cast[l.who]!.body, lasts(l.text, lang) + (i === end ? 3 : 0), `${POCKET}_${i + 1}`)] as const] : []));
  const act = (a: Part): { frames: MotionFrame[]; report: Outcome[] } => {
    if (!a.script.length) return { frames: [], report: [] }; const e = new MotionEngine(a.p.body, gaits, seed + a.k * 101); for (const g of knows.get(a)!.keys()) e.learn(moves[g]!); for (const [i, q] of takes) if (lines[i]!.who === a.k) e.learn(q.move);
    const r = e.perform(a.script, a.x0, a.dir > 0 ? "right" : "left", {}, "stop", a.z0 ?? (a.script.some((g) => "z" in g) ? 0 : undefined)); if (!r.ok) { const bad = r.report.find((o) => o.code) ?? r.report.find((o) => o.status !== "done"); throw new Error(`${a.p.name} could not do it: ${JSON.stringify(bad)}`); } return r;
  };
  const add = (a: Part, ...goals: Script[number][]): void => { a.script.push(...goals); a.end = act(a).report.findLast((o) => !o.over)!.to!; };
  /** Stands until `t`; when it is already later, it goes on at once. */
  const until = (a: Part, t: number): void => { if (t - a.end > 0.03) add(a, { do: "idle", sec: t - a.end }); };
  const face = (a: Part, viewer: boolean): void => { if (a.front === viewer) return; a.front = viewer; add(a, { do: viewer ? "face_viewer" : "face_side" }); };

  const starts: number[] = [], acts: string[] = [], shots: SceneShot[] = []; const things: ScenePlan["things"] = []; let said = 0, t0 = 0, sinceTwo = 0;
  // somebody down on the floor needs much more room than two people who stand: a picture of its own
  const shot = (from: number, size: SceneShot["size"], who: number | null, line: number): void => { const l = shots.at(-1); if (l) { if (l.size === size && l.who === who && !lowOf(lines[line]!) && !lowOf(lines[l.line]!)) return; l.to = from; } shots.push({ from, to: Infinity, size, who, line }); sinceTwo = size === "two" ? 0 : sinceTwo + 1; };
  lines.forEach((l, i) => {
    const a = partOf(l.who), b = parts.find((q) => q !== a), r = MOODS[l.mood], sec = lasts(l.text, lang), asked = askedOf(l), own = asked ? knows.get(a)!.get(asked) : undefined, comes = does(l, "comes"), leaves = does(l, "leaves"); const gestureOf = (g: string): Script[number] => (own !== undefined ? { do: "play", move: g } : { do: g }) as Script[number];
    const heard = !!b && b.from <= said && !b.gone; const low = lowOf(l), viewer = (l.viewer || !!l.shows || !heard) && canFace(l.who) && !(comes && i > 0) && !low; let T: number; // whoever goes down to the floor is seen from the side
    if (comes) { // on the way while the first words are said
      if (i === 0 && a.z0 !== undefined) {
        const after = ENTER + Math.max(0.3, sec + 0.12 - 0.45), long = asked ? own ?? GESTURES[asked as GestureName].sec : 0; const needs = Math.max(ENTER + 0.12 + sec + GAP, asked ? after + long - 0.9 : 0); t0 = ENTER; T = ENTER + 0.12; a.from = 0; a.z0 = PACE * (needs - 0.7); a.front = true;
        for (let k = 0; k < 8; k++) { a.script = [{ do: "go", x: a.home, z: 0, gait: "walk", ...(asked ? { with: { ...gestureOf(asked), after } as NonNullable<Script[number]["with"]> } : {}) }]; add(a); const off = needs - a.end; if (Math.abs(off) < 0.04) break; a.z0 += off * PACE; }
        shot(0, "walk", null, i); acts.push(asked ? `comes+${asked}` : "comes");
      } else {
        T = i ? said + 0.75 : WALKS; if (!i) t0 = WALKS - SEEN; a.from = T - WALKS; until(a, T - WALKS); add(a, { do: "go", x: a.home, gait: "walk", ...(asked ? { with: { ...gestureOf(asked), after: WALKS } as NonNullable<Script[number]["with"]> } : {}) }); const left = T + sec + 0.2 - a.end; if (left > 1.2) add(a, { do: "talk", sec: left, energy: r.energy, near: true });
        shot(i ? T - SEEN : 0, "two", null, i); acts.push(asked ? `comes+${asked}` : "comes");
      }
      if (b && heard) { until(b, T - SEEN + 0.4); face(b, false); }
    } else {
      const before = i ? lines[i - 1]! : undefined; const take = takes.get(i), turn = a.front === viewer ? 0 : ROUND; const lead = turn + (take?.lead ?? (l.shows ? 0.46 : 0.12));
      T = i ? Math.max(said + (take ? take.lead + 0.05 : before!.who === l.who ? GAP : TURNS), a.end + lead) : 0.5 + lead; if (!i) t0 = T - (take ? take.lead - 0.05 : l.shows ? 0.1 : 0.22); // the turn to the viewer is over before the film begins
      until(a, T - lead); face(a, viewer); const beside = !viewer && heard; const hello = i === 0 && /^(hi|hello|hey|pershendetje|tungjatjeta|ckemi)\b/.test(plain(l.text)); const key = (x: Act): string => (x === "react" ? `react:${r.feeling}` : x);
      const free = [...(beside ? BESIDE[l.mood] : r.acts)].map((x, k) => ({ x, n: (a.used.get(key(x)) ?? 0) + (key(x) === a.last ? 10 : 0), k: k + hash01(seed + 31, i * 7 + k) * 0.9 })).sort((p, q) => p.n - q.n || p.k - q.k); const d: Act = take ? "play" : asked ? (own !== undefined ? "play" : (asked as Act)) : l.shows ? "show" : hello ? "wave" : free[0]!.x; const id = take ? POCKET : d === "play" ? asked! : key(d); a.used.set(id, (a.used.get(id) ?? 0) + 1); a.last = id; acts.push(id);
      const need = sec + 0.3, g = d === "talk" || d === "play" ? undefined : GESTURES[(d === "react" ? REACTIONS[r.feeling]! : d) as GestureName]; const least = own ?? (g ? g.in + g.out + 0.4 : 1); const whole = d === "talk" || d === "show" || need < Math.max(3, least + 1); const open = whole ? Math.max(need, least) : Math.max(least, Math.min(2.2, need * 0.5)); const talk = (q: number): Script[number] => ({ do: "talk", sec: q, energy: r.energy, near: true });
      const glance = take ? take.move.glance : asked ? moves[asked]?.glance : undefined; if (glance) a.look.push(...glance.map((q) => ({ ...q, t: a.end + q.t }))); let inHand = 0;
      if (take) { inHand = a.end + take.held; add(a, { do: "play", move: take.move.name }); }
      else if (d === "show") { const last = i === end; add(a, { do: "show", sec: sec + 0.34 + 0.12 + (last ? 0 : 0.7), ...(last ? { keep: true } : {}) }); a.look.push({ t: T + 0.45, sec: 0.55, to: -1 }); }
      else { add(a, d === "talk" ? talk(open) : d === "play" ? gestureOf(asked!) : d === "react" ? { do: "react", feeling: r.feeling, sec: open } as Script[number] : { do: d, sec: open } as Script[number]); if (!whole && T + sec - a.end > 0.8) add(a, talk(T + sec + 0.2 - a.end)); }
      // whom the camera shows: the one who speaks; both of them when one person has been alone for three pictures in a row, and in the last line
      const near = COMPACT.has(id) ; const last = shots.at(-1); let size: SceneShot["size"] = near ? "close" : heard || d === "play" ? "mid" : "wide"; if (last && last.who === l.who && last.size === size) size = size === "close" ? "mid" : near || heard ? "close" : "mid";
      if (heard && (i === end || low || (beside && i < end - 1 && sinceTwo >= 3) || (beside && !shots.length)) && !l.shows) size = "two"; else if (low) size = "wide"; shot(i ? T - (take ? take.lead - 0.1 : before!.shows && before!.who !== l.who ? 0.16 : 0.08) : 0, size, size === "two" ? null : l.who, i); if (l.shows) things.push({ is: l.shows, who: a.k, ...(take ? { pocket: true as const } : {}), from: take ? inHand : shots.at(-1)!.from, to: Infinity });
    }
    starts.push(T); said = Math.max(T + sec, low ? a.end - 0.5 : 0); a.feel.push({ t: i ? T - (comes ? WALKS : l.pocket ? 0.3 : 0.14) : -1, is: r.feeling, sec: 0.22 }); a.say.push({ t: T, text: l.text, rate: LIMITS.rate, loud: r.loud, lang });
    // (after a movement on the floor the next one speaks when this one is getting up)
    if (b && b.from <= T && !b.gone) { // the other one listens: turns to who speaks, and answers with the face and the head
      const w = ANSWER[l.mood]; const t = T + Math.min(0.9, sec * 0.45); if (!viewer) { if (b.front) { until(b, T + 0.3); face(b, false); } } b.feel.push({ t, is: w.feeling, sec: 0.3 }); const next = lines[i + 1]; const room = (next && next.who === b.k ? said - (next.shows ? 0.75 : 0.15) : said + 1) - Math.max(t, b.end);
      if (!viewer && w.act && !b.front && room > GESTURES[w.act].sec) { until(b, t); add(b, { do: w.act }); }
    }
    if (leaves) {
      if (i === end && a.front && deepWalk(l.who, -90)) { until(a, said + 0.1); const gone = a.end; add(a, { do: "go", x: a.home, z: 12, gait: "walk" }); shot(gone - 0.05, "walk", null, i); a.to = Infinity; said = gone + LEAVE - 1; }
      else { shot(Math.max(shots.at(-1)!.from + 0.9, said - 0.5), "two", null, i); until(a, said + 0.05); face(a, false); add(a, { do: "go", x: a.home - (a.dir * (OUT + 0.6)) / a.p.leg, gait: "walk" }); a.to = a.end; a.gone = true; said += 1.2; }
    }
  });

  const stop = said + 1; for (const a of parts) until(a, stop + 0.1); shots.at(-1)!.to = stop; for (const t of things) t.to = shots.find((s) => s.from > t.from + 1e-6)?.from ?? stop;
  const n0 = Math.round(t0 * 60), n = Math.round((stop - t0) * 60), z = n0 / 60, sec = n / 60; const shift = (t: number): number => t - z;
  shots.forEach((s, i) => { s.from = i ? shift(s.from) : 0; s.to = i === shots.length - 1 ? sec : shift(s.to); });
  const players = parts.map((a) => { const r = act(a); const f = r.frames.slice(n0, n0 + n).map((q, i) => ({ ...q, t: i / 60 })); return { name: a.p.name, leg: a.p.leg, from: Math.max(0, shift(a.from)), to: Math.min(sec, shift(a.to)), report: r.report, k: a.k, frames: withFace(f, { feel: (a.feel[0]?.t === -1 ? a.feel : [{ t: -1, is: "neutral" as const }, ...a.feel]).map((q) => (q.t === -1 ? q : { ...q, t: shift(q.t) })), say: a.say.map((q) => ({ ...q, t: shift(q.t) })), look: a.look.map((q) => ({ ...q, t: shift(q.t) })) }, seed + a.k * 17) }; });
  const at = (who: number): number => parts.findIndex((q) => q.k === who); // from here on people are counted in the order in which they speak
  return { sec, place, cast: players.map(({ k: _, ...q }) => q), captions: lines.flatMap((l, i) => cuesOf(l.text, shift(starts[i]!), lang).map((c) => ({ ...c, who: at(l.who) }))), shots: shots.map((s) => ({ ...s, who: s.who === null ? null : at(s.who) })), starts: starts.map(shift), acts, things: things.map((t) => ({ ...t, who: at(t.who), from: Math.max(0, shift(t.from)), to: t.to === stop ? sec : shift(t.to) })) };
}
