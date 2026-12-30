// Public pretests only. Run by the chief in the permitted local browser environment.
// Observation hooks copy real events; they never authorize a marker or alter pixels.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { before, after, test } from "node:test";
import { mkdir, mkdtemp, rm, access, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright";
import {
  markerObservationFilename,
  markerObservationFixture,
} from "../fixtures/record-extract/marker-observation-corpus.mjs";
import {
  EXPECTED_GRADES,
  EXPECTED_RAW,
} from "../fixtures/record-extract/protected-pixel-corpus.mjs";
import { CANARIES } from "../fixtures/record-extract/corpus.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const positive = [
  "cell-down",
  "cell-up",
  "cell-down-reverse",
  "cell-up-reverse",
  "union-corners",
  "union-up",
  "union-corners-reverse",
  "cell-neighbor-up",
];
const negative = [
  "union-contained",
  "union-contained-reverse",
  "clip-marker",
  "overrun",
  "grayscale-mismatch",
  "marker-erase",
  "border-erase",
  "marker-erase-redraw",
  "border-erase-redraw",
  "mixed-path",
  "cell-neighbor-intrusion",
  "cell-white-invisible",
];
const observationRejects = ["clip-marker", "mixed-path"];
function replaceOnce(source, anchor, replacement) {
  assert.equal(source.split(anchor).length, 2, `OBSERVATION ANCHOR CHANGED: ${anchor}`);
  return source.replace(anchor, replacement);
}
// Test-only sideband: original owned objects stay inside page-support. No receipt
// replacement, result override, extra native paint or authority injection.
function observeGroupEntries(source) {
  const scope = "export function beginCapturedGroupObservation(input:";
  assert.equal(source.split(scope).length, 2, "OBSERVATION ANCHOR CHANGED: group scope");
  const at = source.indexOf(scope);
  const end = source.indexOf("\nexport function ", at + scope.length);
  assert.ok(end > at, "OBSERVATION ANCHOR CHANGED: group export bounds");
  let body = source.slice(at, end);
  for (const [anchor, replacement] of [
    [
      "  return Object.freeze({\n    append(paint: PageCapturedPaint)",
      '  globalThis.__MARKER_GROUP_EVENT__?.("group-begin",context,firstPaint,{finalReference,memberIds});\n  return Object.freeze({\n    append(paint: PageCapturedPaint)',
    ],
    [
      "    finish(): CapturedGroupReceipt {\n      try {",
      '    finish(): CapturedGroupReceipt {\n      globalThis.__MARKER_GROUP_EVENT__?.("group-finish-enter",context,firstPaint);\n      try {',
    ],
    [
      "        capturedGroupReceipts.set(receipt, { check: access });\n        return receipt;",
      '        capturedGroupReceipts.set(receipt, { check: access });\n        globalThis.__MARKER_GROUP_EVENT__?.("group-finish-success",context,firstPaint);\n        return receipt;',
    ],
    [
      "    verifyFinal(): void {\n      try {",
      '    verifyFinal(): void {\n      globalThis.__MARKER_GROUP_EVENT__?.("group-verify-enter",context,firstPaint);\n      try {',
    ],
    [
      "        finalVerified = true;",
      '        finalVerified = true;\n        globalThis.__MARKER_GROUP_EVENT__?.("group-verify-success",context,firstPaint);',
    ],
    [
      '    dispose() {\n      if (phase === "disposed") return;',
      '    dispose() {\n      globalThis.__MARKER_GROUP_EVENT__?.("group-dispose",context,firstPaint);\n      if (phase === "disposed") return;',
    ],
  ])
    body = replaceOnce(body, anchor, replacement);
  const finishStart = body.indexOf("    finish(): CapturedGroupReceipt {");
  const finishEnd = body.indexOf("    verifyFinal(): void {");
  assert.ok(
    finishStart >= 0 && finishEnd > finishStart,
    "OBSERVATION ANCHOR CHANGED: group finish bounds",
  );
  let finish = body.slice(finishStart, finishEnd);
  finish = replaceOnce(
    finish,
    `          for (let i = 0; i < expected.data.length; i++)
            if (expected.data[i] !== actual.data[i]) fail();`,
    `          for (let i = 0; i < expected.data.length; i++)
            if (expected.data[i] !== actual.data[i]) {
              globalThis.__MARKER_GROUP_EVENT__?.("group-finish-byte-mismatch",context,firstPaint,
                {start,length,index:i,expected:expected.data[i],actual:actual.data[i]});
              fail();
            }`,
  );
  finish = replaceOnce(
    finish,
    `      } catch (error) {
        return failed(error);`,
    `      } catch (error) {
        globalThis.__MARKER_GROUP_EVENT__?.("group-finish-catch",context,firstPaint,
          {message:String(error?.message ?? error).slice(0,240)});
        globalThis.__MARKER_DIAGNOSTIC__?.("group:finish-catch",error);
        return failed(error);`,
  );
  body = body.slice(0, finishStart) + finish + body.slice(finishEnd);
  return source.slice(0, at) + body + source.slice(end);
}
const observer = {
  name: "public-marker-native-evidence",
  enforce: "pre",
  transform(source, id) {
    const file = id.split("?")[0];
    if (file === resolve(root, "lib/trace/record-extract/text-composition-plan.ts")) {
      // The three predicates now share one clipped traversal. Observe only
      // the original failing branch; keep its condition and reject unchanged.
      source = replaceOnce(
        source,
        "  const subsets = (support: number[], clipped: number[], opaque: number[], clear: number[]) => {",
        '  let publicMarkerSubsetSource;\n  const publicMarkerSubsetFailure = (channel, pixel, compared) => {\n    globalThis.__MARKER_LAYER_SUBSET__?.("before", {channel, source: publicMarkerSubsetSource});\n    globalThis.__MARKER_LAYER_SUBSET__?.("failure", {pixel, member: compared === pixel, compared: compared ?? null});\n  };\n  const subsets = (support: number[], clipped: number[], opaque: number[], clear: number[]) => {',
      );
      source = replaceOnce(
        source,
        "    subsets(p.support, p.clipped, p.opaqueOverwritePixels, p.fullyClearedPixels);",
        "    publicMarkerSubsetSource = p.source;\n    subsets(p.support, p.clipped, p.opaqueOverwritePixels, p.fullyClearedPixels);",
      );
      for (const [anchor, replacement] of [
        [
          "      if (support[source] !== pixel) reject();",
          '      if (support[source] !== pixel) { publicMarkerSubsetFailure("clipped/support", pixel, support[source]); reject(); }',
        ],
        [
          "        if (nextOpaque < pixel) reject();",
          '        if (nextOpaque < pixel) { publicMarkerSubsetFailure("opaqueOverwritePixels/clipped", nextOpaque, pixel); reject(); }',
        ],
        [
          "        if (nextClear < pixel) reject();",
          '        if (nextClear < pixel) { publicMarkerSubsetFailure("fullyClearedPixels/clipped", nextClear, pixel); reject(); }',
        ],
        [
          "    if (overwrite !== opaque.length || erased !== clear.length) reject();",
          '    if (overwrite !== opaque.length || erased !== clear.length) {\n      if (overwrite !== opaque.length) publicMarkerSubsetFailure("opaqueOverwritePixels/clipped", nextOpaque, undefined);\n      else publicMarkerSubsetFailure("fullyClearedPixels/clipped", nextClear, undefined);\n      reject();\n    }',
        ],
      ])
        source = replaceOnce(source, anchor, replacement);
      return { code: source, map: null };
    }
    if (file === resolve(root, "lib/trace/record-extract/observed-read.ts")) {
      source = replaceOnce(
        source,
        `        registry.set(finalPages[i], {
          ...registrations[i],
          session,
          generation: session.generation,
          document,
        });`,
        `        registry.set(finalPages[i], {
          ...registrations[i],
          session,
          generation: session.generation,
          document,
        });
        globalThis.__MARKER_LAYER_READER_EVENT__?.("registered");`,
      );
      source = replaceOnce(
        source,
        "      result = parseRecord(finalPages, selected);",
        '      globalThis.__MARKER_LAYER_READER_EVENT__?.("parse");\n      result = parseRecord(finalPages, selected);',
      );
      return {
        code: replaceOnce(
          source,
          "      assertObservedPageSet(finalPages);",
          `      assertObservedPageSet(finalPages);
      for (const page of finalPages)
        globalThis.__MARKER_REGISTERED_PAGE__?.(page, registry.get(page)!.ink);`,
        ),
        map: null,
      };
    }

    if (file === resolve(root, "lib/trace/record-extract/page-support.ts")) {
      source = observeGroupEntries(source);
      source = replaceOnce(
        source,
        `      syncFrom(actual);
      const paint = lease.capture(call);
      const captured = captures.get(paint)!;`,
        `      globalThis.__MARKER_STATE_SNAPSHOT__?.("capture:before-sync",actual,context,owner.value.backdrop.properties);
      syncFrom(actual);
      globalThis.__MARKER_STATE_SNAPSHOT__?.("capture:after-sync",actual,context,owner.value.backdrop.properties);
      const paint = lease.capture(call);
      const captured = captures.get(paint)!;
      globalThis.__MARKER_STATE_SNAPSHOT__?.("capture:stored",actual,context,owner.value.backdrop.properties,captured.state.properties);`,
      );
      const scope = "export function beginActualBackdropObservation(input:";
      assert.equal(source.split(scope).length, 2, "OBSERVATION ANCHOR CHANGED: backdrop scope");
      const start = source.indexOf(scope);
      const prefix = source.slice(0, start);
      const body = replaceOnce(
        source.slice(start),
        `    const target = surface(owner, width, height);
    scratches.add(target);
    try {
      Reflect.apply(owner.putFrame, target, [before!, 0, 0]);`,
        `    const target = surface(owner, width, height);
    scratches.add(target);
    try {
      globalThis.__MARKER_STATE_SNAPSHOT__?.("scratch:initial",target,null,owner.backdrop.properties);
      Reflect.apply(owner.putFrame, target, [before!, 0, 0]);`,
      );
      const anchor = `      for (const [key, value] of Object.entries(state.properties)) {
        const descriptor = owner.backdrop.properties.get(key)!;
        Reflect.apply(descriptor.set!, target, [key === "imageSmoothingEnabled" ? !!value : value]);
        let actual = Reflect.apply(descriptor.get!, target, []);
        if (
          (key === "letterSpacing" || key === "wordSpacing") &&
          value === "0px" &&
          actual === ""
        ) {
          // The native active-save cache can skip an equal default setter.
          // Reproduce the observed transition on this scratch only, checking
          // both the intermediate native value and the exact captured result.
          Reflect.apply(descriptor.set!, target, ["1px"]);
          if (Reflect.apply(descriptor.get!, target, []) !== "1px") fail();
          Reflect.apply(descriptor.set!, target, [value]);
          actual = Reflect.apply(descriptor.get!, target, []);
        }
        if ((typeof actual === "boolean" ? Number(actual) : actual) !== value) fail();
      }`;
      return {
        code:
          prefix +
          replaceOnce(
            body,
            anchor,
            anchor
              .replace(
                `        Reflect.apply(descriptor.set!, target, [key === "imageSmoothingEnabled" ? !!value : value]);`,
                `        if(key==="letterSpacing") globalThis.__MARKER_STATE_SNAPSHOT__?.("scratch:before-spacing",target,null,owner.backdrop.properties,state.properties);
        Reflect.apply(descriptor.set!, target, [key === "imageSmoothingEnabled" ? !!value : value]);`,
              )
              .replace(
                `        let actual = Reflect.apply(descriptor.get!, target, []);`,
                `        let actual = Reflect.apply(descriptor.get!, target, []);
        if(key==="font" || key==="letterSpacing") globalThis.__MARKER_STATE_SNAPSHOT__?.("scratch:after-"+key,target,null,owner.backdrop.properties,state.properties);`,
              )
              .replace(
                '        if ((typeof actual === "boolean" ? Number(actual) : actual) !== value) fail();',
                `        if ((typeof actual === "boolean" ? Number(actual) : actual) !== value) {
          try {
            const bounded = (v) => typeof v === "string" ? v.slice(0, 160) :
              typeof v === "number" || typeof v === "boolean" || v === null ? v : "[non-primitive]";
            globalThis.__MARKER_DIAGNOSTIC__?.("backdrop:replay-property-mismatch",
              new Error("PUBLIC_BACKDROP_PROPERTY_MISMATCH"),
              {key,expectedType:typeof value,expected:bounded(value),
               actualType:typeof actual,actual:bounded(actual),applyClip});
          } catch (error) {
            try {
              globalThis.__MARKER_DIAGNOSTIC__?.("test-hook:backdrop-property-diagnostic-error",error);
            } catch {
              // Diagnostic failure must not replace the original rejection below.
            }
          }
          fail();
        }`,
              ),
          ),
        map: null,
      };
    }
    const diagnosticModules = [
      "two-pass-pixel-bridge.ts",
      "glyph-ink-observer.ts",
      "rect-clip-observer.ts",
      "sparse-pixel-provenance.ts",
    ];
    const diagnosticModule = diagnosticModules.find(
      (name) => file === resolve(root, "lib/trace/record-extract", name),
    );
    if (diagnosticModule) {
      source =
        `const reportPublicMarkerDiagnostic = (() => {
  let active = false;
  return (...args: unknown[]) => {
    if (active) return;
    active = true;
    try {
      globalThis.__MARKER_DIAGNOSTIC__?.(...args);
    } catch {
      // Diagnostic failure must not replace a latched error or predicate rejection.
    } finally {
      active = false;
    }
  };
})();\n` + source;
      source = replaceOnce(
        source,
        "function reject(): never {\n  throw new Error(ERROR);",
        `function reject(): never {
  reportPublicMarkerDiagnostic(${JSON.stringify(diagnosticModule + ":reject")}, new Error(ERROR));
  throw new Error(ERROR);`,
      );
      if (diagnosticModule === "sparse-pixel-provenance.ts") {
        source = replaceOnce(
          source,
          "        const tileBytes = new Map<number, [number, number]>();",
          "        let firstChangedPadding: { pixel: number; before: number; after: number } | undefined;\n        const tileBytes = new Map<number, [number, number]>();",
        );
        source = replaceOnce(
          source,
          "                if (before !== after) padChanged = true;",
          `                if (before !== after) {
                  padChanged = true;
                  if (!firstChangedPadding) firstChangedPadding = { pixel, before, after };
                }`,
        );
        source = replaceOnce(
          source,
          "        if (padChanged) reject();",
          `        if (padChanged) {
          reportPublicMarkerDiagnostic("sparse:changed-padding-outside-support",new Error("PUBLIC_SPARSE_PADDING_PREDICATE"),
            firstChangedPadding ? {
              ...firstChangedPadding, cursor,
              source: {paintId:joinedSource.paintId,operatorOrder:joinedSource.operatorOrder,
                callOrdinal:joinedSource.callOrdinal,kind:joinedSource.kind},
              inSupport:sortedHas(support,firstChangedPadding.pixel),
              inClipped:sortedHas(clipped,firstChangedPadding.pixel),
              inBackdropChanges:sortedHas(backdropChanges,firstChangedPadding.pixel),
              supportCount:support.length,clippedCount:clipped.length,
              backdropCount:backdropChanges.length,
            } : null);
          reject();
        }`,
        );
        source = replaceOnce(
          source,
          "              if (before !== (latest.get(pixel) ?? initial)) reject();",
          `              if (before !== (latest.get(pixel) ?? initial)) {
                reportPublicMarkerDiagnostic("sparse:before-latest-mismatch",new Error("PUBLIC_SPARSE_PREDICATE"),
                  {cursor,pixel,before,expected:latest.get(pixel)??initial,hasLatest:latest.has(pixel),
                   supportCount:support.length,clippedCount:clipped.length});
                reject();
              }`,
        );
        source = replaceOnce(
          source,
          "                if (tileBytes.has(pixel) || sameSeen(pixel)) reject();",
          `                if (tileBytes.has(pixel) || sameSeen(pixel)) {
                  reportPublicMarkerDiagnostic("sparse:duplicate-tile-pixel",new Error("PUBLIC_SPARSE_PREDICATE"),{cursor,pixel});
                  reject();
                }`,
        );
        source = replaceOnce(
          source,
          "        for (const p of support) if (!tileBytes.has(p) && !sameSeen(p)) reject();",
          `        for (const p of support) if (!tileBytes.has(p) && !sameSeen(p)) {
          reportPublicMarkerDiagnostic("sparse:support-without-tile",new Error("PUBLIC_SPARSE_PREDICATE"),
            {cursor,pixel:p,supportCount:support.length,clippedCount:clipped.length,tilePixelCount:tileBytes.size});
          reject();
        }`,
        );
        source = replaceOnce(
          source,
          "          if (backdropInput !== undefined ? !sortedHas(backdropChanges, p) : !sortedHas(clipped, p))\n            reject();",
          `          if (backdropInput !== undefined ? !sortedHas(backdropChanges, p) : !sortedHas(clipped, p)) {
            reportPublicMarkerDiagnostic("sparse:changed-outside-clipped",new Error("PUBLIC_SPARSE_PREDICATE"),
              {cursor,pixel:p,before:tileBytes.get(p)![0],after:tileBytes.get(p)![1],inSupport:support.includes(p),
               supportCount:support.length,clippedCount:clipped.length});
            reject();
          }`,
        );
      }
      if (diagnosticModule === "glyph-ink-observer.ts") {
        source = replaceOnce(
          source,
          "        const reportFailure = (error: unknown, resource: boolean) => {\n          if (!failed) {\n            firstFailure = error;\n            firstResource = resource;\n          }\n          failed = true;",
          `        const reportFailure = (error: unknown, resource: boolean) => {
          const first = !failed;
          if (!failed) {
            firstFailure = error;
            firstResource = resource;
          }
          failed = true;
          if (first) reportPublicMarkerDiagnostic("glyph:first-latch",new Error("FIRST_GLYPH_LATCH"));`,
        );
        source = replaceOnce(
          source,
          "          const operationsFilter = (index: number): boolean => {\n            try {",
          `          const operationsFilter = (index: number): boolean => {
            globalThis.__MARKER_FILTER_STATE__?.({failed,last,index,sourceLength:source.fnArray.length,
              op:source.fnArray[index],sameIndex:index===last,
              dependency:source.fnArray[index]===OPS.dependency,
              inputOp:input.operators.fnArray[index]});
            try {`,
        );
        source = replaceOnce(
          source,
          "                if (event && hooksAlive()) beforeNative?.(event);\n              } catch (error) {\n                latch(error);",
          `                if (event && hooksAlive()) beforeNative?.(event);
              } catch (error) {
                latch(error);
                reportPublicMarkerDiagnostic("glyph:beforeNative-catch",error);`,
        );
        source = replaceOnce(
          source,
          "                  afterNative?.(event, result);\n                } catch (error) {\n                  latch(error);",
          `                  afterNative?.(event, result);
                } catch (error) {
                  latch(error);
                  reportPublicMarkerDiagnostic("glyph:afterNative-catch",error);`,
        );
      }
      if (diagnosticModule === "glyph-ink-observer.ts") {
        source = replaceOnce(
          source,
          "          task = invokeBridge(input.render, input, [\n            { canvas, context, operationsFilter },\n          ]) as RenderTask;",
          '          globalThis.__MARKER_LAYER_READER_EVENT__?.("render",canvas);\n          task = invokeBridge(input.render, input, [\n            { canvas, context, operationsFilter },\n          ]) as RenderTask;',
        );
        source = replaceOnce(
          source,
          "                  canvas[dimension] = 0;",
          '                  globalThis.__MARKER_GROUP_EVENT__?.("canvas-release",context,undefined,{dimension});\n                  canvas[dimension] = 0;',
        );
      }
      if (diagnosticModule === "glyph-ink-observer.ts") {
        source = replaceOnce(
          source,
          "                canvas![dimension] = 0;",
          '                canvas![dimension] = 0;\n                globalThis.__MARKER_GROUP_EVENT__?.("canvas-release",context,undefined,{dimension,canvas});',
        );
      }
      if (diagnosticModule !== "two-pass-pixel-bridge.ts") return { code: source, map: null };
    }
    if (file === resolve(root, "lib/trace/record-extract/native-geometry-owner.ts")) {
      source = replaceOnce(
        source,
        "          result = Reflect.apply(original, this, args);\n        } catch (error) {\n          input.fail();",
        `          result = Reflect.apply(original, this, args);
          if(event) globalThis.__MARKER_LAYER_NATIVE__?.("complete",event);
        } catch (error) {
          globalThis.__MARKER_DIAGNOSTIC__?.("geometry:original-native-catch",error);
          input.fail();`,
      );
      source = replaceOnce(
        source,
        "            input.afterGeometry?.(event, result);\n            assertStable();\n          }\n        } catch {\n          input.fail();",
        `            globalThis.__MARKER_GEOMETRY_STAGE__ = "bridge:afterGeometry";
            input.afterGeometry?.(event, result);
            globalThis.__MARKER_GEOMETRY_STAGE__ = "geometry:post-after-stability";
            assertStable();
          }
        } catch (error) {
          globalThis.__MARKER_DIAGNOSTIC__?.("geometry:afterGeometry-catch",error);
          input.fail();`,
      );
      source = replaceOnce(
        source,
        "        } catch {\n          input.fail();\n        }\n        let result: unknown;",
        `        } catch (error) {
          globalThis.__MARKER_DIAGNOSTIC__?.("geometry:beforeGeometry-catch",error);
          input.fail();
        }
        let result: unknown;`,
      );
      const anchor = "          input.beforeGeometry?.(event);";
      return {
        code: replaceOnce(
          source,
          anchor,
          `          globalThis.__MARKER_GEOMETRY_STAGE__ = "test-hook:getters";
          if(event.method==="stroke" && globalThis.__MARKER_NATIVE__) {
            const c=event.context, t=c.getTransform();
            globalThis.__MARKER_NATIVE__.push({
              source:{...event.source}, geometry:event.geometry,
              actual:{strokeStyle:c.strokeStyle,nativeLineWidth:c.lineWidth,
                lineCap:c.lineCap,lineJoin:c.lineJoin,miterLimit:c.miterLimit,
                dash:c.getLineDash(),dashOffset:c.lineDashOffset,
                nativeTransform:[t.a,t.b,t.c,t.d,t.e,t.f]}
            });
          }
          globalThis.__MARKER_LAYER_NATIVE__?.("before",event);
          globalThis.__MARKER_DIAGONAL_RASTER__?.(event);
          globalThis.__MARKER_PUBLIC_DIAGONAL__ = event.method==="stroke" &&
            event.geometry?.segments.some(s=>s.x0!==s.x1 && s.y0!==s.y1) ? {...event.source} : null;
          globalThis.__MARKER_GEOMETRY_STAGE__ = "bridge:beforeGeometry";
${anchor}
          globalThis.__MARKER_PUBLIC_DIAGONAL__ = null;
          globalThis.__MARKER_GEOMETRY_STAGE__ = "geometry:post-callback-stability";`,
        ),
        map: null,
      };
    }
    if (file === resolve(root, "lib/trace/record-extract/two-pass-pixel-bridge.ts")) {
      source = replaceOnce(
        source,
        "                afterStateNative(event) {",
        "                afterStateNative(event) {\n                  globalThis.__MARKER_LAYER_CLIP__?.(event);",
      );
      source = replaceOnce(
        source,
        "                afterNative(event) {\n                  if (pass === 1) probeAfter(event, paintAt);",
        '                afterNative(event) {\n                  globalThis.__MARKER_GROUP_EVENT__?.("native-end",event.context);\n                  globalThis.__MARKER_GLYPH_CONTACT_NATIVE__?.(event);\n                  if (pass === 1) probeAfter(event, paintAt);',
      );
      source = replaceOnce(
        source,
        "                afterGeometry(event) {",
        '                afterGeometry(event) {\n                  globalThis.__MARKER_GROUP_EVENT__?.("native-end",event.context);',
      );
      source = replaceOnce(
        source,
        "        for (const lease of leases) {\n          try {\n            lease.dispose();",
        '        for (const lease of leases) {\n          try {\n            globalThis.__MARKER_GROUP_EVENT__?.("capture-release");\n            lease.dispose();',
      );

      source = replaceOnce(
        source,
        "      } catch (error) {\n        revokeClosedBudget(regionBudget);",
        `      } catch (error) {
        globalThis.__MARKER_DIAGNOSTIC__?.("bridge:outer-catch", error);
        revokeClosedBudget(regionBudget);`,
      );
      source = replaceOnce(
        source,
        "        reserve(sparsePool);",
        `        {
          // Test-only source coverage census: counts do not authorize boundaries.
          const diagonalCoverage = [];
          let diagnosticVisits = 0, truncated = false;
          for (const candidateId of backdropCandidates) {
            const segment = paints[candidateId].geometry?.segments[0];
            if (!segment) continue;
            const x0=Math.min(segment.x0,segment.x1), x1=Math.max(segment.x0,segment.x1);
            const y0=Math.min(segment.y0,segment.y1), y1=Math.max(segment.y0,segment.y1);
            const edges=[[true,y0,x0,x1],[true,y1,x0,x1],
              [false,x0,y0,y1],[false,x1,y0,y1]];
            const intervals=edges.map(()=>[]), ids=new Set();
            for (const paint of paints) {
              if (paint.source.kind!=="geometry-stroke") continue;
              for (const line of paint.geometry?.segments??[]) {
                if (++diagnosticVisits>200000) { truncated=true; break; }
                for(let i=0;i<edges.length;i++) {
                  const [horizontal,at,start,end]=edges[i];
                  if(horizontal ? line.y0!==at||line.y1!==at : line.x0!==at||line.x1!==at) continue;
                  const a=horizontal?Math.min(line.x0,line.x1):Math.min(line.y0,line.y1);
                  const b=horizontal?Math.max(line.x0,line.x1):Math.max(line.y0,line.y1);
                  if(a<b && a<end && b>start) {
                    intervals[i].push([Math.max(a,start),Math.min(b,end)]);
                    ids.add(paint.source.paintId);
                  }
                }
              }
              if(truncated) break;
            }
            const covered=intervals.map((ranges,i)=>{
              ranges.sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
              let cursor=edges[i][2];
              for(const [a,b] of ranges) { if(a>cursor) break; cursor=Math.max(cursor,b); }
              return cursor>=edges[i][3];
            });
            diagonalCoverage.push({edgeSegmentCounts:intervals.map(v=>v.length),
              axisPaintCount:ids.size,coveredEdges:covered});
            if(truncated) break;
          }
          console.log("PUBLIC_MARKER_BRIDGE_BUDGET="+JSON.stringify({resident,reads,pageBytes,maxPeak,
            paintCount:paints.length,candidateCount:backdropCandidates.size,backdropPool,
            supportReadBytes:support.stats.readBytes,supportRetainedBytes:support.stats.retainedBytes,
            diagonalCoverage,truncated,diagnosticVisits}));
        }
        reserve(sparsePool);`,
      );
      const anchor = "              sparse!.push({";
      return {
        code: replaceOnce(
          source,
          anchor,
          `              if(globalThis.__MARKER_PACKETS__) {
                try {
                const changed=[], darkened=[];
                for(const tile of pending.tiles) for(let o=0;o<tile.beforeRGBA.length;o+=4) {
                  const pixel=(tile.y+Math.floor(o/4/tile.width))*width+tile.x+(o/4)%tile.width;
                  const a=tile.beforeRGBA,b=tile.afterRGBA;
                  if([0,1,2,3].some(c=>a[o+c]!==b[o+c])) changed.push(pixel);
                  if(a[o+3]===255 && b[o+3]===255 &&
                    a[o]===a[o+1] && a[o]===a[o+2] &&
                    b[o]===b[o+1] && b[o]===b[o+2] && b[o]<a[o])
                    darkened.push([pixel,a[o],b[o]]);
                }
                globalThis.__MARKER_PACKETS__.push({
                  source:{...pending.paint.source},
                  support:Array.from(ink.support),clipped:Array.from(ink.clipped),
                  changed,darkened
                });
                } catch(error) {
                  globalThis.__MARKER_DIAGNOSTIC__?.("test-hook:packet-copy-catch",error);
                  throw error;
                }
              }
${anchor}`,
        ),
        map: null,
      };
    }
  },
};
function acceptedReader(value) {
  assert.equal(value.readerError, undefined, "READER INTEGRATION RED");
  const result = value.reader;
  assert.ok(result, "reader must run independently after bridge inspection");
  assert.equal(result.identity, "matched");
  assert.equal(
    result.issues.some((i) => i.severity === "blocking"),
    false,
    "REGISTRY/PARSER RED: all three hazard consumers must retain supported rows",
  );
  assert.deepEqual(
    result.data.grades.map((r) => [
      r.grade,
      r.semester,
      r.subject,
      r.credits,
      r.achievement,
      r.rank,
      r.rawScore,
      r.subjectMean,
    ]),
    EXPECTED_GRADES,
  );
  assert.deepEqual(
    result.data.grades.map((r) => r.rawValues),
    EXPECTED_RAW,
  );
  assert.deepEqual(
    result.data.attendance.map((r) => r.schoolDays),
    [190, 110],
  );
  assert.equal(result.data.activities.length, 7);
  assert.equal(
    result.data.grades.some(
      (r) => r.credits === 0 || r.achievement === "P" || r.subject.includes("합계"),
    ),
    false,
    "blank remains missing; never synthesize zero/P",
  );
  for (const row of [...result.data.grades, ...result.data.attendance, ...result.data.activities]) {
    assert.ok(row.sourceRef?.length > 0);
    for (const ref of row.sourceRef) {
      assert.equal(ref.attachmentId, value.context.attachmentId);
      assert.equal(ref.sha256, value.context.sha256);
      assert.equal(ref.method, "pdf-text");
    }
  }
  for (const canary of Object.values(CANARIES))
    assert.equal(JSON.stringify(result).includes(canary), false);
}

