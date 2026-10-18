import { syntheticFontRealm } from "./fixtures/record-extract/synthetic-font-face.mjs";
// Closed-reader protocol pretests. All text is from the public synthetic corpus.
// The fake PDF protocol supplies legacy operation bboxes, never observed-ink proof.
// Real native ink, session completeness, mode-2 empty glyphs, and font provenance
// require the separate pinned-PDF.js browser tests. No registration seam is used.
import test from "node:test";
import assert from "node:assert/strict";
import * as observed from "../lib/trace/record-extract/observed-read.ts";
import { parseRecord } from "../lib/trace/record-extract/parse.ts";
import { extractionDiagnosticsSchema } from "../lib/trace/record-extract/diagnostics.ts";
import { recordFixture, CANARIES } from "./fixtures/record-extract/corpus.mjs";

const { createObservedRecordReader, requireObservedInk, assertObservedPageSet } = observed;
const LEAK = "SYNTHETIC_READER_ERROR_CONTENT_MUST_NOT_ESCAPE";
const OPS = Object.freeze({
  dependency: 1,
  setLineWidth: 2,
  setLineCap: 3,
  setLineJoin: 4,
  setMiterLimit: 5,
  setDash: 6,
  setGState: 9,
  save: 10,
  restore: 11,
  transform: 12,
  stroke: 20,
  fill: 22,
  endPath: 28,
  clip: 29,
  eoClip: 30,
  beginText: 31,
  endText: 32,
  setCharSpacing: 33,
  setWordSpacing: 34,
  setHScale: 35,
  setLeading: 36,
  setFont: 37,
  setTextRenderingMode: 38,
  setTextRise: 39,
  moveText: 40,
  setLeadingMoveText: 41,
  setTextMatrix: 42,
  nextLine: 43,
  showText: 44,
  showSpacedText: 45,
  paintImageXObject: 85,
  paintInlineImageXObject: 86,
  constructPath: 91,
});
const runtime = {
  OPS,
  Util: {
    transform(a, b) {
      return [
        a[0] * b[0] + a[2] * b[1],
        a[1] * b[0] + a[3] * b[1],
        a[0] * b[2] + a[2] * b[3],
        a[1] * b[2] + a[3] * b[3],
        a[0] * b[4] + a[2] * b[5] + a[4],
        a[1] * b[4] + a[3] * b[5] + a[5],
      ];
    },
  },
};
function deferred() {
  let resolve, reject;
  const promise = new Promise((a, b) => {
    resolve = a;
    reject = b;
  });
  return { promise, resolve, reject };
}
function safeError(error) {
  assert.ok(error instanceof Error);
  assert.ok(!String(error).includes(LEAK));
  assert.ok(!String(error.stack ?? "").includes(LEAK));
  assert.ok(!JSON.stringify(error).includes(LEAK));
  assert.equal(error.cause, undefined, "underlying errors may contain document text");
  return true;
}
function assertDisposedCanvases(h) {
  for (const canvas of h.canvases) {
    assert.ok(canvas.width <= 1 && canvas.height <= 1, "offscreen bitmap is released");
  }
}
function cleanData(value) {
  if (Array.isArray(value)) return value.map(cleanData);
  if (!value || typeof value !== "object") return value;
  // Compatibility oracle compares semantic DTOs, not float round trips or IDs.
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => !["sourceRef", "sourceRefs", "id"].includes(key))
      .map(([key, entry]) => [key, cleanData(entry)]),
  );
}
class FaceSet extends Set {
  status = "loaded";
  check() {
    return true;
  }
  load() {
    return Promise.resolve([...this]);
  }
  get ready() {
    return Promise.resolve(this);
  }
}

