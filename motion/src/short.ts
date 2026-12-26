/**
 * The template for a short (draft): sentences with a mood each, in; body, face, captions and shots, out.
 * It follows fixed rules on the mood, the length and the punctuation of a sentence. It does not understand the text:
 * reading a story and deciding what happens in it is another stage.
 */
import { MotionEngine, type GaitLibrary } from "./engine.ts";
import { visemesOf, withFace, type FaceScript, type Feeling, type Lang } from "./face.ts";
import { GESTURES, REACTIONS, type GestureName } from "./gestures.ts";
import { hash01 } from "./math.ts";
import { holding, makeMove, type Move } from "./moves.ts";
import type { Body, Goal, MotionFrame, Script } from "./types.ts";
import type { Outcome } from "./skills.ts";

type Act = Goal["do"];
/** Gestures that stay in front of the body: only these allow a close shot. */
export const COMPACT: ReadonlySet<string> = new Set(["think", "clap", "cross_arms", "hands_on_hips", "nervous", "excited", "react:sad", "talk", "show"]);
/** `wide`: the body from head to feet, `mid`: to the knees, `close`: head and chest, `walk`: the whole place, still, while she walks through it. */
export type Size = "wide" | "mid" | "close" | "walk";
interface Rule { feeling: Feeling; loud: number; energy: number; acts: readonly Act[]; names: readonly string[] }
/** What each mood does. `acts` are all drawn for a body turned to the viewer. */
export const MOODS = {
  calm: { feeling: "neutral", loud: 0.6, energy: 0.8, acts: ["talk"], names: ["calm", "neutral", "qete", "neutrale"] },
  happy: { feeling: "happy", loud: 0.7, energy: 1, acts: ["open_arms", "clap"], names: ["happy", "gezuar", "lumtur"] },
  excited: { feeling: "happy", loud: 1, energy: 1.3, acts: ["excited", "open_arms", "clap"], names: ["excited", "entuziazmuar", "emocionuar"] },
  curious: { feeling: "curious", loud: 0.6, energy: 1, acts: ["think", "beckon"], names: ["curious", "kurioze", "kurioz", "mendueshme", "mendueshem"] },
  surprised: { feeling: "surprised", loud: 0.9, energy: 1.2, acts: ["react", "open_arms"], names: ["surprised", "shocked", "habitur", "shokuar"] },
  sad: { feeling: "sad", loud: 0.5, energy: 0.6, acts: ["react", "shrug"], names: ["sad", "trishtuar", "merzitur"] },
  angry: { feeling: "angry", loud: 1, energy: 1.4, acts: ["shake_fist", "cross_arms", "hands_on_hips"], names: ["angry", "zemeruar", "inatosur"] },
  confident: { feeling: "proud", loud: 0.8, energy: 1, acts: ["hands_on_hips", "snap_fingers"], names: ["confident", "proud", "sigurt", "krenare", "krenar"] },
  confused: { feeling: "confused", loud: 0.6, energy: 0.9, acts: ["shrug", "confused"], names: ["confused", "hutuar"] },
  worried: { feeling: "worried", loud: 0.6, energy: 0.8, acts: ["nervous", "frustrated"], names: ["worried", "afraid", "shqetesuar", "frikesuar"] },
} as const satisfies Record<string, Rule>;
export type Mood = keyof typeof MOODS;
/** Where it takes place, and what she can hold up. Only the names: a renderer has the pictures. */
export const PLACES = { room: ["room", "living room", "dhome", "dhome ndenje"], bedroom: ["bedroom", "dhome gjumi", "dhoma e gjumit"], park: ["park", "parku", "ne park"] } as const;
/** Places with a way that leads into the picture: only there somebody can come and leave. */
export const DEEP: ReadonlySet<string> = new Set(["park"]);
/** What a line can ask for in braces, instead of the gesture of its mood. A person writes it; the text is not searched for it. */
export const DOES = {
  comes: ["comes", "vjen", "afrohet"], leaves: ["leaves", "iken", "largohet"],
  wipe_forehead: ["wipes the sweat", "wipes her forehead", "fshin djersen", "fshin ballin"], look_far: ["looks far", "shikon larg"], search: ["searches", "looks around", "kerkon", "kerkon perreth"], stretch: ["stretches", "shtriqet"],
  wave: ["waves", "pershendet"], clap: ["claps", "duartroket"], open_arms: ["opens her arms", "hap krahet"], think: ["thinks", "mendohet"], shrug: ["shrugs", "ngre supet"], cross_arms: ["crosses her arms", "kryqezon krahet"], hands_on_hips: ["hands on hips", "duart ne bel"],
} as const;
export type Does = keyof typeof DOES;
/** What a line can ask for: something from the table, or a movement from the library by its name. */
export type Doing = Does | (string & {});
type Moves = Readonly<Record<string, Move>>;
/** The movement that a word in braces means, in either language. */
export const doingOf = (word: string, moves: Moves = {}): Doing | undefined => named(DOES, word) ?? Object.values(moves).find((m) => m.calls && [...m.calls.en, ...m.calls.sq].some((w) => plain(w) === plain(word)))?.name;
export const THINGS = { notebook: ["notebook", "fletore", "fletorja", "fletoren"], open_notebook: ["open notebook", "fletore e hapur", "fletorja e hapur"], phone: ["phone", "telefon", "telefoni", "celular"], pencil: ["pencil", "laps", "lapsi"] } as const;
/** What fits into a pocket and can be taken out of it: `[phone from the pocket]`. */
export const SMALL: ReadonlySet<string> = new Set(["phone", "pencil"]);
export const POCKET = "take_from_pocket";
export type Place = keyof typeof PLACES; export type Thing = keyof typeof THINGS;
const named = <K extends string>(table: Record<K, readonly string[]>, word: string): K | undefined => (Object.keys(table) as K[]).find((k) => table[k].includes(plain(word)));
export interface ShortLine { text: string; mood: Mood; /** Held up while the line is said. */ shows?: Thing; /** It is taken out of the pocket first, before the eyes of the viewer. */ pocket?: true; does?: readonly Doing[] }
export interface Short { topic?: string; place?: Place; lang?: Lang; lines: readonly ShortLine[] }
export interface Shot { from: number; to: number; size: Size; line: number }
export interface Caption { from: number; to: number; /** One or two rows. */ rows: string[] }
export interface ShortPlan { sec: number; frames: MotionFrame[]; captions: Caption[]; shots: Shot[]; acts: string[]; starts: number[]; place: Place; things: Array<{ is: Thing; /** Came out of the pocket: it goes with the hand until it stands upright. */ pocket?: true; from: number; to: number }>; report: Outcome[] }
export const LIMITS = { lines: 10, chars: 140, row: 17, rate: 0.95 } as const;

