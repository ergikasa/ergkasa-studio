export const D = Math.PI / 180;
export const clamp = (v: number, a = 0, b = 1): number => Math.min(b, Math.max(a, v));
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const smooth = (t: number): number => { const u = clamp(t); return u * u * u * (u * (6 * u - 15) + 10); };
export const span = (t: number, a: number, b: number): number => smooth((t - a) / (b - a));
/** Eased key poses: [time, value][]. */
export const keys = (k: ReadonlyArray<readonly [number, number]>, t: number): number => {
  if (t <= k[0]![0]) return k[0]![1];
  for (let i = 1; i < k.length; i++) if (t <= k[i]![0]) return lerp(k[i - 1]![1], k[i]![1], smooth((t - k[i - 1]![0]) / (k[i]![0] - k[i - 1]![0])));
  return k[k.length - 1]![1];
};
/** Deterministic hash in [0,1). */
export const hash01 = (seed: number, n: number): number => { let h = Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(n + 1, 0xc2b2ae35); h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d); h = Math.imul(h ^ (h >>> 12), 0x297a2d39); return ((h ^ (h >>> 15)) >>> 0) / 4294967296; };
/** Slow, never repeating drift in about [-1,1]. */
export const drift = (seed: number, id: number, t: number): number => { const n = Math.floor(t); const v = (i: number): number => hash01(seed + id * 7919, i) * 2 - 1; return lerp(v(n), v(n + 1), smooth(t - n)); };
/** Periodic Catmull-Rom (non-uniform) through [phase, value] keys on [0,1). */
export const cyclic = (k: ReadonlyArray<readonly [number, number]>): ((p: number) => number) => {
  const n = k.length; const P = (i: number): [number, number] => { const m = ((i % n) + n) % n; return [k[m]![0] + Math.floor(i / n), k[m]![1]]; };
  const slope = (i: number): number => { const a = P(i - 1), c = P(i + 1); return (c[1] - a[1]) / (c[0] - a[0]); };
  return (p) => { let q = p - Math.floor(p); if (q < k[0]![0]) q += 1; let i = n - 1; while (i > 0 && P(i)[0] > q) i--; const a = P(i), b = P(i + 1), h = b[0] - a[0], u = (q - a[0]) / h; const u2 = u * u, u3 = u2 * u; return a[1] * (2 * u3 - 3 * u2 + 1) + slope(i) * h * (u3 - 2 * u2 + u) + b[1] * (3 * u2 - 2 * u3) + slope(i + 1) * h * (u3 - u2); };
};
