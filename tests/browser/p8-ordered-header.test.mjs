import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { createServer } from "vite";
import { orderedHeaderCandidate } from "../../scripts/p8-ordered-header-candidate.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
test("mixed header replay preserves all channels, final frame, and strict stroke-only default", async () => {
  const cacheDir = await mkdtemp(resolve(root, "work/header-mixed-"));
  let server, browser;
  try {
    server = await createServer({
      configFile: false,
      envDir: false,
      root,
      cacheDir,
      plugins: [orderedHeaderCandidate({ root, enabled: true })],
      optimizeDeps: { noDiscovery: true },
      server: {
        host: "127.0.0.1",
        port: 0,
        hmr: false,
        fs: { deny: ["**/.env*", "**/work/**", "**/.git/**"] },
      },
      logLevel: "error",
    });
    await server.listen();
    const origin = server.resolvedUrls.local[0];
    browser = await chromium.launch({ headless: true });
    const page = await browser.newPage(),
      errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.route("**/*", (route) => {
      const u = new URL(route.request().url());
      if (u.origin !== new URL(origin).origin) {
        errors.push("external");
        return route.abort();
      }
      if (u.pathname === "/")
        return route.fulfill({
          contentType: "text/html",
          body: "<!doctype html><title>synthetic</title>",
        });
      return route.continue();
    });
    await page.goto(origin);
    const edges = await page.evaluate(async () => {
      const { dashedCellEdge } = await import("/scripts/p8-local-dashed-edge.ts");
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 48;
      const c = canvas.getContext("2d");
      c.scale(3, 3);
      c.lineCap = "round";
      c.setLineDash([1, 2]);
      c.lineDashOffset = 1;
      c.lineWidth = 1 / 3;
      c.beginPath();
      c.moveTo(2, 8);
      c.lineTo(12, 8);
      c.stroke();
      const m = c.getTransform();
      const check = (h) =>
        dashedCellEdge(
          {
            nativeLineWidth: c.lineWidth,
            nativeTransform: [m.a, m.b, m.c, m.d, m.e, m.f],
            dash: c.getLineDash(),
            dashOffset: c.lineDashOffset,
            lineCap: c.lineCap,
          },
          [{ x0: 2 / 16, x1: 12 / 16, y0: 0.5, y1: 0.5 }],
          [[0, 0, 1, h]],
          () => {},
        );
      const edge = check(0.5),
        crossing = check(0.51);
      const ink = c.getImageData(0, 0, 48, 48).data.some((v, i) => i % 4 === 3 && v > 0);
      c.lineWidth = 0.334;
      return [ink, edge, crossing, check(0.5)];
    });
    assert.deepEqual(edges, [true, true, false, false]);
    const result = await page.evaluate(async () => {
      const P = await import("/lib/trace/record-extract/page-support.ts");
      const owner = P.createPageSupportOwner(document);
      const run = (mode) => {
        const width = 40,
          height = 32,
          area = width * height;
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const c = canvas.getContext("2d", { willReadFrequently: true });
        c.direction = "ltr";
        c.fillStyle = "#ffffff";
        c.fillRect(0, 0, width, height);
        const lease = P.createPageCapture({ owner, width, height });
        const path = new Path2D(),
          back = new Path2D(),
          edge = new Path2D();
        path.moveTo(1, 1);
        path.lineTo(38, 30);
        back.rect(4.2, 4.2, 26, 15);
        edge.rect(1, 1, 37, 29);
        const plan = [
          ["stroke", [path]],
          ["fill", [back]],
          ["fillText", ["X", 18, 12]],
          ["stroke", [edge]],
        ];
        let obs,
          stage = "start";
        try {
          for (const [id, [method, args]] of plan.entries()) {
            c.fillStyle = id === 1 ? "#ffffff" : "#242424";
            if (mode === "alpha" && id === 1) c.globalAlpha = 0.5;
            if (mode === "image-like" && id === 1) {
              args.splice(0, args.length, 1, 1, 2, 2);
            }
            const op = mode === "image-like" && id === 1 ? "fillRect" : method;
            const token = lease.captureFrom({ id, method: op, args }, c).paint;
            stage = "member" + id;
            if (id === 0)
              obs = P.beginCapturedGroupObservation({
                owner,
                firstPaint: token,
                context: c,
                memberIds: [0, 1, 2, 3],
                ...(mode === "default" ? {} : { orderedReplay: true }),
                finalReference: mode !== "no-final",
                ranges: Array.from({ length: height }, (_, i) => [width * i, width]),
                limits: {
                  visits: 100000,
                  peakBytes: 24 * area + 32 * height + 4 * 256 + 4096,
                  readBytes: 16 * area - (mode === "budget" ? 1 : 0),
                },
              });
            else obs.append(token);
            if (!(mode === "skip" && id === 1)) c[op](...args);
          }
          if (mode === "blue") {
            const frame = c.getImageData(2, 20, 1, 1);
            frame.data[2]--;
            c.putImageData(frame, 2, 20);
          }
          stage = "finish";
          const receipt = obs.finish();
          if (!receipt.rgbaEqual || receipt.memberCount !== 4 || receipt.observedPixels !== area)
            return "invalid";
          if (mode === "late") c.fillRect(2, 20, 2, 2);
          stage = "verify";
          obs.verifyFinal();
          return "verified";
        } catch {
          return stage;
        } finally {
          obs?.dispose();
          lease.dispose();
          canvas.width = canvas.height = 0;
        }
      };
      return Object.fromEntries(
        [
          "default",
          "equal",
          "skip",
          "blue",
          "late",
          "alpha",
          "budget",
          "no-final",
          "image-like",
        ].map((m) => [m, run(m)]),
      );
    });
    assert.deepEqual(errors, []);
    assert.deepEqual(result, {
      default: "member1",
      equal: "verified",
      skip: "finish",
      blue: "finish",
      late: "verify",
      alpha: "member1",
      budget: "member0",
      "no-final": "member0",
      "image-like": "member1",
    });
  } finally {
    await browser?.close();
    await server?.close();
    await rm(cacheDir, { recursive: true, force: true });
  }
});