/** The film starts this long after she began to walk, so she is already on her way; it ends this long after she turned to go. Legs per second of a calm walk. */
export const ENTER = 1.15, LEAVE = 3.6, PACE = 1.45;
/** Silence between two lines, in seconds. */
export const GAP = 0.18;
export const plain = (s: string): string => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
/** Reads a mood in English or Albanian, with or without "e / i". */
export const moodOf = (word: string): Mood | undefined => { const w = plain(word).replace(/^(e|i) /, ""); return (Object.keys(MOODS) as Mood[]).find((m) => (MOODS[m].names as readonly string[]).includes(w)); };
/**
 * Reads the form people type: an optional `Topic:` / `Tema:` line, then one sentence per line with the mood in brackets
 * at its end; `Place:` / `Vendi:` names the background, a thing in square brackets is held up and what she does stands in braces. Everything wrong is reported at once, with the number of the line.
 */
export function readShort(src: string, /** Movements that are not in the table; their own words are known too. */ moves: Moves = {}): Short {
  const lines: ShortLine[] = []; const wrong: string[] = []; let number = 0; let topic: string | undefined; let place: Place | undefined;
  for (const raw of src.split(/\r?\n/)) {
    const l = raw.replace(/^[\s>]*(\d+[.)]|[-*•])?\s*/, "").replace(/\*\*/g, "").trim(); if (!l) continue;
    const head = /^(topic|tema)\s*:\s*(.+)$/i.exec(l); if (head) { topic = head[2]!.trim(); continue; }
    const where = /^(place|vendi)\s*:\s*(.+)$/i.exec(l); if (where) { place = named(PLACES, where[2]!); if (!place) wrong.push(`unknown place "${where[2]}"; known: ${Object.keys(PLACES).join(", ")}`); continue; }
    number++; const n = number; const BRACES = /\s*\{([^}]*)\}/g; const does: Doing[] = []; for (const b of l.matchAll(BRACES)) for (const w of b[1]!.split(/\s*,\s*/).flatMap((q) => (doingOf(q, moves) ? [q] : q.split(/\s+(?:dhe|and)\s+/))).map((q) => q.trim()).filter(Boolean)) { const d = doingOf(w, moves); if (d) does.push(d); else wrong.push(`line ${n}: cannot do "${w}"; known: ${[...Object.values(DOES).map((t) => t[0]), ...Object.values(moves).flatMap((m) => m.calls?.en[0] ?? [])].join(", ")}`); }
    const l0 = l; { const l = l0.replace(BRACES, ""); const held = /\s*\[([^\]]+)\]/.exec(l); const m = /^(.*\S)\s*\(([^()]+)\)\s*$/.exec(held ? l.replace(held[0], "") : l); const from = held ? /\s+(?:nga xhepi|from (?:the |her |his |my )?pocket)\s*$/i.exec(held[1]!) : null; const shows = held ? named(THINGS, from ? held[1]!.slice(0, from.index) : held[1]!) : undefined; if (from && shows && !SMALL.has(shows)) wrong.push(`line ${n}: "${THINGS[shows][0]}" does not fit into a pocket; only: ${[...SMALL].join(", ")}`);
    if (held && !shows) { wrong.push(`line ${n}: no drawing of "${held[1]}"; known: ${Object.values(THINGS).map((t) => t[0]).join(", ")}`); continue; }
    if (!m) { wrong.push(`line ${n}: no mood in brackets at the end`); continue; }
    const mood = moodOf(m[2]!); if (!mood) { wrong.push(`line ${n}: unknown mood "${m[2]}"; known: ${Object.values(MOODS).map((r) => r.names[0]).join(", ")}`); continue; }
    lines.push({ text: m[1]!, mood, ...(shows ? { shows, ...(from ? { pocket: true as const } : {}) } : {}), ...(does.length ? { does } : {}) }); }
  }
  if (wrong.length) throw new Error(wrong.join("\n"));
  return { ...(topic ? { topic } : {}), ...(place ? { place } : {}), lang: lines.some((l) => /[ëç]/i.test(l.text)) ? "sq" : "en", lines };
}
/** How long a sentence takes to say. */
export const lasts = (text: string, lang: Lang): number => { const u = visemesOf(text, 0, LIMITS.rate, lang).at(-1)!; return u.t + u.sec; };