let server, browser, origin, cache;
before(async () => {
  // Missing generated PDF is a fixture prerequisite failure, NOT product RED.

  for (const kind of [...positive, ...negative]) {
    await access(
      resolve(root, "tests/fixtures/record-extract/pdf", markerObservationFilename(kind)),
    ).catch(() => {
      throw Error(`FIXTURE PREREQUISITE: generate public ${markerObservationFilename(kind)}`);
    });
  }
  await mkdir(resolve(root, "work"), { recursive: true });
  cache = await mkdtemp(resolve(root, "work/public-marker-pretests-"));
  server = await createServer({
    configFile: false,
    root,
    cacheDir: cache,
    plugins: [observer],
    optimizeDeps: { noDiscovery: true },
    server: { host: "127.0.0.1", port: 0 },
    logLevel: "error",
  });
  await server.listen();
  origin = server.resolvedUrls.local[0];
  browser = await chromium.launch({ headless: true });
});
after(async () => {
  await browser?.close();
  await server?.close();
  if (cache) await rm(cache, { recursive: true, force: true });
});

async function runPublic(
  kind,
  accept,
  bridgeOnly = false,
  registryOnly = false,
  glyphContactProbe = false,
) {
  const page = await browser.newPage();
  const external = [],
    errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    const text = message.text();
    if (text.startsWith("PUBLIC_MARKER_BRIDGE_BUDGET=")) console.log(text);
  });
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== new URL(origin).origin) {
      external.push(url.origin);
      return route.abort();
    }
    if (url.pathname === "/")
      return route.fulfill({
        contentType: "text/html",
        body: "<!doctype html><title>Public marker pretests</title>",
      });
    return route.continue();
  });
  try {
    await page.goto(origin);
    const result = await page.evaluate(
      async ({ name, kind, accept, context, bridgeOnly, registryOnly, glyphContactProbe }) => {
        const { createTwoPassPixelBridge } =
          await import("/lib/trace/record-extract/two-pass-pixel-bridge.ts");
        const { createPinnedPageReplay } =
          await import("/lib/trace/record-extract/pinned-page-replay.ts");
        const { snapshotPdfOperators } = await import("/lib/trace/record-extract/read-adapter.ts");
        const { collectPageStructure } = await import("/lib/trace/record-extract/pdf-structure.ts");
        const { closedCells, cellBox } = await import("/lib/trace/record-extract/ruled-layout.ts");
        const assets = "/trace-pdfjs/6.3.289/";
        const pdfjs = await import(assets + "pdf.mjs");
        pdfjs.GlobalWorkerOptions.workerSrc = assets + "pdf.worker.mjs";
        const response = await fetch("/tests/fixtures/record-extract/pdf/" + name);
        if (!response.ok) throw Error("FIXTURE PREREQUISITE: public marker PDF missing");
        const bytes = await response.arrayBuffer();
        context.sha256 = Array.from(
          new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
          (b) => b.toString(16).padStart(2, "0"),
        ).join("");
        const load = () =>
          pdfjs.getDocument({
            data: new Uint8Array(bytes.slice(0)),
            fontExtraProperties: true,
            isEvalSupported: false,
            verbosity: 0,
            cMapUrl: assets + "cmaps/",
            cMapPacked: true,
            standardFontDataUrl: assets + "standard_fonts/",
            wasmUrl: assets + "wasm/",
            iccUrl: assets + "iccs/",
          });
        // Test-only realm intrinsics, captured before bridge construction.
        const nativePath = globalThis.Path2D;
        const proto = CanvasRenderingContext2D.prototype;
        const rasterNative = Object.fromEntries(
          [
            "stroke",
            "fillRect",
            "getImageData",
            "getTransform",
            "setTransform",
            "getLineDash",
            "setLineDash",
          ].map((key) => [key, proto[key]]),
        );
        const stateKeys = [
          "lineWidth",
          "lineCap",
          "lineJoin",
          "miterLimit",
          "lineDashOffset",
          "strokeStyle",
          "fillStyle",
          "globalAlpha",
          "globalCompositeOperation",
          "filter",
          "shadowColor",
          "shadowBlur",
          "shadowOffsetX",
          "shadowOffsetY",
        ];
        const stateAccess = new Map(
          stateKeys.map((key) => [key, Object.getOwnPropertyDescriptor(proto, key)]),
        );
        // Capture FontFace boundary BEFORE loading either independent document.
        const bridge = createTwoPassPixelBridge(document),
          loading = load(),
          baselineLoading = load();
        const native = [],
          packets = [],
          frames = [],
          canvases = [];
        globalThis.__MARKER_NATIVE__ = native;
        globalThis.__MARKER_PACKETS__ = packets;
        const report = { kind, context };
        const contactNative = [];
        if (glyphContactProbe) {
          globalThis.__MARKER_GLYPH_CONTACT_NATIVE__ = (event) => {
            try {
              if (!event?.glyph) throw Error("PUBLIC_CONTACT_NATIVE_GLYPH_MISSING");
              if (event.kind !== "fill" && event.kind !== "stroke")
                throw Error("PUBLIC_CONTACT_NATIVE_KIND_UNKNOWN");
              if (event.glyph.unicode !== "M") return;
              if (contactNative.length >= 16) throw Error("PUBLIC_CONTACT_NATIVE_OVERFLOW");
              contactNative.push({
                pass: canvases.length,
                operatorOrder: event.operatorOrder,
                glyphOrdinal: event.glyphOrdinal,
                callOrdinal: event.callOrdinal,
                kind: event.kind === "fill" ? "text-fill" : "text-stroke",
                glyph: { ...event.glyph },
                args: [...event.args],
              });
            } catch (error) {
              report.contactObservationError = String(error?.message ?? error);
            }
          };
        }
        const layeredReject = ["clip-marker", "mixed-path"].includes(kind);
        if (layeredReject)
          report.observationRejection = {
            bridgeReturned: false,
            inspectionCalled: false,
            targetCalls: [],
            clips: [],
          };
        const groupTrace = { events: [], native: [], overflow: false };
        const groupContexts = new WeakMap(),
          groupKeys = new WeakMap();
        let groupSequence = 0,
          nextGroup = 0;
        globalThis.__MARKER_GROUP_EVENT__ = (stage, actual, key, detail) => {
          const sequence = ++groupSequence;
          const pass = actual ? groupContexts.get(actual) : undefined;
          if (stage === "native-end") {
            if (pass !== undefined) {
              const row = (groupTrace.native[pass - 1] ??= { pass, count: 0, last: 0 });
              row.count++;
              row.last = sequence;
            }
            return;
          }
          if (key && !groupKeys.has(key)) groupKeys.set(key, ++nextGroup);
          if (groupTrace.events.length >= 128) {
            groupTrace.overflow = true;
            return;
          }
          const publicDetail = {};
          for (const field of [
            "finalReference",
            "dimension",
            "index",
            "expected",
            "actual",
            "start",
            "length",
            "message",
          ]) {
            const value = detail?.[field];
            if (typeof value === "boolean" || (typeof value === "number" && Number.isFinite(value)))
              publicDetail[field] = value;
            else if (typeof value === "string") publicDetail[field] = value.slice(0, 240);
          }
          if (Array.isArray(detail?.memberIds)) {
            publicDetail.memberIds = detail.memberIds.slice(0, 256).filter(Number.isSafeInteger);
            publicDetail.memberIdsTruncated = detail.memberIds.length > 256;
          }
          if (detail?.canvas)
            publicDetail.sameCanvas =
              detail.canvas === actual?.canvas && detail.canvas === canvases[pass - 1];
          groupTrace.events.push({
            stage,
            sequence,
            pass,
            group: key ? groupKeys.get(key) : undefined,
            width: actual?.canvas.width,
            height: actual?.canvas.height,
            ...publicDetail,
          });
        };

        const stateDiagnostics = [];
        globalThis.__MARKER_STATE_SNAPSHOT__ = (stage, actual, mirror, descriptors, stored) => {
          if (!globalThis.__MARKER_PUBLIC_DIAGONAL__ || stateDiagnostics.length >= 24) return;
          try {
            const bounded = (value) =>
              typeof value === "string"
                ? value.slice(0, 160)
                : typeof value === "number" || typeof value === "boolean" || value === null
                  ? value
                  : "[non-primitive]";
            const snapshot = (target) =>
              target === null
                ? null
                : Object.fromEntries(
                    ["font", "letterSpacing"].map((key) => {
                      const descriptor = descriptors.get(key);
                      const own = Object.getOwnPropertyDescriptor(target, key);
                      const value = descriptor?.get
                        ? Reflect.apply(descriptor.get, target, [])
                        : undefined;
                      return [
                        key,
                        {
                          nativeType: typeof value,
                          nativeValue: bounded(value),
                          ownKind: !own ? "absent" : "value" in own ? "data" : "accessor",
                          ownValueType: own && "value" in own ? typeof own.value : null,
                          ownValue: own && "value" in own ? bounded(own.value) : null,
                        },
                      ];
                    }),
                  );
            stateDiagnostics.push({
              stage,
              source: { ...globalThis.__MARKER_PUBLIC_DIAGONAL__ },
              actual: snapshot(actual),
              mirror: snapshot(mirror),
              stored: stored
                ? { font: bounded(stored.font), letterSpacing: bounded(stored.letterSpacing) }
                : null,
            });
          } catch (error) {
            stateDiagnostics.push({
              stage: "test-hook:state-snapshot-error",
              at: stage,
              message: String(error?.message ?? error).slice(0, 240),
            });
          }
        };
        let baselineRGBA;
        const rasterDiagnostic = {
          kind: "unclipped diagnostic",
          clipVerified: false,
          productBudgetGuarantee: false,
          maxRasters: 6,
          rasters: [],
          comparisons: [],
          released: true,
        };
        let diagonalRasterAttempted = false;
        globalThis.__MARKER_DIAGONAL_RASTER__ = (event) => {
          if (
            diagonalRasterAttempted ||
            event.method !== "stroke" ||
            event.geometry?.segments.length !== 1
          )
            return;
          const segment = event.geometry.segments[0];
          if (segment.x0 === segment.x1 || segment.y0 === segment.y1) return;
          diagonalRasterAttempted = true;
          // Diagnostic exceptions are retained here, never fed into product
          // input.fail(), nor used as an admission or full-page equality proof.
          try {
            if (event.args.length !== 1 || !(event.args[0] instanceof nativePath))
              throw Error("EXPLICIT_NATIVE_PATH2D_REQUIRED");
            const originalPath = event.args[0],
              clonePath = new nativePath(originalPath);
            const actualState = Object.fromEntries(
              stateKeys.map((key) => {
                const descriptor = stateAccess.get(key);
                if (!descriptor?.get || !descriptor?.set)
                  throw Error("NATIVE_STATE_ACCESSOR_REQUIRED");
                return [key, Reflect.apply(descriptor.get, event.context, [])];
              }),
            );
            const m = Reflect.apply(rasterNative.getTransform, event.context, []);
            const transform = [m.a, m.b, m.c, m.d, m.e, m.f];
            const dash = Reflect.apply(rasterNative.getLineDash, event.context, []);
            const width = event.context.canvas.width,
              height = event.context.canvas.height,
              pixel = 384944;
            if (width * height > 8000000 || pixel >= width * height)
              throw Error("PUBLIC_DIAGNOSTIC_SIZE");
            Object.assign(rasterDiagnostic, {
              source: { ...event.source },
              width,
              height,
              pixel,
              actualState,
              transform,
              dash,
              clonedDistinct: clonePath !== originalPath,
            });
            for (const [background, rgba] of [
              ["transparent", [0, 0, 0, 0]],
              ["white", [255, 255, 255, 255]],
              ["black", [0, 0, 0, 255]],
            ]) {
              const pair = [];
              for (const [pathKind, path] of [
                ["original", originalPath],
                ["native-clone", clonePath],
              ]) {
                const canvas = document.createElement("canvas");
                canvas.width = width;
                canvas.height = height;
                try {
                  const c = canvas.getContext("2d", { willReadFrequently: true });
                  if (background !== "transparent") {
                    Reflect.apply(stateAccess.get("fillStyle").set, c, [background]);
                    Reflect.apply(rasterNative.fillRect, c, [0, 0, width, height]);
                  }
                  for (const key of stateKeys)
                    Reflect.apply(stateAccess.get(key).set, c, [actualState[key]]);
                  Reflect.apply(rasterNative.setLineDash, c, [dash]);
                  Reflect.apply(rasterNative.setTransform, c, transform);
                  const got = Reflect.apply(rasterNative.getTransform, c, []);
                  const copiedTransform = [got.a, got.b, got.c, got.d, got.e, got.f];
                  const copiedDash = Reflect.apply(rasterNative.getLineDash, c, []);
                  const mismatch = stateKeys.filter(
                    (key) =>
                      !Object.is(Reflect.apply(stateAccess.get(key).get, c, []), actualState[key]),
                  );
                  const transformExact = copiedTransform.every((v, i) => v === transform[i]);
                  const dashExact =
                    copiedDash.length === dash.length && copiedDash.every((v, i) => v === dash[i]);
                  if (mismatch.length || !transformExact || !dashExact)
                    throw Error(
                      "SCRATCH_NATIVE_STATE_NOT_EXACT:" +
                        JSON.stringify({ mismatch, transformExact, dashExact }),
                    );
                  Reflect.apply(rasterNative.stroke, c, [path]);
                  const data = Reflect.apply(rasterNative.getImageData, c, [
                    0,
                    0,
                    width,
                    height,
                  ]).data;
                  let supportCount = 0;
                  for (let i = 0; i < data.length; i += 4)
                    if (
                      background === "transparent"
                        ? data[i + 3] !== 0
                        : [0, 1, 2, 3].some((k) => data[i + k] !== rgba[k])
                    )
                      supportCount++;
                  rasterDiagnostic.rasters.push({
                    background,
                    pathKind,
                    stateExact: true,
                    supportDefinition:
                      background === "transparent"
                        ? "nonzero alpha"
                        : "difference from background RGBA",
                    supportCount,
                    pixelRGBA: Array.from(data.slice(pixel * 4, pixel * 4 + 4)),
                  });
                  pair.push(data);
                } finally {
                  canvas.width = canvas.height = 0;
                  rasterDiagnostic.released &&= canvas.width === 0 && canvas.height === 0;
                }
              }
              let differingPixels = 0,
                differingChannels = 0;
              for (let i = 0; i < pair[0].length; i += 4) {
                let different = false;
                for (let k = 0; k < 4; k++)
                  if (pair[0][i + k] !== pair[1][i + k]) {
                    differingChannels++;
                    different = true;
                  }
                if (different) differingPixels++;
              }
              rasterDiagnostic.comparisons.push({
                background,
                differingPixels,
                differingChannels,
                fullRGBAEqual: differingChannels === 0,
              });
            }
          } catch (error) {
            rasterDiagnostic.error = String(error?.message ?? error).slice(0, 500);
          }
        };
        const diagnostics = [],
          filterTail = [];
        let phase = "load";
        globalThis.__MARKER_FILTER_STATE__ = (state) => {
          if (filterTail.length === 6) filterTail.shift();
          filterTail.push({ ...state, phase });
        };
        globalThis.__MARKER_DIAGNOSTIC__ = (stage, error, detail) => {
          if (diagnostics.length >= 12) return;
          diagnostics.push({
            stage,
            phase,
            message: String(error?.message ?? error).slice(0, 240),
            stack: String(error?.stack ?? "")
              .split("\n")
              .slice(0, 9)
              .join("\n")
              .slice(0, 2200),
            completedFrames: frames.length,
            nativeCalls: native.length,
            packets: packets.length,
            lastSource: native.at(-1)?.source ?? null,
            filterTail: filterTail.map((row) => ({ ...row })),
            geometryStage: globalThis.__MARKER_GEOMETRY_STAGE__ ?? null,
            detail: detail ?? null,
          });
        };
        try {
          phase = "independent-baseline";
          const baselinePdf = await baselineLoading.promise;
          const baselinePage = await baselinePdf.getPage(2);
          const baselineViewport = baselinePage.getViewport({ scale: 1 });
          const baselineCanvas = document.createElement("canvas");
          baselineCanvas.width = Math.ceil(baselineViewport.width);
          baselineCanvas.height = Math.ceil(baselineViewport.height);
          try {
            const c = baselineCanvas.getContext("2d", { willReadFrequently: true });
            if (!c) throw Error("BASELINE PREREQUISITE: native 2D context missing");
            await baselinePage.render({
              canvas: baselineCanvas,
              canvasContext: c,
              viewport: baselineViewport,
            }).promise;
            baselineRGBA = new Uint8ClampedArray(
              c.getImageData(0, 0, baselineCanvas.width, baselineCanvas.height).data,
            );
            report.baseline = {
              width: baselineCanvas.width,
              height: baselineCanvas.height,
              bytes: baselineRGBA.length,
              finiteRGBA: baselineRGBA.length > 0 && baselineRGBA.every(Number.isFinite),
              hasInk: baselineRGBA.some((v, i) => i % 4 !== 3 && v < 255),
              beforeObservation: true,
              independentDocument: true,
            };
          } finally {
            baselineCanvas.width = baselineCanvas.height = 0;
            report.baselineReleased = baselineCanvas.width === 0 && baselineCanvas.height === 0;
          }
          phase = "source-prerequisites";
          const pdf = await loading.promise,
            pdfPage = await pdf.getPage(2);
          const viewport = pdfPage.getViewport({ scale: 1 }),
            raw = await pdfPage.getOperatorList();
          const source = snapshotPdfOperators(raw, pdfjs.OPS.constructPath);
          report.sourcePremise = {
            operatorCount: source.fnArray.length,
            argumentCount: source.argsArray.length,
            strokeOperators: source.fnArray.filter(
              (op, i) =>
                op === pdfjs.OPS.constructPath && source.argsArray[i][0] === pdfjs.OPS.stroke,
            ).length,
          };
          if (layeredReject) {
            const evidence = report.observationRejection;
            evidence.subsetFailures = [];
            let subsetCheck;
            globalThis.__MARKER_LAYER_SUBSET__ = (stage, detail) => {
              if (stage === "before")
                subsetCheck = { channel: detail.channel, source: { ...detail.source } };
              else if (evidence.subsetFailures.length < 1)
                evidence.subsetFailures.push({
                  ...subsetCheck,
                  pixel: detail.pixel,
                  member: detail.member,
                  compared: detail.compared,
                });
            };
            globalThis.__MARKER_LAYER_CLIP__ = (event) => {
              if (event.kind !== "clip") return;
              if (evidence.clips.length >= 16) {
                evidence.overflow = true;
                return;
              }
              const order = event.operatorOrder,
                path = source.argsArray[order];
              const previous = source.fnArray[order - 1];
              evidence.clips.push({
                pass: canvases.length,
                order,
                sourceOp: source.fnArray[order],
                sourceConsume:
                  source.fnArray[order] === pdfjs.OPS.constructPath &&
                  path[0] === pdfjs.OPS.endPath,
                sourceRule:
                  previous === pdfjs.OPS.eoClip
                    ? "evenodd"
                    : previous === pdfjs.OPS.clip
                      ? "nonzero"
                      : null,
                commands: Array.from(path[1][0]),
                bounds: Array.from(path[2]),
                argCount: event.args.length,
                nativePath: event.args[0] instanceof nativePath,
                nativeRule: event.args[1],
              });
            };
            globalThis.__MARKER_LAYER_NATIVE__ = (stage, event) => {
              if (
                event.method !== "stroke" ||
                !event.geometry?.segments.some((v) => v.x0 !== v.x1 && v.y0 !== v.y1)
              )
                return;
              if (evidence.targetCalls.length >= 8) {
                evidence.overflow = true;
                return;
              }
              const c = event.context,
                m = c.getTransform(),
                order = event.source.operatorOrder;
              evidence.targetCalls.push({
                stage,
                pass: canvases.length,
                source: { ...event.source },
                geometry: event.geometry,
                argCount: event.args.length,
                nativePath: event.args[0] instanceof nativePath,
                sourceStroke:
                  source.fnArray[order] === pdfjs.OPS.constructPath &&
                  source.argsArray[order][0] === pdfjs.OPS.stroke,
                commands: [...source.argsArray[order][1][0]],
                bounds: [...source.argsArray[order][2]],
                actual: {
                  strokeStyle: c.strokeStyle,
                  nativeLineWidth: c.lineWidth,
                  lineCap: c.lineCap,
                  lineJoin: c.lineJoin,
                  miterLimit: c.miterLimit,
                  dash: c.getLineDash(),
                  dashOffset: c.lineDashOffset,
                  nativeTransform: [m.a, m.b, m.c, m.d, m.e, m.f],
                },
              });
            };
            evidence.sourceClipOps = source.fnArray.flatMap((op, order) =>
              op === pdfjs.OPS.clip || op === pdfjs.OPS.eoClip ? [order] : [],
            );
          }
          const eraseOnly = kind === "marker-erase" || kind === "border-erase";
          const eraseCalls = [],
            eraseStrokes = [],
            erasePending = new WeakMap();
          if (eraseOnly) {
            // Test-observer reads only: these extra snapshots are not included in,
            // or evidence for, the product's read/peak budget guarantees.
            globalThis.__MARKER_LAYER_NATIVE__ = (stage, event) => {
              try {
                if (!event.source) return;
                const c = event.context,
                  pass = canvases.length;
                if (stage === "before" && event.method === "stroke")
                  eraseStrokes.push({
                    pass,
                    source: { ...event.source },
                    geometry: event.geometry,
                  });
                if (event.method !== "fill" || c.fillStyle !== "#ffffff") return;
                if (stage === "before") {
                  erasePending.set(event, {
                    pass,
                    source: { ...event.source },
                    nativePath: event.args[0] instanceof nativePath,
                    argCount: event.args.length,
                    rule: event.args[1],
                    before: Reflect.apply(rasterNative.getImageData, c, [
                      0,
                      0,
                      c.canvas.width,
                      c.canvas.height,
                    ]).data,
                  });
                } else {
                  const pending = erasePending.get(event);
                  if (!pending) throw Error("ERASE_NATIVE_BEFORE_MISSING");
                  erasePending.delete(event);
                  const after = Reflect.apply(rasterNative.getImageData, c, [
                    0,
                    0,
                    c.canvas.width,
                    c.canvas.height,
                  ]).data;
                  const whitened = [];
                  for (let i = 0; i < after.length; i += 4)
                    if (
                      pending.before[i + 3] === 255 &&
                      pending.before[i] < 255 &&
                      pending.before[i] === pending.before[i + 1] &&
                      pending.before[i] === pending.before[i + 2] &&
                      after[i] === 255 &&
                      after[i + 1] === 255 &&
                      after[i + 2] === 255 &&
                      after[i + 3] === 255
                    )
                      whitened.push(i / 4);
                  eraseCalls.push({
                    pass: pending.pass,
                    source: pending.source,
                    nativePath: pending.nativePath,
                    argCount: pending.argCount,
                    rule: pending.rule,
                    whitened,
                  });
                }
              } catch (error) {
                report.eraseObservationError = String(error.message);
              }
            };
          }
          const refs = new Set();
          source.fnArray.forEach((op, i) => {
            if (op === pdfjs.OPS.setFont) refs.add(source.argsArray[i][0]);
          });
          await Promise.all(
            [...refs].map((id) => new Promise((done) => pdfPage.commonObjs.get(id, done))),
          );
          const signal = new AbortController().signal;
          const replay = createPinnedPageReplay({
            page: pdfPage,
            source,
            OPS: pdfjs.OPS,
            viewport,
            signal,
          });
          let structure;
          phase = "observePage";
          report.observationStarted = true;
          const output = await bridge.observePage({
            operators: source,
            OPS: pdfjs.OPS,
            viewport,
            signal,
            supportedPaints: "fill-and-stroke",
            supportedClips: "rectangular-end-path",
            supportedGeometry: "source-paths",
            resolveFont: (id) => pdfPage.commonObjs.get(id),
            render({ canvas, context, operationsFilter }) {
              phase = "render:" + (frames.length + 1);
              canvases.push(canvas);
              groupContexts.set(context, canvases.length);
              globalThis.__MARKER_GROUP_EVENT__("render-start", context);
              const task = replay.render({ canvas, context, operationsFilter });
              return {
                cancel: () => task.cancel(),
                promise: task.promise
                  .then(() => {
                    globalThis.__MARKER_GROUP_EVENT__("render-complete", context);
                    frames.push(
                      new Uint8ClampedArray(
                        context.getImageData(0, 0, canvas.width, canvas.height).data,
                      ),
                    );
                  })
                  .catch((error) => {
                    globalThis.__MARKER_DIAGNOSTIC__("render:promise", error);
                    throw error;
                  }),
              };
            },
            getTextPaints() {
              phase = "getTextPaints";
              try {
                structure = collectPageStructure(
                  source,
                  {
                    page: 2,
                    width: viewport.width,
                    height: viewport.height,
                    transform: viewport.transform,
                  },
                  pdfjs.OPS,
                  replay.getRecordedBBoxes(),
                  { sourceRules: true },
                );
                if (layeredReject)
                  report.observationRejection.hazards = structure.hazards.map((h) => ({
                    ...h,
                    bbox: [...h.bbox],
                  }));
                return structure.textPaints ?? [];
              } catch (error) {
                globalThis.__MARKER_DIAGNOSTIC__("getTextPaints:callback", error);
                throw error;
              }
            },
          });
          if (layeredReject) report.observationRejection.bridgeReturned = true;
          report.fullRGBA =
            frames.length === 2 &&
            frames.every(
              (f) => f.length === baselineRGBA.length && f.every((v, i) => v === baselineRGBA[i]),
            );
          report.passes = frames.length;
          report.finalFrameVerified = output.pixels.finalFrameVerified;
          if (bridgeOnly) {
            // Bridge completion only; no marker inspection, cells or reader policy.
            report.nativeDiagonalCalls = native.filter((n) =>
              n.geometry?.segments.some((s) => s.x0 !== s.x1 && s.y0 !== s.y1),
            ).length;
            return report;
          }
          phase = "source-native-joins";
          const pixels = output.pixels,
            geometry = pixels.geometry(),
            rows = pixels.assessments;
          const diagonals = geometry.filter((g) =>
            g.segments.some((s) => s.x0 !== s.x1 && s.y0 !== s.y1),
          );
          // Redraw negatives deliberately contain two diagonal paint identities.
          const marker = diagonals[0];
          if (!marker) throw Error("SOURCE PREREQUISITE: diagonal source/native join missing");
          const cells = closedCells(2, structure.rules, output.layoutItems);
          if (!cells) throw Error("SOURCE PREREQUISITE: closed cells not reconstructed");
          const tiles = cells.filter(
            (c) =>
              c.x0 >= 0.24 &&
              c.x1 <= (kind.startsWith("cell-") ? 0.52 : 0.64) &&
              c.y0 === 0.485 &&
              c.y1 === 0.53,
          );
          // These are actual reconstructed source cells, not fixture-supplied boxes.
          const boxes = tiles.map(cellBox),
            packet = packets.find((p) => p.source.paintId === marker.paintId);
          const markerNative = native.filter(
            (n) =>
              n.source.operatorOrder === marker.operatorOrder &&
              n.source.callOrdinal === marker.callOrdinal,
          );
          if (eraseOnly) {
            const targetCandidates =
              kind === "marker-erase"
                ? [marker]
                : geometry.filter(
                    (g) =>
                      g.segments.length > 0 &&
                      g.segments.every((v) => v.x0 === v.x1 || v.y0 === v.y1),
                  );
            report.eraseOnly = {
              diagonalCount: diagonals.length,
              passes: [1, 2].map((pass) => {
                for (const fill of eraseCalls.filter((v) => v.pass === pass)) {
                  const white = new Set(fill.whitened);
                  for (const target of targetCandidates) {
                    const support = packets.find(
                      (p) => p.source.paintId === target.paintId,
                    )?.support;
                    const stroke = eraseStrokes.find(
                      (v) =>
                        v.pass === pass &&
                        v.source.operatorOrder === target.operatorOrder &&
                        v.source.callOrdinal === target.callOrdinal,
                    );
                    if (
                      !support ||
                      !stroke ||
                      stroke.source.operatorOrder >= fill.source.operatorOrder
                    )
                      continue;
                    const pixel = support.find(
                      (at) =>
                        white.has(at) &&
                        [0, 1, 2, 3].every((channel) => frames[pass - 1][at * 4 + channel] === 255),
                    );
                    if (pixel === undefined) continue;
                    const order = fill.source.operatorOrder;
                    return {
                      pass,
                      pixel,
                      targetPaintId: target.paintId,
                      strokeSource: stroke.source,
                      fillSource: fill.source,
                      sourceStroke:
                        source.fnArray[target.operatorOrder] === pdfjs.OPS.constructPath &&
                        source.argsArray[target.operatorOrder][0] === pdfjs.OPS.stroke,
                      sourceFill:
                        source.fnArray[order] === pdfjs.OPS.constructPath &&
                        [pdfjs.OPS.fill, pdfjs.OPS.eoFill].includes(source.argsArray[order][0]),
                      nativePath: fill.nativePath,
                      nativeFillRule:
                        fill.argCount ===
                          (source.argsArray[order][0] === pdfjs.OPS.eoFill ? 2 : 1) &&
                        (fill.argCount === 1 || fill.rule === "evenodd"),
                      strokeGeometryMatches:
                        JSON.stringify(stroke.geometry?.segments) ===
                          JSON.stringify(target.segments) &&
                        JSON.stringify(stroke.geometry?.pen) === JSON.stringify(target.pen),
                      laterTargetStrokes: eraseStrokes.filter(
                        (v) =>
                          v.pass === pass &&
                          v.source.operatorOrder > fill.source.operatorOrder &&
                          JSON.stringify(v.geometry?.segments) === JSON.stringify(target.segments),
                      ).length,
                      whitenedCount: fill.whitened.length,
                    };
                  }
                }
                return null;
              }),
            };
          }
          const glyphRows = rows.filter((r) => r.source.kind.startsWith("text-"));
          const glyphPackets = packets.filter((p) => p.source.kind.startsWith("text-"));
          const final = frames[1];
          const textSupport = new Set(glyphPackets.flatMap((p) => p.support));
          const glyphEvidence = glyphRows.map((row) => {
            const matches = glyphPackets.filter((p) => p.source.paintId === row.paintId);
            const p = matches[0];
            const sourceKeys = ["paintId", "operatorOrder", "callOrdinal", "glyphOrdinal", "kind"];
            return {
              source: row.source,
              matched:
                matches.length === 1 &&
                glyphPackets.length === glyphRows.length &&
                Object.keys(p.source).length === sourceKeys.length &&
                Object.keys(row.source).length === sourceKeys.length &&
                sourceKeys.every((key) => p.source[key] === row.source[key]),
              effectiveVerified: row.verified || pixels.composedText(row.paintId) === true,
              clipLoss: row.clipLoss,
              boundaryContact: row.boundaryContact,
              occludedSameColor: row.occludedSameColor,
              support: p?.support.length ?? null,
              changed: p?.changed.length ?? null,
              // Actual before/after grayscale change, with a retained final pixel.
              // This witness complements, not replaces, the full contribution contract.
              retainedActualChange:
                p?.darkened.some(
                  ([at, before, after]) =>
                    before > after &&
                    final[at * 4] === after &&
                    final[at * 4 + 1] === after &&
                    final[at * 4 + 2] === after &&
                    final[at * 4 + 3] === 255,
                ) ?? false,
            };
          });
          Object.assign(report, {
            passes: frames.length,
            finalFrameVerified: pixels.finalFrameVerified,
            marker,
            markerNative,
            markerAssessment: rows.find((r) => r.paintId === marker.paintId),
            sourceSinglePaint:
              source.fnArray[marker.operatorOrder] === pdfjs.OPS.constructPath &&
              source.argsArray[marker.operatorOrder][0] === pdfjs.OPS.stroke,
            // Native style is NOT claimed to be a separately parsed source color.
            markerNativeStyle: markerNative[0]?.actual.strokeStyle,
            borderNativeStyles: [
              ...new Set(
                native
                  .filter((n) => n.geometry?.segments.every((s) => s.x0 === s.x1 || s.y0 === s.y1))
                  .map((n) => n.actual.strokeStyle),
              ),
            ],
            tiles: tiles.map((c) => ({
              x0: c.x0,
              y0: c.y0,
              x1: c.x1,
              y1: c.y1,
              text: c.items.map((i) => i.text).join(""),
            })),
            glyphEvidence,
            glyphCount: output.glyphs.length,
            markerPacket: packet
              ? {
                  source: packet.source,
                  support: packet.support.length,
                  clipped: packet.clipped.length,
                  changed: packet.changed.length,
                  globalTextOverlap: packet.support.filter((p) => textSupport.has(p)).length,
                }
              : null,
            hasCapability: typeof pixels.inspectMarker === "function",
          });
          if (glyphContactProbe) {
            const markerAlpha = new Set(packet?.support ?? []);
            report.glyphContact = {
              // These are bridge-reported native-alpha observations, never
              // fixture boxes or actual-change/D pixels. afterNative provenance
              // is a bridge event, not independent canvas-call interception.
              // These records confer no marker authority.
              markerSource: packet?.source,
              markerSourceJoined:
                packet?.source.operatorOrder === marker.operatorOrder &&
                packet?.source.callOrdinal === marker.callOrdinal &&
                packet?.source.kind === "geometry-stroke",
              contacts: glyphPackets.flatMap((p) => {
                const intersection = p.support.filter((at) => markerAlpha.has(at));
                if (!intersection.length) return [];
                const glyph = output.glyphs.find(
                  (g) =>
                    g.operatorOrder === p.source.operatorOrder &&
                    g.glyphOrdinal === p.source.glyphOrdinal,
                );
                const nativeCalls = contactNative.filter(
                  (n) =>
                    n.operatorOrder === p.source.operatorOrder &&
                    n.glyphOrdinal === p.source.glyphOrdinal &&
                    n.callOrdinal === p.source.callOrdinal &&
                    n.kind === p.source.kind,
                );
                return [
                  {
                    source: p.source,
                    glyph: glyph && {
                      operatorOrder: glyph.operatorOrder,
                      glyphOrdinal: glyph.glyphOrdinal,
                      unicode: glyph.unicode,
                      fontChar: glyph.fontChar,
                      fontRef: glyph.fontRef,
                    },
                    sourceShowText: source.fnArray[p.source.operatorOrder] === pdfjs.OPS.showText,
                    nativeCalls,
                    alphaIntersection: intersection.length,
                    witness: intersection[0],
                  },
                ];
              }),
            };
          }
          if (kind.startsWith("cell-neighbor-")) {
            const neighbor = diagonals[1];
            const neighborPacket = packets.find((p) => p.source.paintId === neighbor?.paintId);
            const firstSupport = new Set(packet?.support ?? []);
            report.neighbor = {
              diagonalCount: diagonals.length,
              geometry: neighbor,
              sourceSinglePaint:
                !!neighbor &&
                source.fnArray[neighbor.operatorOrder] === pdfjs.OPS.constructPath &&
                source.argsArray[neighbor.operatorOrder][0] === pdfjs.OPS.stroke,
              native: native.filter(
                (n) =>
                  !!neighbor &&
                  n.source.operatorOrder === neighbor.operatorOrder &&
                  n.source.callOrdinal === neighbor.callOrdinal &&
                  n.source.kind === "geometry-stroke",
              ),
              cells: cells
                .filter((c) => c.x0 >= 0.24 && c.x1 <= 0.64 && c.y0 === 0.485 && c.y1 === 0.53)
                .map((c) => ({
                  x0: c.x0,
                  x1: c.x1,
                  y0: c.y0,
                  y1: c.y1,
                  text: c.items.map((i) => i.text).join(""),
                })),
              nativeSupportContact:
                neighborPacket?.support.filter((p) => firstSupport.has(p)).length ?? null,
              globalTextOverlap:
                neighborPacket?.support.filter((p) => textSupport.has(p)).length ?? null,
              changed: neighborPacket?.changed.length ?? null,
              hazards: structure.hazards.filter((h) => h.reason === "diagonal_stroke"),
            };
          }
          // No fallback, mock receipt, capsule or caller boolean can satisfy capability.
          if (report.hasCapability) {
            try {
              // Invoke live getters now, before bridge disposal. This plain copy
              // is report data only; the independent reader obtains its own proof.
              if (layeredReject) report.observationRejection.inspectionCalled = true;
              report.inspection = structuredClone(pixels.inspectMarker(marker.paintId, boxes));
            } catch (error) {
              report.inspectionError = error.message;
            }
          }
        } catch (error) {
          globalThis.__MARKER_DIAGNOSTIC__("harness:catch", error);
          report.prerequisiteError = error.message;
          report.failurePhase = phase;
        } finally {
          if (layeredReject) {
            report.observationRejection.completedFrames = frames.length;
            report.observationRejection.firstFrameEqualsBaseline =
              !!baselineRGBA &&
              !!frames[0] &&
              frames[0].length === baselineRGBA.length &&
              frames[0].every((v, i) => v === baselineRGBA[i]);
          }
          report.groupTrace = groupTrace;
          report.diagnostics = diagnostics;
          report.stateDiagnostics = stateDiagnostics;
          report.rasterDiagnostic = rasterDiagnostic;
          report.nativeDiagonalCalls = native.filter((n) =>
            n.geometry?.segments.some((s) => s.x0 !== s.x1 && s.y0 !== s.y1),
          ).length;
          bridge.dispose();
          report.released = canvases.every((c) => c.width === 0 && c.height === 0);
          await loading.destroy();
          await baselineLoading.destroy();
          delete globalThis.__MARKER_LAYER_SUBSET__;
          delete globalThis.__MARKER_LAYER_NATIVE__;
          delete globalThis.__MARKER_LAYER_CLIP__;
          delete globalThis.__MARKER_GROUP_EVENT__;
          delete globalThis.__MARKER_NATIVE__;
          delete globalThis.__MARKER_GLYPH_CONTACT_NATIVE__;
          delete globalThis.__MARKER_PACKETS__;
          delete globalThis.__MARKER_DIAGNOSTIC__;
          delete globalThis.__MARKER_FILTER_STATE__;
          delete globalThis.__MARKER_GEOMETRY_STAGE__;
          delete globalThis.__MARKER_DIAGONAL_RASTER__;
          delete globalThis.__MARKER_PUBLIC_DIAGONAL__;
          delete globalThis.__MARKER_STATE_SNAPSHOT__;
        }
        // A verified bridge inspection is NOT reader authority. Exercise the real
        // reader/registry/parser, without replacing or clearing any hazard.
        if (
          layeredReject ||
          (!report.prerequisiteError &&
            (registryOnly ||
              (accept && report.inspection?.status === "verified") ||
              kind === "cell-white-invisible" ||
              (kind === "cell-neighbor-intrusion" &&
                ["refuse", "unknown"].includes(report.inspection?.status))))
        ) {
          const { createObservedRecordReader } =
            await import("/lib/trace/record-extract/observed-read.ts");
          const reader = createObservedRecordReader(document, pdfjs),
            readerLoading = load();
          const disposalProbes = [];
          const readerCanvases = new Set();
          if (layeredReject) {
            report.layerReader = { registrations: 0, parseCalls: 0, renderCalls: 0 };
            globalThis.__MARKER_LAYER_READER_EVENT__ = (stage, canvas) => {
              if (stage === "registered") report.layerReader.registrations++;
              if (stage === "parse") report.layerReader.parseCalls++;
              if (stage === "render") {
                report.layerReader.renderCalls++;
                readerCanvases.add(canvas);
              }
            };
          }
          if (registryOnly) {
            report.registryProbe = { pages: 0, hazards: [] };
            globalThis.__MARKER_REGISTERED_PAGE__ = (page, ink) => {
              report.registryProbe.pages++;
              for (const hazard of page.structure.hazards) {
                if (hazard.reason !== "diagonal_stroke") continue;
                const row = {
                  page: page.page,
                  order: hazard.order,
                  reason: hazard.reason,
                  bbox: [...hazard.bbox],
                  pageFrozen: Object.isFrozen(page),
                  hazardFrozen: Object.isFrozen(hazard),
                  capability: typeof ink.hasUnsupportedSourceHazard === "function",
                };
                report.registryProbe.hazards.push(row);
                if (!row.capability) continue;
                // Real registered ink and final owned hazard; never inject a receipt,
                // mutate the page/registry, or replace the predicate's return value.
                try {
                  row.originalUnsupported = ink.hasUnsupportedSourceHazard(hazard);
                  row.copyUnsupported = ink.hasUnsupportedSourceHazard({
                    ...hazard,
                    bbox: [...hazard.bbox],
                  });
                  row.otherReasonUnsupported = ink.hasUnsupportedSourceHazard({
                    ...hazard,
                    bbox: [...hazard.bbox],
                    reason: "unknown-public-test-hazard",
                  });
                } catch (error) {
                  row.error = String(error?.message ?? error);
                }
                disposalProbes.push(() => {
                  try {
                    row.afterDisposeReturned = ink.hasUnsupportedSourceHazard(hazard);
                  } catch {
                    row.afterDisposeRejected = true;
                  }
                });
              }
            };
          }
          try {
            report.reader = await reader.read(
              await readerLoading.promise,
              { ...context, layoutVersion: "TRACE-auto-2", extractorVersion: "TRACE-extract-2" },
              new AbortController().signal,
            );
          } catch (error) {
            report.readerError = error.message;
          } finally {
            await reader.destroy();
            if (layeredReject) {
              report.layerReader.canvasCount = readerCanvases.size;
              report.layerReader.released = [...readerCanvases].every(
                (c) => c.width === 0 && c.height === 0,
              );
            }
            delete globalThis.__MARKER_LAYER_READER_EVENT__;
            for (const probe of disposalProbes) probe();
            delete globalThis.__MARKER_REGISTERED_PAGE__;
            await readerLoading.destroy();
          }
        }
        return report;
      },
      {
        name: markerObservationFilename(kind),
        kind,
        accept,
        bridgeOnly,
        registryOnly,
        glyphContactProbe,
        context: { ...markerObservationFixture(kind).context },
      },
    );
    assert.deepEqual(external, [], "no external requests");
    assert.deepEqual(errors, [], "no browser page errors");
    const fixtureBytes = await readFile(
      resolve(root, "tests/fixtures/record-extract/pdf", markerObservationFilename(kind)),
    );
    assert.equal(
      result.context.sha256,
      createHash("sha256").update(fixtureBytes).digest("hex"),
      "fetched PDF bytes match the public local fixture",
    );
    return result;
  } finally {
    await page.close();
  }
}

