/**
 * Draws a tale (src/contact/tell.ts) as one upright film: every shot with its own nearness, the words below. A trial picture
 * with the plain set of action-picture.ts; the real worlds come from the world engine.
 */
import { contact, type Body, type Look } from "../src/index.ts"; import { stagePicture, type Picture } from "./action-picture.ts";

type G = any; // eslint-disable-line @typescript-eslint/no-explicit-any -- a canvas context
export interface Player { body: Body; look: Look & { leg: number; hips: number }; draw: Picture["body"] }
export interface StoryPicture { frames: number; shots: contact.Shot[]; captions: contact.TaleCaption[]; paint: (g: G, i: number) => void }
/** The look of the captions of the studio (stager/src/captions.ts). */
const TEXT = { size: 60, weight: 800, family: "Montserrat", colour: "#FBF6EC", stroke: "#0C1529", width: 10, baseline: 1600, row: 74 } as const;

export function storyPicture(t: contact.Tale, cast: Readonly<Record<string, Player>>, o: { W: number; H: number; canvas: Picture["canvas"]; seed?: number }): StoryPicture {
  const { W, H } = o, seed = o.seed ?? 1; const plans = t.scenes.map((s) => contact.plan(s.action.program, s.action.world, cast[s.who]!.body, { around: s.action.around, stands: s.action.stands, seed })); const { shots, frames } = contact.cut(t, plans); const captions = contact.captions(t, shots);
  const acts = t.scenes.map((s, k) => contact.act(plans[k]!, cast[s.who]!.body, cast[s.who]!.look, { seed: seed + k, mood: s.action.mood, feel: contact.feelings(t, shots, k, plans[k]!.solved.frames) }));
  // scenes in one place share its wall: it begins left of everything that ever stands there, and hangs where nothing tall will stand
  const zero = (s: contact.Told): number => s.action.set.find((d) => d.item.fixed)?.at[0] ?? 0, ids = (s: contact.Told): string[] => s.action.set.filter((d) => d.item.fixed).map((d) => d.item.id); const room: number[] = []; t.scenes.forEach((s, k) => { const before = t.scenes[k - 1]; room.push(before && ids(before).every((id) => ids(s).includes(id)) ? room[k - 1]! : k); });
  const places = t.scenes.map((s, k) => { const all = t.scenes[room.lastIndexOf(room[k]!)]!, by = zero(s) - zero(all); return { from: Math.min(...all.action.set.flatMap((d) => d.item.parts.flatMap((p) => p.points.map((q) => d.at[0] + q[0]! / contact.LEG)))) - 3 + by, set: all.action.set.map((d) => ({ ...d, at: [d.at[0] + by, d.at[1]] as const })) as unknown as contact.Drawn[] }; });
  const made = new Map<number, (g: G, i: number) => void>(); const shot = (k: number): ((g: G, i: number) => void) => { const had = made.get(k); if (had) return had; made.clear(); /* one shot at a time: the sets are large */
    const s = shots[k]!, scene = t.scenes[s.scene]!, fr = acts[s.scene]!, pl = plans[s.scene]!, view = contact.camera(s, scene, pl, fr, cast[scene.who]!.body, W, H); const K = view[0]!.K, mid = view.reduce((a, v) => a + v.y, 0) / view.length, extra = Math.ceil(Math.max(...view.map((v) => Math.abs(v.y - mid))) * K) + 2, tall = H + 2 * extra; const cam = Array.from({ length: fr.length }, (_, f) => view[Math.max(0, Math.min(view.length - 1, f - s.src))]!.x);
    const pic = stagePicture(scene.action, pl, fr, { W, H: tall, K, floor: Math.round(tall / 2 + mid * K), cam, place: places[s.scene]!, canvas: o.canvas, body: cast[scene.who]!.draw }); const buf = o.canvas(W, tall), b = buf.getContext("2d"); const paint = (g: G, i: number): void => { const n = i - s.from; pic.paint(b, s.src + n); g.drawImage(buf as never, 0, Math.round(-extra + (view[n]!.y - mid) * K)); }; made.set(k, paint); return paint; };
  const words = (g: G, i: number): void => { const c = captions.find((q) => i >= q.from && i < q.to); if (!c) return; g.save(); g.font = `${TEXT.weight} ${TEXT.size}px ${TEXT.family}`; g.textAlign = "center"; g.textBaseline = "alphabetic"; g.lineJoin = "round"; c.rows.forEach((r, k) => { const y = TEXT.baseline * (H / 1920) - (c.rows.length - 1 - k) * TEXT.row; g.strokeStyle = TEXT.stroke; g.lineWidth = TEXT.width; g.strokeText(r, W / 2, y); g.fillStyle = TEXT.colour; g.fillText(r, W / 2, y); }); g.restore(); };
  return { frames, shots, captions, paint: (g, i) => { const k = shots.findIndex((s) => i >= s.from && i < s.to); shot(k)(g, i); words(g, i); } };
}