function harness(options = {}) {
  const fixture = recordFixture(options.curriculum ?? 2022);
  fixture.context.layoutVersion = options.profile ?? "TRACE-auto-2";
  const events = [],
    canvases = [],
    renderCalls = [],
    stages = new Map();
  const counters = {
    getPage: 0,
    operators: 0,
    text: 0,
    viewport: 0,
    render: 0,
    cancel: 0,
    settled: 0,
    font: 0,
    proof: 0,
    pdfDestroy: 0,
    errorMessageReads: 0,
  };
  function mark(name) {
    events.push(name);
    stages.get(name)?.resolve();
  }
  function reached(name) {
    if (events.includes(name)) return Promise.resolve();
    if (!stages.has(name)) stages.set(name, deferred());
    return stages.get(name).promise;
  }
  const ownerDocument = {
    defaultView: syntheticFontRealm().view,
    createElement(tag) {
      assert.equal(tag, "canvas");
      const canvas = { width: 300, height: 150, ownerDocument };
      const context = { canvas };
      canvas.getContext = (kind) => {
        assert.equal(kind, "2d");
        return options.nullContext ? null : context;
      };
      canvases.push(canvas);
      mark("canvas");
      return canvas;
    },
  };
  if (options.fonts === "valid") ownerDocument.fonts = new FaceSet();
  if (options.fonts === "throw")
    Object.defineProperty(ownerDocument, "fonts", {
      get() {
        mark("fonts-getter");
        throw new Error(LEAK);
      },
    });

  if (options.native) {
    // Hand-authored footer labels plus one numeric source rule select native.
    // This is intentionally not a complete native document or an ink oracle.
    fixture.pages[0].items.push(
      ...["반", "번호", "성명"].map((text, n) => ({
        text,
        x: 0.6 + n * 0.1,
        y: 0.933,
        width: 0.04,
        height: 0.011,
        fontId: 0,
        hasEOL: false,
      })),
    );
  }
  const pendingFonts = [],
    resolvedFonts = new Map();
  const pages = fixture.pages.map((page, pageIndex) => {
    const fnArray = [],
      argsArray = [],
      boxes = new Map();
    const add = (op, args) => {
      fnArray.push(op);
      argsArray.push(args);
    };
    if (options.native) {
      add(OPS.constructPath, [OPS.stroke, [[0, 40, 40, 1, 960, 40]], [40, 40, 960, 40]]);
    }
    if (options.fontDependency) {
      add(OPS.dependency, [["g_synthetic_font"]]);
      add(OPS.setFont, ["g_synthetic_font", 16]);
    }
    for (const item of page.items) {
      boxes.set(fnArray.length, [item.x, item.y, item.width, item.height]);
      add(OPS.showText, [[{ unicode: item.text, fontChar: "A", width: 500, isSpace: false }]]);
    }
    if (options.image && pageIndex === 0) add(OPS.paintImageXObject, ["synthetic-image", 1, 1]);
    if (options.hidden && pageIndex === 0) {
      fnArray.unshift(OPS.setTextRenderingMode);
      argsArray.unshift([3]);
      const shifted = [...boxes].map(([i, box]) => [i + 1, box]);
      boxes.clear();
      for (const entry of shifted) boxes.set(...entry);
    }
    const operators = { fnArray, argsArray, lastChunk: true };
    const content = {
      items: page.items.map((item) => {
        const height = item.height * page.height;
        return {
          str: item.text,
          width: item.width * page.width,
          height,
          transform: [height, 0, 0, height, item.x * page.width, item.y * page.height + height],
          fontName: "g_synthetic_font",
          dir: "ltr",
          hasEOL: item.hasEOL,
        };
      }),
      styles: {},
      lang: null,
    };
    if (pageIndex === 0 && options.textMismatch) content.items[0].str += "가";
    if (pageIndex === 0 && options.tooManyItems)
      content.items = Array(50_001).fill(content.items[0]);
    const viewport = {
      width: options.width ?? page.width,
      height: options.height ?? page.height,
      transform: [1, 0, 0, 1, 0, 0],
      scale: 1,
      rotation: 0,
    };
    const bbox = {
      length: fnArray.length,
      isEmpty: (i) => !boxes.has(i),
      minX: (i) => boxes.get(i)?.[0] ?? 0,
      minY: (i) => boxes.get(i)?.[1] ?? 0,
      maxX: (i) => {
        const b = boxes.get(i);
        return b ? b[0] + b[2] : 0;
      },
      maxY: (i) => {
        const b = boxes.get(i);
        return b ? b[1] + b[3] : 0;
      },
    };
    let recorded;
    return {
      pageNumber: pageIndex + 1,
      commonObjs: {
        has(id) {
          return resolvedFonts.has(id);
        },
        get(id, callback) {
          counters.font++;
          mark("font-wait");
          assert.equal(id, "g_synthetic_font");
          if (resolvedFonts.has(id)) {
            const value = resolvedFonts.get(id);
            if (callback) callback(value);
            return value;
          }
          if (typeof callback !== "function") throw new Error("synthetic unresolved font");
          pendingFonts.push((value) => {
            resolvedFonts.set(id, value);
            callback(value);
          });
        },
      },
      async getOperatorList() {
        counters.operators++;
        mark(`operators:${pageIndex + 1}`);
        if (options.fail === "operators") throw new Error(LEAK);
        if (options.operatorsGate && pageIndex === 0) await options.operatorsGate.promise;
        return operators;
      },
      async getTextContent() {
        counters.text++;
        mark(`text:${pageIndex + 1}`);
        if (options.fail === "text") throw new Error(LEAK);
        if (options.textGate && pageIndex === 0) await options.textGate.promise;
        if (options.fail === "text-changing-message") {
          const error = new Error();
          error.stack = "SYNTHETIC_FOREIGN_ERROR_STACK";
          Object.defineProperty(error, "message", {
            get() {
              counters.errorMessageReads++;
              return counters.errorMessageReads === 1 ? "PDF_TEXT_LIMIT" : LEAK;
            },
          });
          throw error;
        }
        return content;
      },
      getViewport() {
        counters.viewport++;
        mark(`viewport:${pageIndex + 1}`);
        return viewport;
      },
      get recordedBBoxes() {
        counters.proof++;
        mark(`bbox:${pageIndex + 1}`);
        return recorded;
      },
      render(args) {
        counters.render++;
        renderCalls.push(args);
        mark(`render:${pageIndex + 1}`);
        const completion = deferred();
        let cancelled = false;
        const task = {
          promise: completion.promise,
          cancel() {
            counters.cancel++;
            cancelled = true;
            mark(`cancel:${pageIndex + 1}`);
            if (!options.delayCancelSettlement)
              completion.reject(new Error("synthetic cancelled render"));
          },
        };
        Promise.resolve(options.renderGate?.promise).then(() => {
          if (cancelled) completion.reject(new Error("synthetic cancelled render"));
          else if (options.fail === "render") completion.reject(new Error(LEAK));
          else {
            recorded = options.missingBBoxes ? undefined : bbox;
            completion.resolve();
          }
        }, completion.reject);
        task.promise.then(
          () => {
            counters.settled++;
            mark(`settled:${pageIndex + 1}`);
          },
          () => {
            counters.settled++;
            mark(`settled:${pageIndex + 1}`);
          },
        );
        return task;
      },
    };
  });
  const pdfDoc = {
    numPages: options.numPages ?? pages.length,
    async getPage(number) {
      counters.getPage++;
      mark(`page:${number}`);
      if (options.fail === "getPage") throw new Error(LEAK);
      assert.ok(number >= 1 && number <= pages.length);
      if (options.getPageGate && number === 1) await options.getPageGate.promise;
      return pages[number - 1];
    },
    async destroy() {
      counters.pdfDestroy++;
      mark("pdf-destroy");
    },
  };
  return {
    fixture,
    ownerDocument,
    pdfDoc,
    pages,
    counters,
    events,
    renderCalls,
    canvases,
    reached,
    pendingFonts,
    context: fixture.context,
  };
}
const signal = () => new AbortController().signal;
async function atStage(h, name, pending) {
  await Promise.race([
    h.reached(name),
    pending.then(
      () => {
        throw new Error(`read unexpectedly fulfilled before ${name}`);
      },
      () => {
        throw new Error(`read rejected before required stage ${name}`);
      },
    ),
  ]);
}
async function withReader(options, body) {
  const h = harness(options);
  const reader = createObservedRecordReader(h.ownerDocument, runtime);
  try {
    await body(h, reader);
  } finally {
    await reader.destroy();
    assert.equal(h.counters.pdfDestroy, 0, "PDFDocument lifetime belongs to browser session");
  }
}