test("P8 bridge-only cell-down completes two native passes with exact baseline RGBA", async () => {
  const value = await runPublic("cell-down", false, true);
  assert.equal(
    value.baseline?.independentDocument,
    true,
    "BASELINE PREREQUISITE: separate PDF doc",
  );
  assert.equal(value.baseline.beforeObservation, true);
  assert.equal(value.baseline.finiteRGBA, true);
  assert.equal(value.baseline.hasInk, true);
  assert.ok(value.baseline.width > 0 && value.baseline.height > 0);
  assert.equal(value.baseline.bytes, value.baseline.width * value.baseline.height * 4);
  assert.equal(value.baselineReleased, true);
  assert.ok(value.sourcePremise?.operatorCount > 0, "SOURCE PREREQUISITE: operators captured");
  assert.equal(value.sourcePremise.argumentCount, value.sourcePremise.operatorCount);
  assert.ok(value.sourcePremise.strokeOperators > 0, "SOURCE PREREQUISITE: stroke operators");
  assert.equal(
    value.observationStarted,
    true,
    "SOURCE/NATIVE PREREQUISITE: replay setup completed",
  );
  console.log(
    "PUBLIC_BRIDGE_BASELINE_PREREQUISITES=" +
      JSON.stringify({
        baseline: value.baseline,
        sha256: value.context.sha256,
        source: value.sourcePremise,
      }),
  );
  if (value.prerequisiteError) {
    console.log(
      "PUBLIC_BRIDGE_INTEGRATION_DIAGNOSTIC=" +
        JSON.stringify({
          error: value.prerequisiteError,
          phase: value.failurePhase,
          nativeDiagonalCalls: value.nativeDiagonalCalls,
          diagnostics: value.diagnostics,
          stateDiagnostics: value.stateDiagnostics,
        }),
    );
  }
  assert.equal(
    value.prerequisiteError,
    undefined,
    `BRIDGE INTEGRATION RED after independent native/source prerequisites: ${value.prerequisiteError}`,
  );
  assert.equal(value.passes, 2);
  assert.equal(value.nativeDiagonalCalls, 2, "actual diagonal stroke on both passes");
  assert.equal(
    value.fullRGBA,
    true,
    "both complete frames exactly equal independent native baseline",
  );
  assert.equal(value.finalFrameVerified, true);
  assert.equal(value.released, true);
});

