/**
 * The face layer (draft). Feelings and speech in, erkasa.humanoid/1 face channels out (FACS action units, jaw, visemes).
 * Independent of the body: its frames are merged over the body's, so a character can walk, carry and smile at once.
 * Speech is timed from the text until a recorded voice brings real timings (`units` can then be given directly).
 */
import { clamp, hash01, lerp, smooth } from "./math.ts";

export type Feeling = "neutral" | "happy" | "sad" | "surprised" | "angry" | "afraid" | "curious" | "confused" | "worried" | "proud";
/** Action units of each feeling at full strength. */
export const FEELINGS: Record<Feeling, Record<string, number>> = {
  neutral: {},
  happy: { au06: 0.9, au12: 1 },
  sad: { au01: 1, au04: 0.4, au15: 1, au17: 0.4 },
  surprised: { au01: 0.7, au02: 1, au05: 1, au26: 0.8 },
  angry: { au04: 1, au07: 0.8, au23: 0.8 },
  // One brow and one corner of the mouth have no action unit of their own in the contract: extension channels.
  curious: { x_brow_one: 1, au12: 0.2 },
  confused: { x_mouth_side: 1, x_brow_one: 0.4, au04: 0.3 },
  worried: { au01: 1, au04: 0.5, au24: 1 },
  proud: { au12: 1, au07: 1 },
  afraid: { au01: 1, au02: 0.8, au04: 0.6, au05: 0.9, au20: 0.8 },
};
export type Viseme = "sil" | "pp" | "ff" | "th" | "dd" | "kk" | "ch" | "ss" | "nn" | "rr" | "aa" | "e" | "ih" | "oh" | "ou";
export interface Unit { t: number; sec: number; v: Viseme }
/** How the letters are read. English drops a final e; Albanian says every letter. */
export type Lang = "en" | "sq";
export interface FaceScript {
  feel: Array<{ t: number; is: Feeling; amount?: number; /** How long the change takes. */ sec?: number }>;
  /** A glance: 1 = the way the body would face from the side, -1 = the other way. */
  look?: Array<{ t: number; sec: number; to: 1 | -1 }>;
  say?: Array<{ t: number; text: string; /** Speed: 1 = calm speech. */ rate?: number; /** How far the mouth opens: 1 = loud, 0.6 = talking to someone close. */ loud?: number; lang?: Lang; units?: Unit[] }>;
}
const JAW: Record<Viseme, number> = { sil: 0, pp: 0, ff: 0.1, th: 0.2, dd: 0.25, kk: 0.3, ch: 0.25, ss: 0.12, nn: 0.2, rr: 0.3, aa: 1, e: 0.55, ih: 0.4, oh: 0.7, ou: 0.4 };
const PAIRS: Record<string, Viseme> = { th: "th", ch: "ch", sh: "ch", oo: "ou", ou: "ou", ee: "ih", ea: "ih", ow: "oh", ck: "kk", ai: "e", ay: "e", ey: "e", oa: "oh", au: "oh" };
const ONE: Record<string, Viseme> = { a: "aa", e: "e", i: "ih", y: "ih", o: "oh", u: "ou", w: "ou", p: "pp", b: "pp", m: "pp", f: "ff", v: "ff", t: "dd", d: "dd", l: "dd", n: "nn", k: "kk", g: "kk", c: "kk", q: "kk", x: "ss", s: "ss", z: "ss", j: "ch", r: "rr", h: "e" };
const SQ: Record<string, Viseme> = { ...PAIRS, dh: "th", gj: "ch", nj: "nn", ll: "dd", rr: "rr", xh: "ch", zh: "ch" };
for (const k of ["ck", "ee", "oo", "ou", "ow", "ea", "ai", "ay", "ey", "oa", "au", "ch"]) delete SQ[k];
/** A rough reading of the spelling: good enough to move a mouth, not a pronunciation. */
export function visemesOf(text: string, t0 = 0, rate = 1, lang: Lang = "en"): Unit[] {
  const out: Unit[] = []; let t = t0; const s = text.toLowerCase(); const push = (v: Viseme, sec: number): void => { out.push({ t, sec: sec / rate, v }); t += sec / rate; };
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!; const two = (lang === "sq" ? SQ : PAIRS)[c + (s[i + 1] ?? "")];
    if (two) { push(two, "aeiou".includes(c) ? 0.14 : 0.08); i++; continue; }
    const v = ONE[c] ?? (c === "ë" ? "e" : c === "ç" ? "ch" : undefined); const last = !/[a-zëç']/.test(s[i + 1] ?? " ");
    if (v) { if (lang === "en" && c === "e" && last && /[a-z]/.test(s[i - 1] ?? "") && s.slice(0, i).match(/[aeiouy][^aeiouy\s]+$/)) continue; push(v, "aeiouyë".includes(c) ? (last ? 0.16 : 0.12) : v === "pp" ? 0.085 : 0.06); }
    else if (/[0-9]/.test(c)) { push("e", 0.16); push("nn", 0.1); } // a digit is a word of its own
    else if (/[.!?]/.test(c)) push("sil", 0.35); else if (c === ",") push("sil", 0.2); else if (c === " ") push("sil", 0.025);
  }
  push("sil", 0.1); return out;
}