test("closed reader imports without a public proof registration API", () => {
  assert.equal(typeof createObservedRecordReader, "function");
  assert.equal(typeof requireObservedInk, "function");
  assert.equal(typeof assertObservedPageSet, "function");
  assert.ok(!Object.keys(observed).some((name) => /register|mint|certify|setProof/i.test(name)));
});

for (const curriculum of [2015, 2022]) {
  test(`canonical auto profile preserves ${curriculum} DTOs without FontFaceSet`, async () => {
    await withReader({ curriculum }, async (h, reader) => {
      const originalContext = structuredClone(h.context);
      const expected = parseRecord(h.fixture.pages, {
        ...h.context,
        layoutVersion: "TRACE-nais-2",
        extractorVersion: "TRACE-extract-2",
      });
      const result = await reader.read(h.pdfDoc, h.context, signal());
      assert.equal(result.identity, "matched");
      assert.deepEqual(cleanData(result.data), cleanData(expected.data));
      assert.deepEqual(result.issues, expected.issues);
      assert.deepEqual(result.lossCodes, expected.lossCodes);
      assert.deepEqual(h.context, originalContext);
      assert.equal(h.counters.render, h.fixture.pages.length);
      assert.equal(h.counters.cancel, 0, "fulfilled render must not be cancelled again");
      assert.equal(h.counters.font, 0);
      assert.equal(h.counters.settled, h.counters.render);
      for (const args of h.renderCalls) {
        assert.equal(args.recordOperations, true);
        assert.equal(args.operationsFilter, undefined);
      }
      assert.equal(result.diagnostics.pageCount, h.fixture.pages.length);
      assert.equal(result.diagnostics.gradeRows, expected.data.grades.length);
      extractionDiagnosticsSchema.parse(result.diagnostics);
      assert.ok(!("pages" in result) && !("textInk" in result));
      const diagnostics = JSON.stringify(result.diagnostics);
      for (const canary of Object.values(CANARIES)) assert.ok(!diagnostics.includes(canary));
      assertDisposedCanvases(h);
    });
  });
}