function prerequisites(value, kind, accept) {
  assert.equal(
    value.prerequisiteError,
    undefined,
    `NATIVE/SOURCE PREREQUISITE (not marker RED): ${value.prerequisiteError}`,
  );
  assert.equal(
    value.fullRGBA,
    true,
    "NATIVE PREREQUISITE: both observed full frames equal independent native render",
  );
  assert.equal(value.passes, 2);
  assert.equal(value.finalFrameVerified, true);
  assert.equal(value.released, true);
  assert.equal(value.sourceSinglePaint, true);
  assert.ok(
    value.markerPacket?.support > 0,
    "NATIVE PREREQUISITE: complete actual marker support exists",
  );
  if (kind === "cell-white-invisible") {
    // Transparent-alpha support is not visible contribution on the actual white
    // backdrop. Only this deliberately invisible fixture requires zero change.
    assert.equal(
      value.markerPacket.changed,
      0,
      "NATIVE PREMISE: white marker changes no actual pixel",
    );
    assert.equal(value.markerPacket.support, value.markerPacket.clipped);
    assert.equal(value.markerNativeStyle, "#ffffff");
    assert.deepEqual(
      value.borderNativeStyles,
      ["#ffffff"],
      "all actual grid members share the invisible color",
    );
    assert.equal(value.markerPacket.globalTextOverlap, 0);
  } else {
    assert.ok(
      value.markerPacket.changed > 0,
      "NATIVE PREREQUISITE: marker actually changes pixels",
    );
  }
  assert.equal(value.markerNative.length, 2, "source identity joins both actual native calls");
  for (const row of value.markerNative) {
    assert.deepEqual(row.geometry.segments, value.marker.segments);
    const pen = row.geometry.pen;
    assert.equal(pen.sourceLineWidth, 0.525);
    assert.equal(pen.minimumDeviceStroke, true);
    for (const key of [
      "nativeLineWidth",
      "lineCap",
      "lineJoin",
      "miterLimit",
      "dash",
      "dashOffset",
      "nativeTransform",
    ])
      assert.deepEqual(row.actual[key], pen[key], `exact native pen ${key}`);
  }
  assert.equal(value.tiles.length, kind.startsWith("cell-") ? 1 : 2);
  for (const tile of value.tiles)
    assert.equal(tile.text, "", "source cells must actually be empty");
  if (value.tiles.length === 2) {
    const [a, b] = [...value.tiles].sort((a, b) => a.x0 - b.x0);
    assert.equal(a.x1, b.x0, "exact shared edge, no gap/overlap");
    assert.equal(a.y0, b.y0);
    assert.equal(a.y1, b.y1);
  }
  assert.ok(value.glyphEvidence.length > 0);
  for (const glyph of value.glyphEvidence) {
    assert.equal(glyph.matched, true, "glyph source/native identity");
    assert.ok(glyph.support > 0);
    assert.ok(glyph.changed > 0, "actual glyph native contribution");
    assert.equal(glyph.retainedActualChange, true, "actual glyph change retains a final witness");
    assert.equal(
      glyph.effectiveVerified,
      true,
      "complete glyph contribution assessment/composition",
    );
    assert.equal(glyph.clipLoss, 0);
    assert.equal(glyph.boundaryContact, false);
    assert.equal(glyph.occludedSameColor, 0);
  }
  if (kind.startsWith("cell-neighbor-")) {
    const n = value.neighbor;
    assert.equal(n.diagonalCount, 2);
    assert.equal(n.sourceSinglePaint, true);
    assert.ok(n.geometry.paintId > value.marker.paintId);
    assert.equal(n.native.length, 2);
    for (const row of n.native) {
      assert.deepEqual(row.geometry.segments, n.geometry.segments);
      assert.equal(row.actual.strokeStyle, value.markerNativeStyle);
      for (const key of [
        "nativeLineWidth",
        "lineCap",
        "lineJoin",
        "miterLimit",
        "dash",
        "dashOffset",
        "nativeTransform",
      ])
        assert.deepEqual(row.actual[key], row.geometry.pen[key]);
    }
    assert.equal(n.cells.length, 2, "two independently reconstructed closed source cells");
    const [a, b] = [...n.cells].sort((x, y) => x.x0 - y.x0);
    assert.equal(a.x1, b.x0);
    for (const cell of n.cells) assert.equal(cell.text, "");
    assert.ok(
      n.nativeSupportContact > 0,
      "real native support contact, not numeric fixture authority",
    );
    assert.ok(n.changed > 0);
    assert.equal(n.globalTextOverlap, 0);
    assert.equal(n.geometry.segments.length, 1);
    const t = n.geometry.segments[0],
      first = value.marker.segments[0];
    assert.deepEqual([first.x0, first.y0, first.x1, first.y1], [a.x0, a.y0, a.x1, a.y1]);
    if (accept) {
      assert.deepEqual([t.x0, t.y0, t.x1, t.y1], [b.x0, b.y1, b.x1, b.y0]);
    } else {
      assert.ok(
        t.x0 > a.x0 && t.x0 < a.x1 && t.y0 > a.y0 && t.y0 < a.y1,
        "intrusion starts inside first actual cell, not a registered opposite corner",
      );
      assert.equal(n.hazards.length, 2);
      for (const hazard of n.hazards) assert.deepEqual(hazard.bbox, [0, 0, 1, 1]);
    }
  }
  if (accept) {
    assert.equal(value.marker.segments.length, 1);
    assert.equal(
      value.markerPacket.globalTextOverlap,
      0,
      "all source glyph supports, not only visible text",
    );
    assert.equal(value.markerAssessment.clipLoss, 0);
    assert.equal(value.markerAssessment.boundaryContact, false);
    assert.equal(value.markerPacket.support, value.markerPacket.clipped);
    assert.deepEqual(
      value.borderNativeStyles,
      [value.markerNativeStyle],
      "actual native grayscale equality",
    );
    const s = value.marker.segments[0],
      tiles = value.tiles;
    assert.equal(Math.min(s.x0, s.x1), Math.min(...tiles.map((t) => t.x0)));
    assert.equal(Math.max(s.x0, s.x1), Math.max(...tiles.map((t) => t.x1)));
    assert.equal(Math.min(s.y0, s.y1), Math.min(...tiles.map((t) => t.y0)));
    assert.equal(Math.max(s.y0, s.y1), Math.max(...tiles.map((t) => t.y1)));
  }
}