/** Cuts a sentence into captions of at most two rows: first where the voice pauses, then between words. */
export function captionsOf(text: string): string[][] {
  const max = LIMITS.row; const out: string[][] = [];
  const rows = (w: string[]): string[] | null => {
    const all = w.join(" "); if (all.length <= max) return [all]; let best: string[] | null = null;
    for (let k = 1; k < w.length; k++) { const a = w.slice(0, k).join(" "), b = w.slice(k).join(" "); if (Math.max(a.length, b.length) <= max && (!best || Math.max(a.length, b.length) < Math.max(best[0]!.length, best[1]!.length))) best = [a, b]; }
    return best;
  };
  const parts: string[] = []; for (const q of text.split(/(?<=[.!?,;:…])\s+/)) if (parts.length && /^\S{1,5},$/.test(parts.at(-1)!)) parts[parts.length - 1] += ` ${q}`; else parts.push(q); // "So," alone would only flash by
  for (const part of parts) {
    // as few pieces as possible, and those as even as possible: no lonely word at the end
    const words = part.split(/\s+/).filter(Boolean); const best: Array<{ cost: number; cut: string[][] }> = [{ cost: 0, cut: [] }];
    for (let k = 1; k <= words.length; k++) for (let i = 0; i < k; i++) { const w = words.slice(i, k); const r = rows(w) ?? (w.length === 1 ? w : null); if (!r || !best[i]) continue; const cost = best[i]!.cost + 1e6 + w.join(" ").length ** 2; if (!best[k] || cost < best[k]!.cost) best[k] = { cost, cut: [...best[i]!.cut, r] }; }
    out.push(...(best[words.length]?.cut ?? []));
  }
  return out;
}