test("explicit legacy profile remains usable without font instrumentation", async () => {
  await withReader({ profile: "TRACE-nais-1" }, async (h, reader) => {
    const result = await reader.read(h.pdfDoc, h.context, signal());
    const expected = parseRecord(h.fixture.pages, h.context);
    assert.equal(result.identity, "matched");
    assert.deepEqual(cleanData(result.data), cleanData(expected.data));
    assert.equal(h.counters.getPage, 3);
    assert.equal(h.counters.font, 0);
  });
});

test("unavailable font baseline getter is deferred for canonical profile", async () => {
  await withReader({ fonts: "throw" }, async (h, reader) => {
    const result = await reader.read(h.pdfDoc, h.context, signal());
    assert.equal(result.identity, "matched");
    assert.equal(h.counters.render, 3);
    assert.ok(h.events.includes("fonts-getter"), "factory attempts baseline before PDF loading");
  });
});

test("auto native selection uses source rules before any legacy render", async () => {
  await withReader({ native: true }, async (h, reader) => {
    await assert.rejects(reader.read(h.pdfDoc, h.context, signal()), safeError);
    assert.equal(h.counters.getPage, 1);
    assert.equal(h.counters.operators, 1);
    assert.equal(h.counters.text, 1);
    assert.ok(h.counters.viewport >= 1);
    assert.equal(
      h.counters.render,
      0,
      "missing native capabilities must not fall back to canonical render",
    );
  });
});