for (const kind of [...positive, ...negative].filter(
  (kind) => !observationRejects.includes(kind),
)) {
  const accept = positive.includes(kind);
  test(`P8 actual marker ${accept ? "accept" : "reject"}: ${kind}`, async () => {
    if (kind === "cell-white-invisible") {
      const control = await runPublic("cell-down", true);
      prerequisites(control, "cell-down", true);
      assert.equal(control.inspectionError, undefined);
      assert.equal(
        control.inspection?.status,
        "verified",
        "CONTROL PREREQUISITE: unresolved normal group is not an invisible-marker P1 reproduction",
      );
      acceptedReader(control);
    }
    const value = await runPublic(kind, accept);
    console.log(
      "PUBLIC_MARKER_UNCLIPPED_RASTER_DIAGNOSTIC=" + JSON.stringify(value.rasterDiagnostic),
    );
    if (value.prerequisiteError)
      console.log(
        "PUBLIC_MARKER_PREREQUISITE_DIAGNOSTIC=" +
          JSON.stringify({ kind, diagnostics: value.diagnostics }),
      );
    prerequisites(value, kind, accept);
    if (kind === "marker-erase" || kind === "border-erase") {
      assert.equal(value.eraseObservationError, undefined, "test-observer snapshot must succeed");
      assert.equal(value.eraseOnly.diagonalCount, 1, "erase-only has no diagonal redraw");
      assert.equal(value.eraseOnly.passes.length, 2);
      for (const [i, row] of value.eraseOnly.passes.entries()) {
        assert.ok(row, "actual target support dark→white→final-white witness in each native pass");
        assert.equal(row.pass, i + 1);
        assert.equal(row.sourceStroke, true);
        assert.equal(row.sourceFill, true);
        assert.equal(row.nativePath, true);
        assert.equal(row.nativeFillRule, true);
        assert.equal(row.strokeGeometryMatches, true);
        assert.ok(row.strokeSource.operatorOrder < row.fillSource.operatorOrder);
        assert.ok(row.whitenedCount > 0);
        assert.equal(row.laterTargetStrokes, 0, "no target stroke redraw after white fill");
      }
      assert.equal(
        value.eraseOnly.passes[0].targetPaintId,
        value.eraseOnly.passes[1].targetPaintId,
      );
      assert.deepEqual(
        value.eraseOnly.passes[0].strokeSource,
        value.eraseOnly.passes[1].strokeSource,
      );
      assert.deepEqual(value.eraseOnly.passes[0].fillSource, value.eraseOnly.passes[1].fillSource);
    }
    console.log(`MARKER_NATIVE_PREREQUISITES_VERIFIED=${kind}`);
    for (const d of value.diagnostics ?? [])
      if (d.stage === "marker:native-outside-cell")
        console.log("PUBLIC_MARKER_NATIVE_OUTSIDE=" + JSON.stringify({ kind, ...d.detail }));
    console.log(
      "PUBLIC_MARKER_INSPECTION=" +
        JSON.stringify({
          kind,
          status: value.inspection?.status,
          reason: value.inspection?.reason,
          error: value.inspectionError,
        }),
    );
    assert.equal(
      value.hasCapability,
      true,
      "CAPABILITY RED: live bridge pixels.inspectMarker is missing (native prerequisites passed)",
    );
    assert.equal(value.inspectionError, undefined, "valid live query must return its status");
    if (!accept) {
      assert.ok(
        ["refuse", "unknown"].includes(value.inspection?.status),
        "POLICY RED: unsupported marker must not verify",
      );
      assert.equal(typeof value.inspection.reason, "string");
      assert.ok(value.inspection.reason.length > 0);
      if (kind === "cell-white-invisible") {
        assert.equal(value.readerError, undefined, "independent reader must report rejection");
        assert.ok(value.reader);
        assert.equal(value.reader.identity, "matched");
        assert.ok(
          value.reader.issues.some(
            (i) =>
              i.code === "UNSUPPORTED_CONTENT" &&
              i.severity === "blocking" &&
              i.path === "document" &&
              Array.isArray(i.sources) &&
              i.sources.length === 0,
          ),
          "P1: source geometry and exact replay equality cannot certify an invisible marker/border",
        );
        assert.deepEqual(value.reader.data.grades, []);
        assert.deepEqual(value.reader.data.attendance, []);
        assert.deepEqual(value.reader.data.activities, []);
      }
      if (kind === "cell-neighbor-intrusion") {
        assert.equal(value.readerError, undefined, "reader must return its independent rejection");
        assert.ok(value.reader, "reader must independently return its unsupported-content result");
        // A separate supported-neighbor reader control must retain every field.
        // Neither fixture expectations nor the first inspection become registry authority.
        const control = await runPublic("cell-neighbor-up", true);
        prerequisites(control, "cell-neighbor-up", true);
        assert.equal(control.hasCapability, true);
        assert.equal(control.inspectionError, undefined);
        assert.equal(control.inspection?.status, "verified");
        acceptedReader(control);
        const rejected = value.reader;
        assert.equal(rejected.identity, "matched", "identity failure is not the target rejection");
        assert.ok(
          rejected.issues.some(
            (i) =>
              i.code === "UNSUPPORTED_CONTENT" &&
              i.severity === "blocking" &&
              i.path === "document" &&
              Array.isArray(i.sources) &&
              i.sources.length === 0,
          ),
          "REGISTRY/PARSER RED: expected document-scoped unsupported-content rejection",
        );
        assert.deepEqual(rejected.data.grades, []);
        assert.deepEqual(rejected.data.attendance, []);
        assert.deepEqual(rejected.data.activities, []);
        // Parser fail(UNSUPPORTED_CONTENT) deliberately exposes no hazard identity,
        // page or operator in sources. This proves its public rejection contract,
        // NOT which of the three hazard consumers or which paint caused it.
        // A future isolated registry test must retain the intrusion's exact source
        // hazard while exempting only the supported marker, without blanket removal.
      }
      return;
    }
    assert.equal(
      value.inspection?.status,
      "verified",
      "POLICY RED: supported actual marker must verify",
    );
    acceptedReader(value);
  });
}

