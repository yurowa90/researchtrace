// Native drawing premises only: these do not prove private witness grouping.
import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { chromium } from "playwright";
let browser;
before(async () => {
  browser = await chromium.launch({ headless: true });
});
after(async () => {
  await browser?.close();
});
const scenes = [
  {
    name: "tall18",
    rects: [[80, 64, 1, 18]],
    rows: Array.from({ length: 18 }, (_, i) => ({ x: 80, y: 64 + i, w: 1, h: 1 })),
  },
  {
    name: "gap",
    rects: [
      [80, 64, 1, 1],
      [80, 66, 1, 1],
    ],
    rows: [
      { x: 80, y: 64, w: 1, h: 1 },
      { x: 80, y: 66, w: 1, h: 1 },
    ],
  },
  {
    name: "widthStep",
    rects: [
      [80, 64, 1, 1],
      [80, 65, 2, 1],
    ],
    rows: [
      { x: 80, y: 64, w: 1, h: 1 },
      { x: 80, y: 65, w: 2, h: 1 },
    ],
  },
  {
    name: "intervening",
    rects: [
      [80, 64, 1, 2],
      [90, 64, 1, 2],
    ],
    rows: [
      { x: 80, y: 64, w: 1, h: 1 },
      { x: 90, y: 64, w: 1, h: 1 },
      { x: 80, y: 65, w: 1, h: 1 },
      { x: 90, y: 65, w: 1, h: 1 },
    ],
  },
];
for (const scene of scenes)
  test(`P11 ${scene.name} fixed clip is realized by native strokeText`, async () => {
    const page = await browser.newPage();
    try {
      const result = await page.evaluate(({ rects }) => {
        const W = 512,
          H = 192;
        const make = (clipped) => {
          const c = document.createElement("canvas");
          c.width = W;
          c.height = H;
          const g = c.getContext("2d", { willReadFrequently: true });
          g.font = "96px monospace";
          g.lineWidth = 192;
          g.lineJoin = "round";
          g.strokeStyle = "#000";
          if (clipped) {
            const p = new Path2D();
            for (const r of rects) p.rect(...r);
            g.clip(p);
          }
          g.strokeText("M", 64, 128);
          return { c, g };
        };
        const unclip = make(false),
          clip = make(true);
        try {
          const u = unclip.g.getImageData(0, 0, W, H).data,
            d = clip.g.getImageData(0, 0, W, H).data;
          let outside = 0,
            inside = 0,
            nonopaque = 0,
            missingUnclipped = 0;
          const rows = [];
          for (let y = 0; y < H; y++) {
            let start = -1;
            for (let x = 0; x <= W; x++) {
              const visible = x < W && d[(y * W + x) * 4 + 3] > 0;
              if (visible && start < 0) start = x;
              if (!visible && start >= 0) {
                rows.push({ x: start, y, w: x - start, h: 1 });
                start = -1;
              }
              if (x === W) continue;
              const expected = rects.some(
                ([rx, ry, rw, rh]) => x >= rx && x < rx + rw && y >= ry && y < ry + rh,
              );
              const alpha = d[(y * W + x) * 4 + 3];
              if (expected) {
                inside++;
                if (alpha !== 255) nonopaque++;
                if (u[(y * W + x) * 4 + 3] !== 255) missingUnclipped++;
              } else if (alpha !== 0) outside++;
            }
          }
          return { rows, outside, inside, nonopaque, missingUnclipped, native: true };
        } finally {
          clip.c.width = clip.c.height = unclip.c.width = unclip.c.height = 0;
        }
      }, scene);
      assert.equal(result.native, true);
      assert.equal(result.outside, 0, "no painted pixels outside fixed clip union");
      assert.equal(result.nonopaque, 0, "SETUP: every expected clip pixel really opaque");
      assert.equal(
        result.missingUnclipped,
        0,
        "SETUP: independent unclipped native stroke covers each clip pixel",
      );
      assert.deepEqual(
        result.rows,
        scene.rows,
        "exact physical native row masks, no search or candidate adjustment",
      );
      assert.ok(result.inside > 0);
    } finally {
      await page.close();
    }
  });