test("explicit native profile cannot downgrade when observer capability is absent", async () => {
  await withReader({ profile: "TRACE-neis-ruled-1" }, async (h, reader) => {
    await assert.rejects(reader.read(h.pdfDoc, h.context, signal()), safeError);
    assert.equal(h.counters.render, 0);
    assert.equal(h.counters.font, 0);
  });
});

test("canonical text coverage mismatch fails after recorded operation render", async () => {
  await withReader({ textMismatch: true }, async (h, reader) => {
    await assert.rejects(reader.read(h.pdfDoc, h.context, signal()), safeError);
    assert.equal(h.counters.text, 1);
    assert.equal(h.counters.render, 1);
    assert.equal(h.counters.settled, 1);
    assert.ok(h.counters.proof > 0);
    assert.equal(h.counters.getPage, 1);
    assertDisposedCanvases(h);
  });
});

test("canonical path cannot approve absent recorded operation bboxes", async () => {
  await withReader({ missingBBoxes: true }, async (h, reader) => {
    await assert.rejects(reader.read(h.pdfDoc, h.context, signal()), safeError);
    assert.equal(h.counters.render, 1);
    assert.equal(h.counters.settled, 1);
    assert.ok(h.counters.proof > 0);
    assertDisposedCanvases(h);
  });
});

test("canonical hidden text remains rejected despite matching Unicode", async () => {
  await withReader({ hidden: true }, async (h, reader) => {
    await assert.rejects(reader.read(h.pdfDoc, h.context, signal()), safeError);
    assert.equal(h.counters.operators, 1);
    assert.equal(h.counters.text, 1);
    assert.ok(h.counters.render <= 1);
  });
});

test("legacy image guard runs after operator read and before rendering", async () => {
  await withReader({ image: true, profile: "TRACE-nais-1" }, async (h, reader) => {
    await assert.rejects(reader.read(h.pdfDoc, h.context, signal()), safeError);
    assert.equal(h.counters.operators, 1);
    assert.equal(h.counters.render, 0);
  });
});

for (const [label, dimensions] of [
  ["width", { width: 4097 }],
  ["height", { height: 4097 }],
  ["pixel count", { width: 3000, height: 3000 }],
  ["nonfinite", { width: NaN }],
  ["zero", { height: 0 }],
]) {
  test(`canonical ${label} raster limit fails before canvas allocation`, async () => {
    await withReader(dimensions, async (h, reader) => {
      await assert.rejects(reader.read(h.pdfDoc, h.context, signal()), safeError);
      assert.ok(h.counters.viewport >= 1);
      assert.equal(h.counters.render, 0);
      assert.equal(h.canvases.length, 0);
    });
  });
}

test("item count limit is enforced after content and before render", async () => {
  await withReader({ tooManyItems: true }, async (h, reader) => {
    await assert.rejects(reader.read(h.pdfDoc, h.context, signal()), safeError);
    assert.equal(h.counters.text, 1);
    assert.equal(h.counters.render, 0);
  });
});

test("page count limit is enforced before reading page one", async () => {
  await withReader({ numPages: 41 }, async (h, reader) => {
    await assert.rejects(reader.read(h.pdfDoc, h.context, signal()), safeError);
    assert.equal(h.counters.getPage, 0);
    assert.equal(h.counters.render, 0);
  });
});

for (const stage of ["getPage", "operators", "text", "render"]) {
  test(`errors from ${stage} are sanitized at the actual failing protocol stage`, async () => {
    await withReader({ fail: stage }, async (h, reader) => {
      await assert.rejects(reader.read(h.pdfDoc, h.context, signal()), safeError);
      assert.equal(h.counters[stage], 1);
      assert.equal(h.counters.render, stage === "render" ? 1 : 0);
      if (stage === "render") {
        assert.equal(h.counters.settled, 1);
        assertDisposedCanvases(h);
      }
    });
  });
}