test("P8 bridge final reference runs after final native paint and before release", async () => {
  const value = await runPublic("cell-down", false);
  prerequisites(value, "cell-down", true);
  assert.equal(value.baseline.independentDocument, true);
  assert.equal(value.baseline.beforeObservation, true);
  assert.equal(value.baseline.finiteRGBA, true);
  assert.equal(value.baselineReleased, true);
  assert.ok(value.sourcePremise.strokeOperators > 0);
  console.log("PUBLIC_BRIDGE_GROUP_FINAL_TRACE=" + JSON.stringify(value.groupTrace));
  const trace = value.groupTrace;
  assert.equal(trace.overflow, false, "bounded test trace must be complete");
  for (const pass of [1, 2]) {
    const completed = trace.events.filter((e) => e.stage === "render-complete" && e.pass === pass);
    assert.equal(completed.length, 1);
    assert.ok(trace.native[pass - 1].count > 0);
    assert.ok(trace.native[pass - 1].last < completed[0].sequence);
  }
  const begins = trace.events.filter((e) => e.stage === "group-begin" && e.pass === 2);
  assert.ok(
    begins.length > 0,
    "INTEGRATION RED after source/native/fullRGBA prerequisites: no actual owned final-reference group in bridge pass1",
  );
  const complete = trace.events.find((e) => e.stage === "render-complete" && e.pass === 2);
  const released = trace.events.find((e) => e.stage === "canvas-release" && e.pass === 2);
  const captureRelease = trace.events.find((e) => e.stage === "capture-release");
  assert.ok(released);
  const bitmapReleases = trace.events.filter(
    (e) => e.stage === "canvas-release" && e.pass === 2 && e.sameCanvas === true,
  );
  assert.deepEqual(
    bitmapReleases.map((e) => e.dimension),
    ["width", "height"],
  );
  for (const event of bitmapReleases)
    assert.equal(event[event.dimension], 0, "observe actual dimension reset after assignment");
  const bitmapReleased = bitmapReleases.at(-1);
  assert.equal(bitmapReleased.width, 0);
  assert.equal(bitmapReleased.height, 0);
  assert.ok(captureRelease);
  for (const begin of begins) {
    assert.equal(begin.finalReference, true);
    const events = trace.events.filter((e) => e.group === begin.group);
    const one = (stage) => {
      const matches = events.filter((e) => e.stage === stage);
      assert.equal(matches.length, 1, `exactly one ${stage} for this owned group`);
      return matches[0];
    };
    const finishEnter = one("group-finish-enter"),
      finish = one("group-finish-success");
    const enter = one("group-verify-enter"),
      verified = one("group-verify-success");
    assert.ok(begin.sequence < finishEnter.sequence && finishEnter.sequence < finish.sequence);
    assert.ok(finish.sequence < enter.sequence);
    assert.ok(
      complete.sequence < enter.sequence,
      "verify only after original render promise settles",
    );
    assert.ok(trace.native[1].last < enter.sequence, "include every completed actual native paint");
    assert.ok(enter.sequence < verified.sequence);
    assert.ok(verified.sequence < released.sequence && verified.sequence < captureRelease.sequence);
    assert.ok(verified.width > 0 && verified.height > 0);
    for (const disposal of events.filter((e) => e.stage === "group-dispose"))
      assert.ok(verified.sequence < disposal.sequence);
  }
  // Snapshot comparison only. This test does not mint marker/reader authority
  // or establish same-color event completeness from final pixel equality.
});

