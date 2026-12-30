// Default-off owned-source layer over the frozen B8 composer. No product writes.
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import ts from "typescript";
import { createMarkerByteCandidate } from "./p8-marker-byte-candidate.mjs";

const PREFIX = "lib/trace/record-extract/";
const BRIDGE = PREFIX + "two-pass-pixel-bridge.ts",
  GLYPH = PREFIX + "glyph-ink-observer.ts",
  READER = PREFIX + "observed-read.ts";
const POST = {
  [BRIDGE]: "1ae0eb1c6b38cd034af173d76313d751e52a2c111e91362f9eba7079c2d18b38",
  [GLYPH]: "5bf72439bb23ad9ab0a2570aaebeca360ab25497b3c2f3fbc62adf5c39825d1c",
  [READER]: "6188974b0ee0730a9225e22bd8f068f95279c9061612fc304c8dff376d81b27a",
};
const hash = (value) => createHash("sha256").update(value).digest("hex");
const need = (ok) => {
  if (!ok) throw Error("OWNED_SOURCE_CANDIDATE_PREMISE");
};
const runtime = String.raw`
// Private data-shape metadata. It is not source/native or accounting authority.
const ownedSourceCreate = Object.create, ownedSourceDefine = Object.defineProperty,
  ownedSourceDescriptor = Object.getOwnPropertyDescriptor, ownedSourceOwn = Object.hasOwn,
  ownedSourceFreeze = Object.freeze, ownedSourceArray = Array.isArray,
  ownedSourceView = ArrayBuffer.isView, ownedSourceHas = Reflect.has,
  ownedSourceApply = Reflect.apply, ownedSourceString = String,
  ownedSourceFinite = Number.isFinite, ownedSourceSafe = Number.isSafeInteger,
  ownedSourceIs = Object.is;
const ownedSourceTypedPrototype = Object.getPrototypeOf(Uint8Array.prototype);
const ownedSourceBuffer = ownedSourceDescriptor(ownedSourceTypedPrototype, "buffer")!.get!,
  ownedSourceLength = ownedSourceDescriptor(ownedSourceTypedPrototype, "length")!.get!,
  ownedSourceTag = ownedSourceDescriptor(ownedSourceTypedPrototype, Symbol.toStringTag)!.get!,
  ownedSourceBufferLength = ownedSourceDescriptor(ArrayBuffer.prototype, "byteLength")!.get!,
  ownedSourceResizable = ownedSourceDescriptor(ArrayBuffer.prototype, "resizable")?.get,
  ownedSourceDetached = ownedSourceDescriptor(ArrayBuffer.prototype, "detached")?.get;
const ownedSourceRecords = new WeakMap<object, any>(),
  ownedSourceGet = Function.prototype.call.bind(WeakMap.prototype.get),
  ownedSourceSet = Function.prototype.call.bind(WeakMap.prototype.set),
  ownedSourceDelete = Function.prototype.call.bind(WeakMap.prototype.delete);
function ownedSourcePut(vector: any[], value: any, template: any) {
  template.value = value;
  ownedSourceDefine(vector, ownedSourceString(vector.length), template);
  template.value = undefined;
}
function copyOwnedSourceRoots(roots: any, accounting: any, signal: AbortSignal) {
  let held = 0, entries = 0, strings = 0, lease: any, issued = false;
  let head: any, template: any, lastNode: any, state: any;
  const check = () => { if (!signal || signal.aborted) reject(); };
  const visit = () => { check(); accounting.visit(); check(); };
  const charge = (n: number) => { accounting.reserve(n); held += n; check(); };
  const release = (n: number) => { held -= n; accounting.release(n); };
  const put = (object: any, key: string, value: any) => {
    template.value = value; ownedSourceDefine(object, key, template); template.value = undefined;
  };
  const clear = () => {
    while (head) {
      const node = head; head = node.next; ownedSourceDelete(ownedSourceRecords, node);
      node.source = undefined; node.keys = undefined; node.children = undefined; node.next = undefined;
    }
    if (!state) return;
    if (state.metadata) { state.metadata.operators = undefined; state.metadata.OPS = undefined; state.metadata.viewport = undefined; }
    state.roots = undefined; state.metadata = undefined; state.bindings = undefined;
  };
  const revoke = () => {
    if (!issued) return;
    issued = false; state.live = false;
    const prior = lease; lease = undefined; const bytes = held; held = 0;
    clear(); let failed = false, first: unknown;
    try { prior?.dispose(); } catch (error) { failed = true; first = error; }
    try { accounting.release(bytes); } catch (error) { if (!failed) { failed = true; first = error; } }
    if (failed) throw first;
  };
  const assertLive = (sourceAccounting?: SourceFontAccounting) => {
    let temporary = false, failed = false, first: unknown;
    try {
      if (!issued || !state.live) reject(); check();
      // A retained-lease stats read allocates its frozen result. Guard reads
      // use the original cumulative source budget; administrative reads use
      // a separately reserved temporary and never refund that source budget.
      if (sourceAccounting) sourceAccounting.reserve(64);
      else { accounting.reserve(64); temporary = true; }
      if (!issued || !state.live) reject(); check(); void lease.stats;
    } catch (error) { failed = true; first = error; }
    finally {
      if (temporary) try { accounting.release(64); }
      catch (error) { if (!failed) { failed = true; first = error; } }
    }
    if (failed) { try { revoke(); } catch { /* preserve the first failure */ } throw first; }
  };
  try {
    check(); charge(64);
    template = ownedSourceCreate(null);
    template.value = undefined; template.writable = true; template.enumerable = true; template.configurable = true;
    charge(384);
    state = { live: false, roots: undefined, metadata: undefined, bindings: undefined, assertLive, signal };
    const binding0 = ownedSourceCreate(null), binding1 = ownedSourceCreate(null);
    state.bindings = [binding0, binding1];
    const descriptor = (value: any, key: string, consume: (d: any) => any) => {
      charge(64);
      let result: any, failed = false, first: unknown;
      try { result = consume(ownedSourceDescriptor(value, key)); }
      catch (error) { failed = true; first = error; }
      try { release(64); }
      catch (error) { if (!failed) { failed = true; first = error; } }
      if (failed) throw first;
      return result;
    };
    const data = (d: any) => {
      if (!d || !ownedSourceOwn(d, "value") || ownedSourceOwn(d, "get") || ownedSourceOwn(d, "set")) reject();
      return d.value;
    };
    const copy = (value: any, depth: number): any => {
      visit();
      if (++entries > 1_000_000 || depth > 20) reject();
      if (value === null || value === undefined || typeof value === "boolean") { lastNode = undefined; return value; }
      if (typeof value === "number") { if (!ownedSourceFinite(value)) reject(); { lastNode = undefined; return value; } }
      if (typeof value === "string") { if ((strings += value.length) > 4_000_000) reject(); { lastNode = undefined; return value; } }
      if (typeof value !== "object") reject();
      const array = ownedSourceArray(value), typed = !array && ownedSourceView(value);
      let length = 0;
      if (typed) {
        const tag = ownedSourceApply(ownedSourceTag, value, []);
        if (!tag || tag === "BigInt64Array" || tag === "BigUint64Array") reject();
        const buffer = ownedSourceApply(ownedSourceBuffer, value, []);
        ownedSourceApply(ownedSourceBufferLength, buffer, []);
        if (!ownedSourceResizable || !ownedSourceDetached ||
          ownedSourceApply(ownedSourceResizable, buffer, []) || ownedSourceApply(ownedSourceDetached, buffer, [])) reject();
        length = ownedSourceApply(ownedSourceLength, value, []);
      } else if (array) {
        length = descriptor(value, "length", data);
      }
      if ((array || typed) && (!ownedSourceSafe(length) || length < 0 || length > 200_000)) reject();
      charge(array || typed ? 128 : 192);
      const out: any = array || typed ? [] : ownedSourceCreate(null);
      const node: any = ownedSourceCreate(null);
      put(node, "source", out); put(node, "keys", array || typed ? undefined : []); put(node, "children", []);
      put(node, "next", head); head = node;
      let compositeChild = false;
      if (array || typed) {
        for (let i = 0; i < length; i++) {
          visit(); charge(8);
          descriptor(value, ownedSourceString(i), (d: any) => {
            if (!d && ownedSourceHas(value, ownedSourceString(i))) reject();
            const child = copy(d ? data(d) : undefined, depth + 1), childNode = lastNode;
            put(out, ownedSourceString(i), child); ownedSourcePut(node.children, childNode, template);
          });
        }
      } else {
        let count = 0, enumerated = 0;
        for (const key in value) {
          visit(); if (++enumerated > 4096) reject();
          if (!ownedSourceOwn(value, key)) continue;
          if (key === "__proto__" || ++count > 2048) reject();
          descriptor(value, key, (d: any) => {
            const leaf = data(d); if (!d.enumerable) reject();
            charge(16); const child = copy(leaf, depth + 1), childNode = lastNode;
            if (childNode !== undefined) compositeChild = true;
            put(out, key, child); ownedSourcePut(node.keys, key, template); ownedSourcePut(node.children, childNode, template);
          });
        }
      }
      visit(); ownedSourceFreeze(out);
      ownedSourceFreeze(node.children); if (node.keys) ownedSourceFreeze(node.keys);
      if (!array && !typed && !compositeChild) {
        // The fully precharged vector is no longer referenced. Keep keys and
        // value comparisons; null is only the private primitive-object marker.
        node.children = null;
        release(64 + 8 * node.keys.length);
      }
      lastNode = node; return out;
    };
    const copied = ownedSourceCreate(null), metadata = ownedSourceCreate(null);
    for (const key of ["operators", "OPS", "viewport"]) {
      descriptor(roots, key, (d: any) => {
        const child = copy(data(d), 0), childNode = lastNode; put(copied, key, child); put(metadata, key, childNode);
      });
    }
    state.roots = copied; state.metadata = metadata;
    template.value = undefined; release(64); template = undefined;
    visit(); lease = reservePixelRegionRetained(accounting.regionBudget, held);
    issued = true; state.live = true;
    for (let node = head; node; node = node.next) ownedSourceSet(ownedSourceRecords, node, state);
    return { roots: ownedSourceFreeze(copied), metadata,
      get retainedBytes() { return issued ? held : 0; }, revoke, assertLive };
  } catch (error) {
    if (state) state.live = false;
    if (issued) { try { revoke(); } catch { /* preserve original callback value, including undefined */ } }
    else { clear(); const bytes = held; held = 0; try { if (bytes) accounting.release(bytes); } catch { /* preserve first */ } }
    throw error;
  }
}
function sameOwnedSource(source: any, owned: any, node: any, accounting: SourceFontAccounting): boolean {
  accounting.visit();
  if (typeof source === "string" && typeof owned === "string") {
    if (source.length !== owned.length) return false;
    for (let i = 0; i < owned.length; i++) accounting.visit();
    return source === owned;
  }
  if (source !== null && typeof source === "object") {
    const state = node && ownedSourceGet(ownedSourceRecords, node);
    if (!state || node.source !== source) reject();
    if (node.children === undefined ||
      (node.children === null && (ownedSourceArray(source) || !node.keys))) reject();
    if (!state.live || state.signal?.aborted) reject();
  }
  if (source === owned) return true;
  if (typeof source === "number" && typeof owned === "number") return ownedSourceIs(source, owned);
  if (ownedSourceArray(owned)) {
    if (!ownedSourceArray(source) || source.length !== owned.length || node.children.length !== source.length) return false;
    for (let i = 0; i < owned.length; i++) { accounting.visit(); if (!sameOwnedSource(source[i], owned[i], node.children[i], accounting)) return false; }
    return true;
  }
  if (!source || !owned || typeof source !== "object" || typeof owned !== "object" || !node.keys) return false;
  let count = 0;
  for (const key in owned) {
    accounting.visit();
    if (!ownedSourceOwn(owned, key) || ++count > 2048) reject();
    if (node.keys[count - 1] !== key) return false;
  }
  if (count !== node.keys.length || (node.children !== null && node.children.length !== count)) return false;
  for (let i = 0; i < count; i++) accounting.visit();
  for (let i = 0; i < count; i++) {
    accounting.visit(); const key = node.keys[i];
    if (!sameOwnedSource(source[key], owned[key], node.children === null ? undefined : node.children[i], accounting)) return false;
  }
  return true;
}
`;

