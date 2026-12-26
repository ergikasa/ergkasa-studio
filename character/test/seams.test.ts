import { createCanvas } from "@napi-rs/canvas";
import { describe, expect, it } from "vitest";
import { drawCharacter, evaluate, TRIANGLE_GROW_PX } from "../src/runtime/index.js";
import { grownTriangle } from "../src/runtime/draw.js";
import { loadEdited, must } from "./helpers.js";

type P = readonly [number, number];
/** Distance of p from the line through a and b. */
const off = (p: P, a: P, b: P): number =>
  Math.abs((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) /
  Math.hypot(b[0] - a[0], b[1] - a[1]);

describe("triangles of a texture", () => {
  it("every edge moves outwards by the same distance, whichever way round the corners are given", () => {
    const T: Array<[P, P, P]> = [
      [
        [0, 0],
        [19, 0],
        [0, 19],
      ],
      [
        [0, 0],
        [0, 19],
        [19, 0],
      ],
      [
        [3, 4],
        [60, 9],
        [20, 31],
      ],
    ];
    for (const [a, b, c] of T) {
      const [ga, gb, gc] = grownTriangle(a, b, c, TRIANGLE_GROW_PX);
      expect(off(ga, a, b)).toBeCloseTo(TRIANGLE_GROW_PX, 9);
      expect(off(gb, a, b)).toBeCloseTo(TRIANGLE_GROW_PX, 9);
      expect(off(gc, b, c)).toBeCloseTo(TRIANGLE_GROW_PX, 9);
      expect(off(gc, c, a)).toBeCloseTo(TRIANGLE_GROW_PX, 9);
      const area = (p: P, q: P, r: P): number =>
        Math.abs((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])) / 2;
      expect(area(ga, gb, gc)).toBeGreaterThan(area(a, b, c));
    }
  });

  it("the corner of a sliver does not run away", () => {
    const [a] = grownTriangle([0, 0], [100, 0.2], [100, 0], 0.6);
    expect(Math.hypot(a[0], a[1])).toBeLessThan(10);
  });

  it("a smooth colour stays smooth: no line between two triangles, at any size or turn", async () => {
    const step = 24;
    const n = 9;
    const at = (x: number, y: number): [number, number] => [x * step - 96, y * step - 300];
    const vertices: Array<[number, number]> = [];
    const triangles: Array<[number, number, number]> = [];
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) vertices.push(at(x, y));
    for (let y = 0; y < n - 1; y++)
      for (let x = 0; x < n - 1; x++) {
        const i = y * n + x;
        triangles.push([i, i + 1, i + n], [i + 1, i + n + 1, i + n]);
      }
    const flat = createCanvas(200, 200);
    const f = flat.getContext("2d");
    f.fillStyle = "#118899";
    f.fillRect(0, 0, 200, 200);
    const c = await loadEdited((s) => {
      s.textures = [
        ...s.textures,
        { path: "textures/flat.png", bytes: flat.toBuffer("image/png"), media: "image/png" },
      ];
      s.parts = [
        ...s.parts,
        {
          path: "parts/flat.json",
          parts: [
            {
              id: "flat",
              kind: "texture",
              z: 1000,
              opacity: 1,
              vertices,
              binding: { kind: "rigid", bone: "spine" },
              morphs: [],
              images: { medium: "textures/flat.png" },
              uv: vertices.map(([x, y]) => [x + 100, y + 304]),
              triangles,
            },
          ],
        },
      ];
    });
    for (const [scale, bend] of [
      [0.83, 0],
      [1, 5],
      [1.9, -7],
      [2.6, 11],
    ] as const) {
      const cv = createCanvas(700, 900);
      const g = cv.getContext("2d");
      g.fillStyle = "#ffffff";
      g.fillRect(0, 0, 700, 900);
      const ev = evaluate(c, { channels: { spine_bend: bend } });
      drawCharacter(c, g, ev, { x: 350, y: 880, scale });
      const item = must(ev.layers[0]).items.find((i) => i.kind === "part" && i.part.id === "flat");
      if (item?.kind !== "part") throw new Error("the part is not drawn");
      const px = g.getImageData(0, 0, 700, 900).data;
      let worst = 0;
      const p = (k: number): [number, number] => [
        350 + (item.points[k * 2] as number) * scale,
        880 + (item.points[k * 2 + 1] as number) * scale,
      ];
      const [o, u, v] = [p(0), p(n - 1), p(n * (n - 1))];
      for (let a = 0.05; a < 0.95; a += 0.004)
        for (let b = 0.05; b < 0.95; b += 0.004) {
          const x = Math.floor(o[0] + (u[0] - o[0]) * a + (v[0] - o[0]) * b);
          const y = Math.floor(o[1] + (u[1] - o[1]) * a + (v[1] - o[1]) * b);
          if (x < 0 || y < 0 || x >= 700 || y >= 900) continue;
          const i = (y * 700 + x) * 4;
          [0x11, 0x88, 0x99].forEach((want, k) => {
            worst = Math.max(worst, Math.abs((px[i + k] as number) - want));
          });
        }
      expect(worst, `scale ${scale}, bend ${bend}`).toBeLessThanOrEqual(3);
    }
  });
});