test("changing foreign error message is read once before sanitization", async () => {
  await withReader({ fail: "text-changing-message" }, async (h, reader) => {
    let caught;
    await assert.rejects(reader.read(h.pdfDoc, h.context, signal()), (error) => {
      caught = error;
      return error instanceof Error;
    });
    assert.equal(h.counters.getPage, 1);
    assert.equal(h.counters.operators, 1);
    assert.equal(h.counters.text, 1, "the changing getter originates at getTextContent");
    assert.equal(h.counters.render, 0);
    assert.deepEqual(
      {
        getterReads: h.counters.errorMessageReads,
        message: caught.message,
        leakedInString: String(caught).includes(LEAK),
        leakedInStack: String(caught.stack ?? "").includes(LEAK),
        leakedInJSON: JSON.stringify(caught).includes(LEAK),
        cause: caught.cause,
      },
      {
        getterReads: 1,
        message: "PDF_TEXT_LIMIT",
        leakedInString: false,
        leakedInStack: false,
        leakedInJSON: false,
        cause: undefined,
      },
    );
  });
});

test("an already aborted read never touches the PDF document", async () => {
  await withReader({}, async (h, reader) => {
    const controller = new AbortController();
    controller.abort(new Error(LEAK));
    await assert.rejects(reader.read(h.pdfDoc, h.context, controller.signal), safeError);
    assert.equal(h.counters.getPage, 0);
    assert.equal(h.counters.render, 0);
  });
});

test("abort during pending operator retrieval suppresses late text and render", async () => {
  const gate = deferred();
  await withReader({ operatorsGate: gate }, async (h, reader) => {
    const controller = new AbortController();
    const pending = reader.read(h.pdfDoc, h.context, controller.signal);
    const rejected = assert.rejects(pending, safeError);
    try {
      await atStage(h, "operators:1", pending);
      controller.abort();
      gate.resolve();
      await rejected;
      assert.equal(h.counters.operators, 1);
      assert.equal(h.counters.text, 0);
      assert.equal(h.counters.render, 0);
    } finally {
      gate.resolve();
    }
  });
});

for (const [method, option, stage, operatorCalls, textCalls] of [
  ["getPage", "getPageGate", "page:1", 0, 0],
  ["getOperatorList", "operatorsGate", "operators:1", 1, 0],
  ["getTextContent", "textGate", "text:1", 1, 1],
]) {
  test(`abort settles read and destroy while ${method} remains unresolved`, async () => {
    const gate = deferred();
    await withReader({ [option]: gate }, async (h, reader) => {
      const controller = new AbortController();
      const pending = reader.read(h.pdfDoc, h.context, controller.signal);
      const rejected = assert.rejects(pending, safeError);
      let closing;
      try {
        await atStage(h, stage, pending);
        controller.abort();
        closing = reader.destroy();
        // Both must settle with the PDF operation still blocked. A single event-loop
        // turn is a deterministic watchdog for these promise-only fake operations,
        // not a wall-clock performance threshold or a sleep that releases the gate.
        const completed = await Promise.race([
          Promise.all([rejected, closing]).then(() => true),
          new Promise((resolve) => setImmediate(() => resolve(false))),
        ]);
        assert.equal(completed, true, `${method} gate must not block abort cleanup`);
        assert.equal(h.counters.getPage, 1);
        assert.equal(h.counters.operators, operatorCalls);
        assert.equal(h.counters.text, textCalls);
        for (const key of ["viewport", "render", "cancel", "font", "proof", "pdfDestroy"])
          assert.equal(h.counters[key], 0, `no subsequent ${key} work after ${method} abort`);
        assert.equal(h.canvases.length, 0);
        const beforeLateResult = { ...h.counters };
        gate.resolve();
        await new Promise((resolve) => setImmediate(resolve));
        assert.deepEqual(h.counters, beforeLateResult, "late PDF result cannot resume generation");
        await assert.rejects(reader.read(h.pdfDoc, h.context, signal()), safeError);
        assert.equal(h.counters.pdfDestroy, 0, "browser session retains PDF destruction ownership");
      } finally {
        // Also release on the old implementation's expected RED, so withReader's
        // final destroy cannot leave this test process hanging behind the fixture.
        gate.resolve();
        await Promise.allSettled([pending, rejected, closing]);
      }
    });
  });
}