function declarations(code) {
  const ast = ts.createSourceFile(GLYPH, code, ts.ScriptTarget.Latest, true);
  need(ast.parseDiagnostics.length === 0);
  const found = ast.statements.filter(
    (n) => ts.isFunctionDeclaration(n) && n.name?.text === "createGlyphCandidateDocument",
  );
  need(found.length === 1);
  const ret = found[0].body.statements.filter(ts.isReturnStatement);
  need(ret.length === 1);
  return ret[0].expression.getText(ast);
}
function factory(adapter) {
  return String.raw`
export function createOwnedSourceGlyphCandidateDocument(ownerDocument: Document) {
  let ownedSourceDisposed = false;
  const ownedSourceInputs = new WeakMap<object, any>(), ownedSourcePages = new Set<any>();
  const ownedSourceLookup = (input: PageInput) => {
    const binding = ownedSourceGet(ownedSourceInputs, input);
    if (!binding) reject();
    binding.assertLive(); return binding;
  };
  const core = createGlyphDocumentCore(ownerDocument, true, ownedSourceLookup);
  const adapter = ${adapter};
  return {
    createSourcePage(roots: any, accounting: any, signal: AbortSignal) {
      if (ownedSourceDisposed) reject();
      const copied = copyOwnedSourceRoots(roots, accounting, signal);
      const state = ownedSourceGet(ownedSourceRecords, copied.metadata.operators);
      if (!state || !copied.metadata.OPS || !copied.metadata.viewport) {
        // Malformed root shapes must not strand a successfully issued lease.
        try { reject(); } catch (error) { try { copied.revoke(); } catch { /* preserve shape failure */ } throw error; }
      }
      let live = true, enrolled = 0;
      const slots = state.bindings;
      const checkCurrent = () => { if (!live || ownedSourceDisposed || !state.live || signal.aborted) reject(); };
      const assertLive = (sourceAccounting?: SourceFontAccounting) => { if (!live || ownedSourceDisposed) reject(); copied.assertLive(sourceAccounting); };
      const revoke = () => {
        if (!live) return;
        live = false; ownedSourcePages.delete(page);
        for (let i = 0; i < 2; i++) {
          const binding = slots[i];
          if (binding.input) ownedSourceDelete(ownedSourceInputs, binding.input);
          binding.input = undefined; binding.metadata = undefined;
        }
        copied.revoke();
      };
      const page = {
        operators: copied.roots.operators, OPS: copied.roots.OPS, viewport: copied.roots.viewport,
        get retainedBytes() { return copied.retainedBytes; }, revoke,
        async observeCandidatePage(input: PageInput) {
          assertLive();
          if (!input || enrolled >= 2 || ownedSourceGet(ownedSourceInputs, input)) reject();
          const matches = (sourceAccounting?: SourceFontAccounting) => {
            checkCurrent();
            for (let i = 0; i < 4; i++) {
              const key = i === 0 ? "operators" : i === 1 ? "OPS" : i === 2 ? "viewport" : "signal";
              let temporary = false, failed = false, first: unknown, descriptor: any;
              try {
                if (sourceAccounting) sourceAccounting.reserve(64);
                else { accounting.reserve(64); temporary = true; }
                checkCurrent();
                descriptor = ownedSourceDescriptor(input, key);
                checkCurrent();
                if (!descriptor || !ownedSourceOwn(descriptor, "value") || descriptor.value !== (key === "signal" ? signal : (page as any)[key])) reject();
              } catch (error) { failed = true; first = error; }
              finally {
                descriptor = undefined;
                if (temporary) try { accounting.release(64); checkCurrent(); }
                catch (error) { if (!failed) { failed = true; first = error; } }
              }
              if (failed) throw first;
            }
          };
          matches(); accounting.visit(); assertLive(); matches();
          const binding = slots[enrolled++];
          binding.input = input; binding.metadata = copied.metadata;
          binding.assertLive = (sourceAccounting?: SourceFontAccounting) => { assertLive(sourceAccounting); matches(sourceAccounting); };
          binding.checkCurrent = checkCurrent;
          ownedSourceSet(ownedSourceInputs, input, binding);
          return adapter.observeCandidatePage(input);
        },
      };
      ownedSourcePages.add(page); return page;
    },
    dispose() {
      if (ownedSourceDisposed) return;
      ownedSourceDisposed = true;
      let failed = false, first: unknown;
      for (const page of ownedSourcePages) { try { page.revoke(); } catch (error) { if (!failed) { failed = true; first = error; } } }
      try { adapter.dispose(); } catch (error) { if (!failed) { failed = true; first = error; } }
      if (failed) throw first;
    },
  };
}
`;
}
export async function createOwnedSourceCandidate({ root, enabled = false }) {
  need(typeof root === "string" && typeof enabled === "boolean");
  const base = await createMarkerByteCandidate({ root, enabled: true });
  const raw = new Map(),
    prepared = new Map(),
    ids = new Map(),
    applied = new Set();
  for (const name of Object.keys(POST)) {
    const id = resolve(root, name),
      code = await readFile(id, "utf8");
    const result = base.transform(code, id);
    need(typeof result?.code === "string" && hash(result.code) === POST[name]);
    raw.set(name, code);
    prepared.set(name, result.code);
    ids.set(id, name);
  }
  base.assertApplied();
  const layers = [...base.manifest.layers];
  function layer(module, edits) {
    let code = prepared.get(module);
    for (const { before, after } of edits) {
      need(before && after && code.split(before).length === 2);
      code = code.replace(before, () => after);
      need(code.split(after).length === 2);
    }
    let inverse = code;
    for (const { before, after } of [...edits].reverse()) {
      need(inverse.split(after).length === 2);
      inverse = inverse.replace(after, () => before);
    }
    need(inverse === prepared.get(module));
    layers.push(
      Object.freeze({
        module,
        name: "owned-source",
        edits: Object.freeze(edits.map(Object.freeze)),
      }),
    );
    prepared.set(module, code);
  }
  if (enabled) {
    const adapter = declarations(prepared.get(GLYPH));
    const scopeAnchor =
      "                assertDocument(accounting);\n                if (\n                  input.operators !== sourceInput";
    let glyphCode = prepared.get(GLYPH);
    need(glyphCode.split(scopeAnchor).length === 3);
    const scoped = scopeAnchor.replace(
      "                if (",
      `                if (ownedSourceBinding) {\n                  if (closedComparison && accounting) accounting.visit();\n                  ownedSourceBinding.assertLive(accounting);\n                }\n                if (`,
    );
    // The original factory and its adapter remain intact; this is the private core only.
    const edits = [
      {
        before: 'import { invokeRegisteredBridgeFunction } from "./two-pass-pixel-bridge";',
        after:
          'import { invokeRegisteredBridgeFunction } from "./two-pass-pixel-bridge";\nimport { reservePixelRegionRetained } from "./pixel-region-index";',
      },
      {
        before:
          "// Admission mode is lexical factory state, never a caller-controlled page option.",
        after:
          runtime +
          factory(adapter) +
          "\n// Admission mode is lexical factory state, never a caller-controlled page option.",
      },
      {
        before: "  candidateOnly: boolean,\n): GlyphInkDocument {",
        after:
          "  candidateOnly: boolean,\n  ownedSourceLookup?: (input: PageInput) => any,\n): GlyphInkDocument {",
      },
      {
        before: "          const sourceInput = input.operators,",
        after:
          "          const ownedSourceBinding = ownedSourceLookup?.(input);\n          const sourceInput = input.operators,",
      },
    ];
    for (const e of edits) {
      need(glyphCode.split(e.before).length === 2);
      glyphCode = glyphCode.replace(e.before, () => e.after);
    }
    const firstScope = glyphCode.indexOf(scopeAnchor);
    need(firstScope >= 0);
    glyphCode =
      glyphCode.slice(0, firstScope) + scoped + glyphCode.slice(firstScope + scopeAnchor.length);
    const finalGuard =
      "                if (\n                  !cleanupSucceeded ||\n                  sourceGuardFailed ||\n                  !checkingSourceFonts ||";
    need(glyphCode.split(finalGuard).length === 2);
    glyphCode = glyphCode.replace(
      finalGuard,
      "                ownedSourceBinding?.checkCurrent();\n" + finalGuard,
    );
    const comparisons = [
      ["same(sourceInput, source, accounting)", "operators"],
      ["same(sourceOPS, OPS, accounting)", "OPS"],
      ["same(sourceViewport.transform, viewport.transform, accounting)", "viewport"],
    ];
    for (const [before, key] of comparisons) {
      need(glyphCode.split(before).length === 3);
      const source =
        key === "operators"
          ? "sourceInput"
          : key === "OPS"
            ? "sourceOPS"
            : "sourceViewport.transform";
      const snapshot =
        key === "operators" ? "source" : key === "OPS" ? "OPS" : "viewport.transform";
      const metadata =
        key === "viewport"
          ? "ownedSourceBinding.metadata.viewport.children[2]"
          : `ownedSourceBinding.metadata.${key}`;
      const after = `(ownedSourceBinding && closedComparison ? sameOwnedSource(${source}, ${snapshot}, ${metadata}, accounting!) : ${before})`;
      glyphCode = glyphCode.replaceAll(before, after);
    }
    // Record the full composed edit for reliable exact inversion; originals are separately checked by AST tests.
    layer(GLYPH, [{ before: prepared.get(GLYPH), after: glyphCode }]);
    layer(BRIDGE, [
      {
        before: "  createGlyphCandidateDocument,",
        after: "  createOwnedSourceGlyphCandidateDocument,",
      },
      {
        before: "  const observer = createGlyphCandidateDocument(ownerDocument);",
        after: "  const observer = createOwnedSourceGlyphCandidateDocument(ownerDocument);",
      },
      {
        before: "      const sourceLeases: { check(): void; dispose(): void }[] = [];",
        after:
          "      const sourceLeases: { check(): void; dispose(): void }[] = [];\n      let ownedSourcePage: ReturnType<typeof observer.createSourcePage> | undefined;",
      },
      {
        before: "      const releaseStrokeBuffers = () => {",
        after:
          "      const releaseStrokeBuffers = () => {\n        const ownedSourceClosing = ownedSourcePage; ownedSourcePage = undefined;\n        ownedSourceClosing?.revoke();",
      },
      {
        before:
          "        const operators = copyOwned(input.operators),\n          OPS = copyOwned(input.OPS);\n        const viewport = copyOwned({\n          width: input.viewport.width,\n          height: input.viewport.height,\n          transform: Array.from(input.viewport.transform),\n        });",
        after:
          "        ownedSourcePage = observer.createSourcePage({\n          operators: input.operators, OPS: input.OPS, viewport: {\n            width: input.viewport.width, height: input.viewport.height, transform: Array.from(input.viewport.transform),\n          },\n        }, { regionBudget, reserve, release, visit: visitMarker }, signal);\n        const operators = ownedSourcePage.operators, OPS = ownedSourcePage.OPS, viewport = ownedSourcePage.viewport;",
      },
      {
        before: "            const output = await observer.observeCandidatePage(candidateInput);",
        after:
          "            const output = await ownedSourcePage!.observeCandidatePage(candidateInput);",
      },
      {
        before: "            (singleFillRetained?.stats.retainedBytes ?? 0);",
        after:
          "            (singleFillRetained?.stats.retainedBytes ?? 0) -\n            (ownedSourcePage?.retainedBytes ?? 0);",
      },
      {
        before: "            session.live = false;\n            pageRegion.dispose();",
        after:
          "            session.live = false;\n            const ownedSourceClosing = ownedSourcePage; ownedSourcePage = undefined;\n            let ownedSourceFailed = false, ownedSourceFirst: unknown;\n            try { ownedSourceClosing?.revoke(); } catch (error) { ownedSourceFailed = true; ownedSourceFirst = error; }\n            try { pageRegion.dispose(); } catch (error) { if (!ownedSourceFailed) { ownedSourceFailed = true; ownedSourceFirst = error; } }\n            if (ownedSourceFailed) throw ownedSourceFirst;",
      },
    ]);
  }
  for (const [name, code] of prepared) {
    need(
      ts.createSourceFile(name, code, ts.ScriptTarget.Latest, true).parseDiagnostics.length === 0,
    );
    let inverse = code;
    for (const l of [...layers].reverse().filter((l) => l.module === name))
      for (const { before, after } of [...l.edits].reverse()) {
        need(inverse.split(after).length === 2);
        inverse = inverse.replace(after, () => before);
      }
    need(inverse === raw.get(name));
  }
  return {
    name: "local-owned-source-candidate",
    enforce: "pre",
    runtimeSource: base.runtimeSource,
    manifest: Object.freeze({
      rawSHA256: base.manifest.rawSHA256,
      postB8SHA256: Object.freeze({ ...POST }),
      layers: Object.freeze(layers),
    }),
    configResolved(config) {
      need(config?.server?.hmr === false);
    },
    transform(code, id) {
      const name = ids.get(id.split("?")[0]);
      if (!name) return;
      need(id === resolve(root, name) && code === raw.get(name));
      applied.add(name);
      return { code: prepared.get(name), map: null };
    },
    assertApplied() {
      need(applied.size === 3);
    },
  };
}