test("P8 reader binds only original registered marker hazards and revokes on disposal", async () => {
  const value = await runPublic("cell-down", false, false, true);
  prerequisites(value, "cell-down", true);
  assert.equal(value.baseline.independentDocument, true);
  assert.equal(value.baseline.beforeObservation, true);
  assert.equal(value.baseline.finiteRGBA, true);
  assert.equal(value.baselineReleased, true);
  console.log(
    "PUBLIC_MARKER_REGISTRY_PROBE=" +
      JSON.stringify({
        probe: value.registryProbe,
        readerError: value.readerError,
      }),
  );
  assert.ok(
    value.registryProbe?.pages > 0,
    "REGISTRATION PREREQUISITE: real reader must reach finalPages registry before parser",
  );
  const rows = value.registryProbe.hazards;
  assert.equal(rows.length, 1, "public cell-down has one original registered diagonal hazard");
  const row = rows[0];
  assert.equal(row.page, 2);
  assert.equal(row.order, value.marker.operatorOrder);
  assert.equal(row.reason, "diagonal_stroke");
  assert.deepEqual(row.bbox, [0, 0, 1, 1]);
  assert.equal(row.pageFrozen, true);
  assert.equal(row.hazardFrozen, true);
  assert.equal(
    row.capability,
    true,
    "CAPABILITY RED after real source/native registration: hasUnsupportedSourceHazard missing",
  );
  assert.equal(row.error, undefined);
  assert.equal(
    row.originalUnsupported,
    false,
    "only the original supported source hazard is exempt",
  );
  assert.equal(row.copyUnsupported, true, "equal fields/order do not convey hazard identity");
  assert.equal(row.otherReasonUnsupported, true, "same order never exempts another hazard reason");
  assert.equal(row.afterDisposeRejected, true);
  assert.equal(row.afterDisposeReturned, undefined);
  // Subsequent integration gate: no synthetic mutation or registry substitution.
  // This does not establish that all three parser hazard branches were exercised.
  acceptedReader(value);
});