test("abort during canonical render cancels and settles before releasing bitmap", async () => {
  const gate = deferred();
  await withReader({ renderGate: gate }, async (h, reader) => {
    const controller = new AbortController();
    const pending = reader.read(h.pdfDoc, h.context, controller.signal);
    const rejected = assert.rejects(pending, safeError);
    try {
      await atStage(h, "render:1", pending);
      controller.abort();
      await rejected;
      assert.equal(h.counters.render, 1);
      assert.equal(h.counters.cancel, 1);
      assert.equal(h.counters.settled, 1);
      assert.equal(h.counters.getPage, 1);
      assertDisposedCanvases(h);
      gate.resolve();
      await Promise.resolve();
      assert.equal(h.counters.getPage, 1, "late completion cannot resume generation");
    } finally {
      gate.resolve();
    }
  });
});

test("native font dependency wait is abortable without render or fallback", async () => {
  await withReader({ native: true, fonts: "valid", fontDependency: true }, async (h, reader) => {
    const controller = new AbortController();
    const pending = reader.read(h.pdfDoc, h.context, controller.signal);
    const rejected = assert.rejects(pending, safeError);
    await atStage(h, "font-wait", pending);
    controller.abort();
    await rejected;
    assert.ok(h.counters.font > 0);
    assert.equal(h.counters.render, 0);
    // Late resolution supplies no proof and must not resume the cancelled read.
    for (const callback of h.pendingFonts) callback({ loadedName: "g_synthetic_font" });
    await Promise.resolve();
    assert.equal(h.counters.render, 0);
    assert.equal(h.counters.getPage, 1);
  });
});

test("resolved font without embedded bytes cannot trigger a canonical fallback", async () => {
  await withReader({ native: true, fonts: "valid", fontDependency: true }, async (h, reader) => {
    const pending = reader.read(h.pdfDoc, h.context, signal());
    const rejected = assert.rejects(pending, safeError);
    await atStage(h, "font-wait", pending);
    assert.ok(h.pendingFonts.length > 0);
    for (const callback of h.pendingFonts)
      callback({
        loadedName: "g_synthetic_font",
        vertical: false,
        isType3Font: false,
        fontMatrix: [0.001, 0, 0, 0.001, 0, 0],
      });
    await rejected;
    assert.ok(h.counters.font > 0);
    assert.equal(h.counters.render, 0);
    assert.equal(h.counters.getPage, 1);
  });
});

test("a concurrent second read cannot create a second generation", async () => {
  const gate = deferred();
  await withReader({ renderGate: gate }, async (h, reader) => {
    const first = reader.read(h.pdfDoc, h.context, signal());
    try {
      await atStage(h, "render:1", first);
      await assert.rejects(reader.read(h.pdfDoc, h.context, signal()), safeError);
      assert.equal(h.counters.render, 1);
      gate.resolve();
      const result = await first;
      assert.equal(result.identity, "matched");
      assert.equal(h.counters.render, 3);
    } finally {
      gate.resolve();
      await first.catch(() => undefined);
    }
  });
});