/** Taking a thing out of the pocket while a sentence is said: the move for this body with the hand up for `sec` seconds of speech, how long before the first word it begins, when the thing is in the hand and when the arm goes down again. */
export const takeOut = (move: Move, body: Body, sec: number, name: string): { move: Move; lead: number; held: number; down: number } => { const m = makeMove(move, body), p = m.pocket[0]!, up = m.sec - m.out, lead = p.to + 0.16; const hold = Math.max(0.3, lead + sec + 0.15 - up); return { move: holding(move, hold, name), lead, held: (p.from + p.to) / 2, down: up + hold }; };
/** Does it go down to the floor? Then she turns to the side for it, and the picture shows her feet. */
export const isLow = (move: Move, body: Body): boolean => { try { return makeMove(move, body).low; } catch { return false; } }; // what is wrong with it is said when it is learnt
/** The captions of one sentence that is said from `start` on. */
export const cuesOf = (text: string, start: number, lang: Lang): Caption[] => { const parts = captionsOf(text); let said = "", from = start; return parts.map((rows, k) => { said += (k ? " " : "") + rows.join(" "); const to = k === parts.length - 1 ? start + lasts(text, lang) : start + lasts(said, lang) - 0.1 / LIMITS.rate; const c = { from, to, rows: rows.map((r) => r.replace(/[,;:]$/, "")) }; from = to; return c; }); };