export function face(script: FaceScript, frames: number, seed = 1, step = 1 / 60): Array<Record<string, number>> {
  const cues = [...script.feel].sort((a, b) => a.t - b.t); const units = (script.say ?? []).flatMap((l) => (l.units ?? visemesOf(l.text, l.t, l.rate ?? 1, l.lang)).map((u) => ({ ...u, loud: l.loud ?? 1 })));
  const out: Array<Record<string, number>> = [];
  for (let n = 0; n < frames; n++) {
    const t = n * step; let au: Record<string, number> = {};
    for (const c of cues) { if (t < c.t) break; const k = smooth((t - c.t) / (c.sec ?? 0.28)); const to = FEELINGS[c.is]; const next: Record<string, number> = {}; for (const a of new Set([...Object.keys(au), ...Object.keys(to)])) { const v = lerp(au[a] ?? 0, (to[a] ?? 0) * (c.amount ?? 1), k); if (v > 1e-4) next[a] = v; } au = next; }
    // visemes: each one grows a little before its time and gives way to the next (coarticulation)
    const vis: Record<string, number> = {}; let jaw = 0, talk = 0;
    for (const u of units) { const w = clamp((t - u.t + 0.04) / 0.05) * clamp((u.t + u.sec + 0.015 - t) / 0.05); if (w <= 0) continue; const k = `viseme_${u.v}`; vis[k] = Math.max(vis[k] ?? 0, w); jaw = Math.max(jaw, w * JAW[u.v] * u.loud); if (u.v !== "sil") talk = Math.max(talk, w); }
    if (talk > 0 && au.au26) au.au26 *= 1 - talk; // speech owns the jaw
    const live = 0.04 * (hash01(seed, Math.floor(t * 0.7)) - 0.5); // brows are never perfectly still
    let look = 0; for (const l of script.look ?? []) look += l.to * smooth((t - l.t) / 0.12) * (1 - smooth((t - l.t - l.sec) / 0.12));
    out.push({ ...au, ...(look ? { x_look: clamp(look, -1, 1) } : {}), ...(au.au02 ? { au02: clamp(au.au02 + live) } : {}), ...vis, jaw_open: clamp(Math.max(jaw, (au.au26 ?? 0) * 0.6)) });
  }
  return out;
}
/** Lays the face over a body's frames. */
export const withFace = <F extends { channels: Record<string, number> }>(body: F[], script: FaceScript, seed = 1): F[] => { const f = face(script, body.length, seed); return body.map((b, i) => ({ ...b, channels: { ...b.channels, ...f[i]! } })); };