for (const kind of observationRejects) {
  test(`P8 observation safely rejects ${kind} before marker authority`, async () => {
    const control = await runPublic("cell-down", true);
    prerequisites(control, "cell-down", true);
    assert.equal(
      control.inspection?.status,
      "verified",
      "normal observed reader control must pass first",
    );
    acceptedReader(control);
    const value = await runPublic(kind, false);
    console.log(
      "PUBLIC_MARKER_LAYER_REJECTION=" +
        JSON.stringify({
          kind,
          evidence: value.observationRejection,
          diagnostics: value.diagnostics,
          reader: value.layerReader,
          readerError: value.readerError,
        }),
    );
    assert.equal(value.baseline.independentDocument, true);
    assert.equal(value.baseline.beforeObservation, true);
    assert.equal(value.baseline.finiteRGBA, true);
    assert.equal(value.baseline.hasInk, true);
    assert.equal(value.baseline.bytes, value.baseline.width * value.baseline.height * 4);
    assert.equal(value.baselineReleased, true);
    assert.ok(value.sourcePremise.operatorCount > 0);
    assert.equal(value.sourcePremise.operatorCount, value.sourcePremise.argumentCount);
    assert.equal(value.observationStarted, true);
    const e = value.observationRejection;
    assert.notEqual(e.overflow, true);
    assert.equal(e.completedFrames, 1);
    assert.equal(e.firstFrameEqualsBaseline, true);
    assert.equal(e.bridgeReturned, false);
    assert.equal(e.inspectionCalled, false);
    assert.equal(value.inspection, undefined);
    assert.equal(value.finalFrameVerified, undefined);
    assert.equal(value.released, true);
    const completed = e.targetCalls.filter((c) => c.stage === "complete");
    const expectedPasses = kind === "clip-marker" ? [1] : [1, 2];
    assert.deepEqual(
      completed.map((c) => c.pass),
      expectedPasses,
      "actual native original returned, not merely a before-hook entry",
    );
    assert.equal(e.targetCalls.length, expectedPasses.length * 2);
    for (const call of completed) {
      const before = e.targetCalls.filter((c) => c.stage === "before" && c.pass === call.pass);
      assert.equal(before.length, 1);
      assert.deepEqual(before[0].source, call.source);
      assert.deepEqual(before[0].geometry, call.geometry);
      assert.deepEqual(before[0].actual, call.actual);
      assert.equal(call.source.kind, "geometry-stroke");
      assert.equal(call.source.callOrdinal, 0);
      assert.equal(call.sourceStroke, true);
      assert.equal(call.nativePath, true);
      assert.equal(call.argCount, 1);
      const count = kind === "clip-marker" ? 1 : 2;
      assert.equal(call.geometry.segments.length, count);
      assert.equal(call.commands.length, count * 6);
      const xs = call.commands.filter((_, i) => i % 3 === 1);
      const ys = call.commands.filter((_, i) => i % 3 === 2);
      assert.deepEqual(call.bounds, [
        Math.min(...xs),
        Math.min(...ys),
        Math.max(...xs),
        Math.max(...ys),
      ]);
      for (let j = 0; j < count; j++) {
        const offset = j * 6,
          segment = call.geometry.segments[j],
          m = call.geometry.pen.sourceTransform;
        assert.equal(call.commands[offset], 0);
        assert.equal(call.commands[offset + 3], 1);
        const x = call.commands[offset + 1],
          y = call.commands[offset + 2],
          x1 = call.commands[offset + 4],
          y1 = call.commands[offset + 5];
        assert.deepEqual(
          [segment.x0, segment.y0, segment.x1, segment.y1],
          [
            (m[0] * x + m[2] * y + m[4]) / value.baseline.width,
            (m[1] * x + m[3] * y + m[5]) / value.baseline.height,
            (m[0] * x1 + m[2] * y1 + m[4]) / value.baseline.width,
            (m[1] * x1 + m[3] * y1 + m[5]) / value.baseline.height,
          ],
        );
      }
      assert.notEqual(call.geometry.segments[0].x0, call.geometry.segments[0].x1);
      assert.notEqual(call.geometry.segments[0].y0, call.geometry.segments[0].y1);
      for (const key of [
        "nativeLineWidth",
        "lineCap",
        "lineJoin",
        "miterLimit",
        "dash",
        "dashOffset",
        "nativeTransform",
      ])
        assert.deepEqual(call.actual[key], call.geometry.pen[key]);
      assert.equal(call.actual.strokeStyle, "#121212");
      assert.equal(call.geometry.pen.sourceLineWidth, 0.525);
      assert.equal(call.geometry.pen.minimumDeviceStroke, true);
      assert.ok(
        e.hazards.some(
          (h) => h.reason === "diagonal_stroke" && h.order === call.source.operatorOrder,
        ),
      );
    }
    assert.equal(value.prerequisiteError, "PDF_TWO_PASS_PIXELS_NOT_VERIFIED");
    const first = value.diagnostics[0];
    if (kind === "clip-marker") {
      const clips = e.clips.filter(
        (c) => c.pass === 1 && c.order < completed[0].source.operatorOrder,
      );
      assert.equal(clips.length, 1, "actual completed clip consuming the source rectangle");
      const clip = clips[0];
      assert.equal(
        clip.sourceConsume,
        true,
        "constructPath(endPath) consumes the pending source clip",
      );
      assert.ok(
        e.sourceClipOps.includes(clip.order - 1),
        "preceding clip/eoClip source operator is joined exactly",
      );
      assert.ok(["evenodd", "nonzero"].includes(clip.sourceRule));
      assert.equal(clip.nativeRule, clip.sourceRule);
      assert.equal(clip.nativePath, true);
      assert.equal(clip.argCount, 2);
      assert.equal(clip.commands.length, 13);
      assert.deepEqual(
        [0, 3, 6, 9, 12].map((i) => clip.commands[i]),
        [0, 1, 1, 1, 4],
      );
      const xs = [1, 4, 7, 10].map((i) => clip.commands[i]);
      const ys = [2, 5, 8, 11].map((i) => clip.commands[i]);
      assert.deepEqual(clip.bounds, [
        Math.min(...xs),
        Math.min(...ys),
        Math.max(...xs),
        Math.max(...ys),
      ]);
      assert.ok(clip.bounds[0] < clip.bounds[2] && clip.bounds[1] < clip.bounds[3]);
      assert.equal(value.failurePhase, "getTextPaints");
      assert.equal(first.stage, "bridge:outer-catch");
      assert.equal(first.message, "PDF_TEXT_COMPOSITION_NOT_VERIFIED");
      assert.match(first.stack, /text-composition-plan/);
      assert.equal(first.completedFrames, 1);
      assert.equal(first.packets, 0);
      assert.equal(
        e.subsetFailures.length,
        1,
        "first actual subset predicate must identify the rejection",
      );
      const failure = e.subsetFailures[0];
      assert.ok(
        ["clipped/support", "opaqueOverwritePixels/clipped", "fullyClearedPixels/clipped"].includes(
          failure.channel,
        ),
      );
      assert.equal(
        failure.source.operatorOrder,
        completed[0].source.operatorOrder,
        "a different paint's failure is not evidence for this clipped marker",
      );
      assert.equal(failure.source.callOrdinal, completed[0].source.callOrdinal);
      assert.equal(failure.source.kind, completed[0].source.kind);
      assert.ok(Number.isSafeInteger(failure.source.paintId));
      assert.equal(failure.member, false);
      assert.notEqual(failure.compared, failure.pixel);
      assert.ok(
        Number.isSafeInteger(failure.pixel) &&
          failure.pixel >= 0 &&
          failure.pixel < value.baseline.width * value.baseline.height,
      );
      // The channel is measured at the original predicate, not guessed from the
      // outer exception. Chief native execution must confirm this source join.
    } else {
      assert.equal(value.failurePhase, "render:2");
      // Changed padding is rejected by its own guard after owned-pixel checks.
      assert.equal(first.stage, "sparse:changed-padding-outside-support");
      assert.equal(first.message, "PUBLIC_SPARSE_PADDING_PREDICATE");
      assert.equal(first.phase, "render:2");
      assert.equal(first.detail.inClipped, false);
      assert.equal(first.detail.inBackdropChanges, false);
      assert.ok(Number.isSafeInteger(first.detail.cursor) && first.detail.cursor >= 0);
      assert.ok(
        Number.isSafeInteger(first.detail.source.paintId) && first.detail.source.paintId > 0,
      );
      for (const key of ["operatorOrder", "callOrdinal", "kind"])
        assert.equal(first.detail.source[key], completed[1].source[key]);
      assert.equal(first.lastSource.operatorOrder, completed[1].source.operatorOrder);
      assert.equal(first.detail.inSupport, false);
      assert.notEqual(first.detail.before, first.detail.after);
      assert.ok(
        first.detail.pixel >= 0 &&
          first.detail.pixel < value.baseline.width * value.baseline.height,
      );
      const second = value.diagnostics[1];
      assert.equal(second.stage, "sparse-pixel-provenance.ts:reject");
      assert.equal(second.message, "PDF_PIXEL_PROVENANCE_NOT_VERIFIED");
      const segment = completed[0].geometry.segments[1];
      assert.equal(segment.x0 === segment.x1 || segment.y0 === segment.y1, true);
    }
    assert.equal(value.readerError, "PDF_OBSERVED_READ_NOT_VERIFIED");
    assert.equal(
      value.reader,
      undefined,
      "no reader result/fields were issued; do not fabricate empty arrays",
    );
    assert.equal(value.layerReader.registrations, 0);
    assert.equal(value.layerReader.parseCalls, 0);
    assert.ok(value.layerReader.renderCalls > 0);
    assert.ok(value.layerReader.canvasCount > 0);
    assert.equal(value.layerReader.released, true);
  });
}

// The old 160x128/butt legacy assertions remain untouched. This separately
// tests the supported public corpus, with its own same-shape positive control.
function contactNativePrerequisites(value) {
  assert.equal(value.contactObservationError, undefined);
  assert.equal(
    value.prerequisiteError,
    undefined,
    JSON.stringify({
      phase: value.failurePhase,
      diagnostics: value.diagnostics,
    }),
  );
  assert.equal(value.baseline.independentDocument, true);
  assert.equal(value.baseline.beforeObservation, true);
  assert.equal(value.baseline.finiteRGBA, true);
  assert.equal(value.baselineReleased, true);
  assert.equal(value.passes, 2);
  assert.equal(value.fullRGBA, true, "both whole renders equal independent native baseline");
  assert.equal(value.finalFrameVerified, true);
  assert.equal(value.released, true);
  assert.equal(value.sourceSinglePaint, true);
  assert.equal(value.nativeDiagonalCalls, 2);
  assert.equal(value.markerNative.length, 2);
  for (const row of value.markerNative) {
    assert.deepEqual(row.geometry.segments, value.marker.segments);
    assert.equal(row.geometry.pen.minimumDeviceStroke, true);
    assert.equal(row.geometry.pen.sourceLineWidth, 0.525);
    assert.equal(row.geometry.pen.lineCap, "round");
    for (const key of [
      "nativeLineWidth",
      "lineCap",
      "lineJoin",
      "miterLimit",
      "dash",
      "dashOffset",
      "nativeTransform",
    ])
      assert.deepEqual(row.actual[key], row.geometry.pen[key], `native marker pen ${key}`);
  }
  assert.equal(value.markerAssessment.clipLoss, 0);
  assert.equal(value.markerAssessment.boundaryContact, false);
  assert.ok(value.markerPacket.support > 0);
  assert.ok(value.markerPacket.changed > 0);
  assert.equal(value.markerPacket.support, value.markerPacket.clipped);
  assert.equal(value.glyphContact.markerSourceJoined, true);
  assert.equal(value.glyphContact.markerSource.paintId, value.marker.paintId);
  assert.equal(value.tiles.length, 2);
  const [a, b] = [...value.tiles].sort((x, y) => x.x0 - y.x0);
  assert.equal(a.x1, b.x0);
  assert.equal(a.y0, b.y0);
  assert.equal(a.y1, b.y1);
  const segment = value.marker.segments[0];
  assert.deepEqual([segment.x0, segment.y0, segment.x1, segment.y1], [a.x0, a.y0, b.x1, b.y1]);
  assert.deepEqual(value.borderNativeStyles, [value.markerNativeStyle]);
  assert.equal(value.hasCapability, true);
  assert.equal(value.inspectionError, undefined);
}

test("P8 glyph-contact control: supported union-corners retains native and reader proof", async () => {
  const value = await runPublic("union-corners", true, false, false, true);
  prerequisites(value, "union-corners", true);
  contactNativePrerequisites(value);
  assert.deepEqual(value.glyphContact.contacts, []);
  assert.equal(value.inspection.status, "verified");
  acceptedReader(value);
});

test("P8 glyph-contact negative: global-earlier-glyph retains actual contact and rejects authority", async () => {
  // This must succeed before a rejection can count as a supported-case control.
  const control = await runPublic("union-corners", true, false, false, true);
  prerequisites(control, "union-corners", true);
  contactNativePrerequisites(control);
  assert.equal(control.inspection.status, "verified");
  assert.deepEqual(control.glyphContact.contacts, []);
  acceptedReader(control);

  const value = await runPublic("global-earlier-glyph", false, false, true, true);
  console.log(
    "PUBLIC_MARKER_GLYPH_CONTACT_STAGE=" +
      JSON.stringify({
        kind: value.kind,
        prerequisiteError: value.prerequisiteError,
        failurePhase: value.failurePhase,
        status: value.inspection?.status,
        reason: value.inspection?.reason,
        globalGlyphGuardReached: value.inspection?.reason === "global-glyph-support-contact",
        contacts: value.glyphContact?.contacts,
        registryProbe: value.registryProbe,
        readerError: value.readerError,
      }),
  );
  contactNativePrerequisites(value);
  assert.equal(
    value.glyphContact.contacts.length,
    1,
    "one actual glyph alpha intersects marker alpha",
  );
  const contact = value.glyphContact.contacts[0];
  assert.ok(contact.alphaIntersection > 0);
  assert.ok(Number.isSafeInteger(contact.witness) && contact.witness >= 0);
  assert.equal(contact.sourceShowText, true);
  assert.equal(contact.glyph.unicode, "M");
  assert.ok(contact.source.operatorOrder < value.marker.operatorOrder);
  assert.deepEqual(
    contact.nativeCalls.map((n) => n.pass),
    [1, 2],
  );
  for (const call of contact.nativeCalls) {
    assert.deepEqual(
      call.glyph,
      contact.glyph,
      "same source/font glyph on each bridge-reported afterNative call",
    );
    assert.equal(call.args[0], contact.glyph.fontChar);
    assert.equal(call.kind, "text-fill");
  }
  assert.equal(value.markerPacket.globalTextOverlap, contact.alphaIntersection);
  assert.equal(
    value.tiles.filter((tile) => tile.text.includes("M")).length,
    1,
    "intentional nonempty target is recorded, never asserted empty",
  );
  const target = value.glyphEvidence.filter((g) => g.source.paintId === contact.source.paintId);
  assert.equal(target.length, 1);
  assert.equal(target[0].matched, true);
  assert.ok(target[0].support > 0);
  assert.ok(target[0].changed > 0);
  assert.equal(target[0].clipLoss, 0);
  assert.equal(target[0].boundaryContact, false);
  const unrelated = value.glyphEvidence.filter((g) => g.source.paintId !== contact.source.paintId);
  assert.ok(unrelated.length > 0);
  for (const glyph of unrelated) {
    assert.equal(glyph.matched, true);
    assert.equal(glyph.effectiveVerified, true);
    assert.equal(glyph.retainedActualChange, true);
    assert.equal(glyph.clipLoss, 0);
    assert.equal(glyph.boundaryContact, false);
    assert.equal(glyph.occludedSameColor, 0);
  }
  assert.equal(value.inspection.status, "refuse");
  assert.equal(
    value.inspection.reason,
    "native-group-not-verified",
    "pin the observed earlier refusal; a different reason needs a new reviewed premise",
  );
  // Earlier native-group refusal is valid denial, not proof that the later
  // global-glyph-support-contact branch executed. The log above distinguishes it.
  assert.equal(value.readerError, undefined);
  assert.ok(value.registryProbe.pages > 0);
  assert.equal(value.registryProbe.hazards.length, 1);
  const hazard = value.registryProbe.hazards[0];
  assert.equal(hazard.order, value.marker.operatorOrder);
  assert.equal(hazard.reason, "diagonal_stroke");
  assert.equal(hazard.error, undefined);
  assert.equal(hazard.originalUnsupported, true);
  assert.equal(hazard.copyUnsupported, true);
  assert.equal(hazard.afterDisposeRejected, true);
  assert.equal(hazard.afterDisposeReturned, undefined);
  assert.equal(value.reader.identity, "matched");
  assert.ok(
    value.reader.issues.some((i) => i.code === "UNSUPPORTED_CONTENT" && i.severity === "blocking"),
  );
  assert.deepEqual(value.reader.data.grades, []);
  assert.deepEqual(value.reader.data.attendance, []);
  assert.deepEqual(value.reader.data.activities, []);
});