export function planShort(short: Short, body: Body, gaits: GaitLibrary, seed = 1, /** Movements made of key poses that lines may ask for; only approved ones are used. */ moves: Readonly<Record<string, Move>> = {}): ShortPlan {
  const lang = short.lang ?? "en"; const wrong: string[] = [];
  if (!short.lines.length) wrong.push("a short needs at least one line"); if (short.lines.length > LIMITS.lines) wrong.push(`${short.lines.length} lines; at most ${LIMITS.lines}`);
  short.lines.forEach((l, i) => { if (!/[a-zëç0-9]/i.test(l.text)) wrong.push(`line ${i + 1}: no words`); if (l.text.length > LIMITS.chars) wrong.push(`line ${i + 1}: ${l.text.length} characters; at most ${LIMITS.chars}`); if (!Object.hasOwn(MOODS, l.mood)) wrong.push(`line ${i + 1}: unknown mood "${l.mood}"`); });
  const end = short.lines.length - 1; const gestureOf = (l: ShortLine): string | undefined => l.does?.find((d) => d !== "comes" && d !== "leaves");
  short.lines.forEach((l, i) => {
    if (!l.does) return; const at = `line ${i + 1}`; const g = gestureOf(l); if (l.does.includes("comes") && i) wrong.push(`${at}: she can only come in the first line`); if (l.does.includes("leaves") && i !== end) wrong.push(`${at}: she can only leave in the last line`);
    if ((l.does.includes("comes") || l.does.includes("leaves")) && !DEEP.has(short.place ?? "room")) wrong.push(`${at}: nobody can come or leave in "${short.place ?? "room"}"; only in: ${[...DEEP].join(", ")}`); if (l.shows) wrong.push(`${at}: she cannot hold something and do that at once`);
    if (l.does.filter((d) => d !== "comes" && d !== "leaves").length > 1) wrong.push(`${at}: one gesture for one line`); if (g && !Object.hasOwn(GESTURES, g)) { if (!moves[g]) wrong.push(`${at}: the movement "${g}" was not given`); else if (!moves[g]!.approved) wrong.push(`${at}: the movement "${g}" has not been approved yet`); }
  });
  if (!wrong.length) short.lines.forEach((l, i) => { const g = gestureOf(l); if (g && moves[g] && l.does!.includes("comes") && isLow(moves[g], body)) wrong.push(`line ${i + 1}: "${g}" goes down to the floor: she cannot do it on her way`); });
  short.lines.forEach((l, i) => { if (l.pocket) { if (!moves[POCKET]) wrong.push(`line ${i + 1}: the movement "${POCKET}" was not given`); else if (!moves[POCKET].approved) wrong.push(`line ${i + 1}: the movement "${POCKET}" has not been approved yet`); } });
  if (wrong.length) throw new Error(wrong.join("\n"));
  const takes = new Map(short.lines.flatMap((l, i) => l.pocket ? [[i, takeOut(moves[POCKET]!, body, lasts(l.text, lang) + (i === end ? 3 : 0), `${POCKET}_${i + 1}`)] as const] : []));
  const comes = !!short.lines[0]!.does?.includes("comes"), leaves = !!short.lines[end]!.does?.includes("leaves"); const low = (g?: string): boolean => !!g && !!moves[g] && isLow(moves[g], body), lows = short.lines.some((l) => low(gestureOf(l))); const learnt = new Map<string, number>(); { const e = new MotionEngine(body, gaits, seed); for (const l of short.lines) { const g = gestureOf(l); if (g && moves[g]) learnt.set(g, e.learn(moves[g]!).sec); } }

  // body: every line opens with a gesture of its mood; a longer line goes on with talking hands
  const script: Script = comes ? [] : [{ do: "face_viewer" }, lows ? { do: "idle", sec: 0.1 } : { do: "look_at_camera", keep: true }, { do: "idle", sec: 0.5 }]; let far = 0, needs = 0; const first: number[] = []; const acts: string[] = []; const sizes: Size[] = []; const into: Array<{ line: number; at: number }> = []; const used = new Map<string, number>();
  short.lines.forEach((l, i) => {
    const r: Rule = MOODS[l.mood]; const sec = lasts(l.text, lang) + 0.35 + (l.shows ? 0.5 : 0); const hello = i === 0 && /^(hi|hello|hey|pershendetje|tungjatjeta|ckemi)\b/.test(plain(l.text));
    const key = (a: Act): string => a === "react" ? `react:${r.feeling}` : a; const free = r.acts.map((a, k) => ({ a, n: (used.get(key(a)) ?? 0) + (key(a) === acts.at(-1) ? 10 : 0), k: k + hash01(seed + 31, i * 7 + k) * 0.9 })).sort((p, q) => p.n - q.n || p.k - q.k);
    const asked = gestureOf(l); if (i === 0 && comes) { // she says the first line on her way; the gesture comes at the end of the words
      const said = lasts(l.text, lang) + 0.12, after = ENTER + Math.max(0.3, said - 0.45), long = asked ? learnt.get(asked) ?? GESTURES[asked as GestureName].sec : 0; needs = Math.max(ENTER + said + GAP, asked ? after + long - 0.9 : 0); far = PACE * (needs - 0.7); first.push(0); acts.push(asked ? `comes+${asked}` : "comes"); sizes.push("walk");
      script.push({ do: "go", x: 0, z: 0, gait: "walk", ...(asked ? { with: (learnt.has(asked) ? { do: "play", move: asked, after } : { do: asked, after }) as NonNullable<Script[number]["with"]> } : {}) }); return;
    }
    const take = takes.get(i); const act: Act = take ? "play" : asked ? (learnt.has(asked) ? "play" : asked as Act) : l.shows ? "show" : hello ? "wave" : free[0]!.a; const id = take ? POCKET : act === "play" ? asked! : key(act); used.set(id, (used.get(id) ?? 0) + 1); acts.push(id); first.push(script.length);
    const near = COMPACT.has(id); const last = sizes.at(-1); sizes.push(low(asked) ? "wide" : near ? (last === "close" ? "mid" : "close") : last === "mid" ? "wide" : "mid"); // never the same size twice in a row
    const talk = (sec: number): Script[number] => ({ do: "talk", sec, energy: r.energy, ...(sizes.at(-1) === "close" || !near ? { near: true } : {}) });
    const d = act === "talk" || act === "play" ? undefined : GESTURES[(act === "react" ? REACTIONS[r.feeling]! : act) as GestureName]; if (take) { script.push({ do: "play", move: take.move.name }, { do: "idle", sec: 0.1 }); return; }
    if (low(asked)) { script.push({ do: "play", move: asked! }, { do: "face_viewer" }, { do: "idle", sec: 0.1 }); return; } // turns to the side by itself, and back to the viewer afterwards
    const least = act === "play" ? learnt.get(asked!)! : d ? d.in + d.out + 0.4 : 1; // the gesture needs time to come and go
    const whole = act === "talk" || act === "show" || sec < Math.max(3, least + 1); const open = whole ? Math.max(sec, least) : Math.max(least, Math.min(2.2, sec * 0.5));
    script.push(act === "talk" ? talk(open) : act === "play" ? { do: "play", move: asked! } : act === "react" ? { do: "react", feeling: r.feeling, sec: open } : ({ do: act, sec: open, ...(l.shows && (i === short.lines.length - 1 || short.lines[i + 1]!.shows) ? { keep: true } : {}) } as Script[number]));
    if (l.shows && (script.at(-1) as { keep?: boolean }).keep) script.push({ do: "idle", sec: open - 0.4 }); // a kept pose is reached and then simply goes on
    if (act === "play" && whole) script.push({ do: "idle", sec: 0.1 }); // its own length is fixed: a longer sentence goes on standing
    if (!whole) { script.push(talk(sec - open)); if (!near) { into.push({ line: i, at: script.length - 1 }); sizes.push("close"); } } // a wide gesture first, then closer for the words
  });
  script.push(leaves ? { do: "go", x: 0, z: 12, gait: "walk" } : { do: "idle", sec: 1.1 }); // what she holds stays up from line to line and to the last picture: `keep`
  const act = () => { const e = new MotionEngine(body, gaits, seed); for (const g of learnt.keys()) e.learn(moves[g]!); for (const q of takes.values()) e.learn(q.move); const r = e.perform(script, 0, "right", {}, "stop", comes ? far : leaves ? 0 : undefined); if (!r.ok) { const bad = r.report.find((o) => o.code) ?? r.report.find((o) => o.status !== "done"); throw new Error(`the body could not do it: ${JSON.stringify(bad)}`); } return r; };
  // gestures flow into each other, so a line can end sooner than its parts add up to: give the last part what the voice still needs
  // a thing is in the hand when the picture changes, so the arm goes up a moment before the words
  const lead = [...short.lines.map((l, i) => takes.get(i)?.lead ?? (l.shows ? 0.46 : 0.12)), 0.12];
  // and the picture changes before the arm goes down again
  const early = short.lines.map((l, i) => takes.has(i) ? takes.get(i)!.lead - 0.1 : i && short.lines[i - 1]!.shows && !l.shows ? 0.28 : 0.08);
  let all = act(); const part = (k: number): Outcome => all.report.find((o) => o.index === k && !o.over)!; const from = (i: number): number => part(first[i]!).from! + (i === 0 && comes ? ENTER : 0);
  if (comes) for (let k = 0; k < 8; k++) { const off = needs - part(0).to!; if (Math.abs(off) < 0.04) break; far += off * PACE; all = act(); } // as far away as the words and the gesture take
  for (let k = 0; k < 6; k++) {
    let short_ = false;
    short.lines.forEach((l, i) => { const next = first[i + 1] ?? script.length - 1; const lack = from(i) + lead[i]! + lasts(l.text, lang) + GAP + (early[i + 1] ?? 0.08) - 0.08 - lead[i + 1]! - part(next).from!; if (lack > 0.005) { const g = script[next - 1] as { do: string; sec: number }; if (g.do === "go") far += lack * PACE; else g.sec += lack + 0.02; short_ = true; } });
    if (!short_) break; all = act();
  }

  // the film starts when she already stands turned to the viewer
  const cut = Math.round((comes ? ENTER : takes.has(0) ? part(first[0]!).from! + 0.05 : short.lines[0]!.shows ? part(first[0]!).from! + 0.36 : part(2).from! + 0.2) * 60); const t0 = cut / 60; const gone = leaves ? part(script.length - 1).from! : 0; const frames = all.frames.slice(cut, leaves ? Math.round((gone + LEAVE) * 60) : takes.has(end) ? Math.round((from(end) + lead[end]! + lasts(short.lines[end]!.text, lang) + 1.1) * 60) : undefined).map((f, i) => ({ ...f, t: i / 60 })); const sec = frames.length / 60;
  const starts = first.map((_, i) => from(i) - t0 + lead[i]!);
  const face: FaceScript = { feel: [{ t: -1, is: MOODS[short.lines[0]!.mood].feeling }, ...short.lines.slice(1).map((l, i) => ({ t: starts[i + 1]! - (l.pocket ? 0.3 : Math.max(0.12, early[i + 1]!)), is: MOODS[l.mood].feeling, sec: 0.22 }))], say: short.lines.map((l, i) => ({ t: starts[i]!, text: l.text, rate: LIMITS.rate, loud: MOODS[l.mood].loud, lang })),
    look: short.lines.flatMap((l, i) => { const g = gestureOf(l); const m = l.pocket ? moves[POCKET]!.glance : g && i + Number(!comes) ? moves[g]?.glance : undefined; return m ? m.map((q) => ({ ...q, t: part(first[i]!).from! - t0 + q.t })) : l.shows ? [{ t: starts[i]! + 0.45, sec: 0.55, to: -1 as const }] : []; }) }; // a glance at what she shows, then back to the viewer

  const captions = short.lines.flatMap((l, i) => cuesOf(l.text, starts[i]!, lang));

  // one shot per line, two when a long line opens with a wide gesture; the last one goes on to the end
  const shots: Shot[] = []; const shot = (from: number, line: number): void => { if (shots.length) shots.at(-1)!.to = from; shots.push({ from, to: sec, size: sizes[shots.length]!, line }); };
  short.lines.forEach((_, i) => { shot(i ? starts[i]! - early[i]! : 0, i); const c = into.find((q) => q.line === i); if (c) shot(part(c.at).from! - t0 + 0.4, i); }); if (leaves) { sizes.push("walk"); shot(gone - t0 - 0.05, end); }
  const things = short.lines.flatMap((l, i) => l.shows ? [{ is: l.shows, ...(l.pocket ? { pocket: true as const } : {}), from: takes.has(i) ? part(first[i]!).from! - t0 + takes.get(i)!.held : shots.find((q) => q.line === i)!.from, to: shots.findLast((q) => q.line === i)!.to }] : []);
  return { sec, frames: withFace(frames, face, seed), captions, shots, acts, starts, place: short.place ?? "room", things, report: all.report };
}