test("destroy waits for cancelled render settlement and rejects reader reuse", async () => {
  const gate = deferred();
  await withReader({ renderGate: gate, delayCancelSettlement: true }, async (h, reader) => {
    const pending = reader.read(h.pdfDoc, h.context, signal());
    const rejected = assert.rejects(pending, safeError);
    try {
      await atStage(h, "render:1", pending);
      let destroyed = false;
      const closing = reader.destroy().then(() => {
        destroyed = true;
      });
      await h.reached("cancel:1");
      assert.equal(destroyed, false);
      assert.equal(h.counters.settled, 0);
      assert.ok(h.canvases[0].width > 1, "bitmap must remain owned until task settlement");
      gate.resolve();
      await Promise.all([closing, rejected]);
      assert.equal(h.counters.settled, 1);
      assertDisposedCanvases(h);
      await assert.rejects(reader.read(h.pdfDoc, h.context, signal()), safeError);
      assert.equal(h.counters.render, 1);
      assert.equal(h.counters.pdfDestroy, 0);
    } finally {
      gate.resolve();
    }
  });
});

test("destroy is idempotent and never destroys its input PDFDocument", async () => {
  await withReader({}, async (h, reader) => {
    await reader.read(h.pdfDoc, h.context, signal());
    await reader.destroy();
    await reader.destroy();
    assert.equal(h.counters.pdfDestroy, 0);
    assert.equal(h.counters.cancel, 0);
    await assert.rejects(reader.read(h.pdfDoc, h.context, signal()), safeError);
  });
});

test("legacy plain pages have no observed ink and strict page-set validation rejects them", () => {
  const page = recordFixture().pages[0];
  assert.equal(requireObservedInk(page), undefined);
  assert.throws(() => assertObservedPageSet([page]));
  assert.throws(() => assertObservedPageSet([]));
});

for (const fakeInk of [
  undefined,
  null,
  {},
  { verified: true },
  { glyphs: [], ink: {}, opaque: {}, visibleText: {}, budget: {} },
]) {
  test(`own textInk field cannot fabricate proof: ${JSON.stringify(fakeInk)}`, () => {
    const page = { ...recordFixture().pages[0], textInk: fakeInk };
    assert.throws(() => requireObservedInk(page));
    assert.throws(() => assertObservedPageSet([page]));
  });
}

test("deep-frozen numeric metadata and JSON clones still cannot register evidence", () => {
  const page = recordFixture().pages[0];
  page.textInk = Object.freeze({
    glyphs: Object.freeze([
      Object.freeze({
        order: 0,
        glyphOrdinal: 0,
        paints: Object.freeze([
          Object.freeze({
            kind: "fill",
            callOrdinal: 0,
            bbox: Object.freeze([0.1, 0.1, 0.01, 0.01]),
          }),
        ]),
      }),
    ]),
    verified: true,
    page: 1,
  });
  Object.freeze(page);
  for (const candidate of [page, structuredClone(page), JSON.parse(JSON.stringify(page))]) {
    assert.throws(() => requireObservedInk(candidate));
    assert.throws(() => assertObservedPageSet([candidate]));
  }
});

test("forged textInk getters cannot expose their underlying error content", () => {
  const page = recordFixture().pages[0];
  Object.defineProperty(page, "textInk", {
    get() {
      throw new Error(LEAK);
    },
  });
  assert.throws(() => requireObservedInk(page), safeError);
  assert.throws(() => assertObservedPageSet([page]), safeError);
});

test("S2 reader destroy surfaces constructor restoration failure and retains PDF ownership", async () => {
  const h = harness({ fonts: "valid" });
  const reader = createObservedRecordReader(h.ownerDocument, runtime);
  await reader.read(h.pdfDoc, h.context, signal());
  const view = h.ownerDocument.defaultView;
  Object.defineProperty(view, "FontFace", {
    value: view.FontFace,
    writable: false,
    configurable: false,
  });
  const first = reader.destroy();
  assert.equal(reader.destroy(), first);
  await assert.rejects(first, safeError);
  await assert.rejects(reader.read(h.pdfDoc, h.context, signal()), safeError);
  assertDisposedCanvases(h);
  assert.equal(h.counters.pdfDestroy, 0);
});
