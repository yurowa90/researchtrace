import { planP1Leaf } from "./p1-independent-leaf-plan.mjs";

const SOURCE_HASH = "6d6ff3a2ce265e6670afc1cdd1866e89ca84371f587be100848cdbae4e1566c1";
const GZIP_HASH = "21bfb116e5a4dff86601d4c6bc81dae3991a29856c434833efd7578037588f57";
function requireSetup(condition, message) {
  if (!condition) throw new Error(`P1_VISIT_MANIFEST_SETUP: ${message}`);
}
function integer(value, name, minimum = 0, maximum = Number.MAX_SAFE_INTEGER) {
  requireSetup(
    Number.isSafeInteger(value) && value >= minimum && value <= maximum,
    `${name}: unsafe integer`,
  );
  return value;
}
function sum(a, b, name) {
  return integer(a + b, name);
}
function product(a, b, name) {
  return integer(a * b, name);
}
function dense(value, name) {
  requireSetup(Array.isArray(value), `${name}: array required`);
  for (let i = 0; i < value.length; i++)
    requireSetup(Object.hasOwn(value, i) && value[i] != null, `${name}: sparse/null entry`);
  return value;
}
function checkedPlan(input) {
  try {
    return planP1Leaf(input);
  } catch (error) {
    requireSetup(false, `leaf planner input rejected: ${error.message}`);
  }
}
function same(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}
function admission(value) {
  requireSetup(value && typeof value === "object", "missing admission");
  integer(value.resident, "resident");
  integer(value.peak, "peak", value.resident);
  integer(value.limit, "limit", value.peak);
}
function nullableId(value, list, name) {
  if (value !== null) integer(value, name, 0, list.length - 1);
}

/**
 * Successful frozen-source trace only. The caller verifies the case gzip hash
 * and native collection provenance; metadata strings alone do not prove those.
 * No product, P11 utility, browser, or candidate output is consumed.
 *
 * charges preserves every retained original callback object by ===. origins is
 * parallel metadata: original ordinals or synthetic stage/group addresses.
 * READ_SAVING is never emitted as a refund. Only [leaf.start, readsEnd) changes;
 * other callbacks, including parent masks and final close, remain untouched.
 * This predicts successful callback accounting, not native timing, failure
 * object identity, memory-limit acceptance, or a complete native fault trace.
 */
export function buildP1VisitManifest(reference) {
  requireSetup(reference?.accepted === true, "successful reference required");
  const meta = reference.metadata;
  requireSetup(
    meta?.schemaVersion === 1 &&
      meta.sourceHash === SOURCE_HASH &&
      meta.compressedSourceHash === GZIP_HASH,
    "frozen metadata mismatch",
  );
  const pins = {
    originalHelperHash: "f133066b92983d981d9c30d527035928640b4f6522a8c5615e790b90a94d7dbb",
    originalEvaluatorHash: "b98f7b26587eeb47b190a893382ed58957368ccfe372206b9b8c156ad5a57859",
    evaluatorHash: "6f2059efad3aed8ebb8c8c2c8b7498b5726bcb88b357b755b82ce9563e84c3d0",
    transformHash: "544b9ac5a1d8ecc8a2cab08c6ad6806f4a8d54763277835c8f404fd1852e480a",
    browser: "151.0.7922.34",
  };
  for (const [key, value] of Object.entries(pins))
    requireSetup(meta[key] === value, `provenance ${key} mismatch`);
  requireSetup(/^[a-f0-9]{64}$/.test(meta.sceneHash), "scene hash missing");
  const dependencies = dense(meta.dependencyHashes, "dependency hashes");
  requireSetup(
    dependencies.length === 2 &&
      dependencies[0].name === "native-transform-recipe" &&
      dependencies[0].sha256 ===
        "3c2ebf29795d7ac01d63446b711f12846bb8979977947f16c6ed511bceebed02" &&
      dependencies[1].name === "internal-resource-error" &&
      dependencies[1].sha256 === "99698deccaf329d5a6c9305e83329ef09a799b0faa4b02383b3d39d48881b074",
    "dependency provenance mismatch",
  );
  requireSetup(
    meta.sourceHooks === true && meta.nativeHooks === true && meta.faultInjection === false,
    "complete no-fault source/native audit required",
  );
  const mode = reference.accountingMode;
  requireSetup(
    ["off", "visits-only", "both"].includes(mode) && meta.accounting === mode,
    "accounting metadata mismatch",
  );
  requireSetup(
    ["bounded-replay", "adaptive", "reference"].includes(meta.strategy),
    "strategy metadata mismatch",
  );
  const rb = reference.readback;
  requireSetup(
    rb && typeof rb.own === "boolean" && [0, 1].includes(rb.e) && same(rb, meta.readback),
    "readback metadata mismatch",
  );
  if (rb.e === 0) requireSetup(rb.value === null, "implicit readback has a value");
  else {
    requireSetup(rb.own === true, "explicit readback lacks own value");
    integer(rb.value, "readbackRows", 1);
  }
  const hasVisits = mode !== "off",
    hasRead = mode === "both";
  requireSetup(reference.auditStatus?.auditError === null, "auditError is not null");
  const original = dense(reference.charges, "charges"),
    audit = reference.audit;
  requireSetup(audit, "audit required");
  const leaves = dense(audit.leaves, "leaves"),
    reads = dense(audit.reads, "reads"),
    pixels = dense(audit.pixels, "pixels");
  const events = dense(audit.events, "audit.events"),
    probes = dense(audit.visits, "audit.visits"),
    native = dense(audit.native, "audit.native");
  const nativeReads = dense(reference.reads, "native reads");
  const visitsPrefix = [0],
    bytesPrefix = [0];
  for (const charge of original) {
    requireSetup(
      ["visit", "read"].includes(charge.type) && charge.thisOk === true && charge.argc === 1,
      "malformed charge",
    );
    integer(charge.n, "charge.n");
    requireSetup(
      hasVisits && (hasRead || charge.type !== "read"),
      "callback contradicts accounting mode",
    );
    visitsPrefix.push(
      sum(visitsPrefix.at(-1), charge.type === "visit" ? charge.n : 0, "visit prefix"),
    );
    bytesPrefix.push(sum(bytesPrefix.at(-1), charge.type === "read" ? charge.n : 0, "byte prefix"));
  }
  requireSetup(
    reference.visits === visitsPrefix.at(-1) && reference.debt === bytesPrefix.at(-1),
    "reference callback totals mismatch",
  );
  requireSetup(
    reference.auditStatus.visitTotal === reference.visits &&
      reference.auditStatus.readTotal === reference.debt,
    "audit totals mismatch",
  );
  const boundary = (value, name) => integer(value, name, 0, original.length);
  const probeAt = new Map();
  let previousProbe = -1;
  for (const probe of probes) {
    const ordinal = integer(probe.ordinal, "probe ordinal", 0, original.length - 1);
    requireSetup(
      ordinal > previousProbe && original[ordinal].type === "visit",
      "duplicate/out-of-order/orphan visit probe",
    );
    previousProbe = ordinal;
    integer(probe.count, "probe.count");
    integer(probe.L, "L");
    integer(probe.C, "C");
    requireSetup(
      sum(probe.count, probe.L, "visit charge") === original[ordinal].n,
      "visit probe amount mismatch",
    );
    nullableId(probe.leafId, leaves, "probe leaf");
    nullableId(probe.readId, reads, "probe read");
    nullableId(probe.pixelId, pixels, "probe pixel");
    probeAt.set(ordinal, probe);
  }
  requireSetup(
    probes.length === original.filter((c) => c.type === "visit").length,
    "visit/probe cardinality mismatch",
  );
  const contextBindings = new Map();
  function context(record) {
    integer(record.contextId, "contextId");
    integer(record.canvasId, "canvasId");
    const bound = contextBindings.get(record.contextId);
    requireSetup(
      bound === undefined || bound === record.canvasId,
      "context/canvas binding mismatch",
    );
    contextBindings.set(record.contextId, record.canvasId);
  }
  leaves.forEach((leaf, id) => {
    context(leaf);
    requireSetup(
      leaf.id === id && typeof leaf.full === "boolean" && typeof leaf.clippedOnly === "boolean",
      "leaf identity/flags mismatch",
    );
    integer(leaf.pass, "leaf.pass", 0, 1);
    integer(leaf.index, "leaf.index");
    integer(leaf.canvasId, "leaf canvas");
    integer(leaf.maskId, "maskId");
    boundary(leaf.start, "leaf.start");
    boundary(leaf.readsEnd, "leaf.readsEnd");
    boundary(leaf.end, "leaf.end");
    requireSetup(
      leaf.start <= leaf.readsEnd && leaf.readsEnd <= leaf.end,
      "leaf range/tail mismatch",
    );
    dense(leaf.readIds, "leaf.readIds");
    requireSetup(leaf.readIds.length > 0, "empty observed leaf");
  });
  reads.forEach((read, id) => {
    context(read);
    requireSetup(read.id === id, "read identity mismatch");
    nullableId(read.leafId, leaves, "read.leafId");
    integer(read.canvasId, "read canvas");
    integer(read.byteStart, "byteStart");
    admission(read.admission);
    boundary(read.start, "read.start");
    boundary(read.end, "read.end");
    requireSetup(read.start <= read.end, "read range mismatch");
    dense(read.chunks, "read.chunks");
    requireSetup(read.chunks.length > 0, "empty read chunks");
    dense(read.pixelIds, "read.pixelIds");
  });
  pixels.forEach((pixel, id) => {
    requireSetup(pixel.id === id, "pixel identity mismatch");
    integer(pixel.leafId, "pixel leaf", 0, leaves.length - 1);
    integer(pixel.readId, "pixel read", 0, reads.length - 1);
    integer(pixel.pass, "pixel pass", 0, 1);
    integer(pixel.index, "pixel index");
    integer(pixel.pixel, "pixel address");
    integer(pixel.alpha, "alpha", 0, 255);
    integer(pixel.chunkOrdinal, "pixel chunk", 0, reads[pixel.readId].chunks.length - 1);
    boundary(pixel.start, "pixel.start");
    boundary(pixel.end, "pixel.end");
    requireSetup(pixel.start <= pixel.end, "pixel range mismatch");
  });

  // IDs plus event ordinals validate off mode even when all offsets equal zero.
  let leaf = null,
    read = null,
    chunk = null,
    pixel = null;
  let nextLeaf = 0,
    nextRead = 0,
    nextPixel = 0,
    chunkIndex = 0,
    readPixelIndex = 0,
    leafReadIndex = 0;
  let leafEnded = false,
    nativeReturned = false,
    probeCount = 0,
    previousOffset = 0;
  const markerOrdinals = new Map();
  function marker(event, key, expectedOffset) {
    requireSetup(!markerOrdinals.has(key), `duplicate marker ${key}`);
    requireSetup(event.chargeOffset === expectedOffset, `marker offset mismatch ${key}`);
    markerOrdinals.set(key, event.ordinal);
  }
  for (let ordinal = 0; ordinal < events.length; ordinal++) {
    const event = events[ordinal];
    requireSetup(event.ordinal === ordinal, "audit ordinal mismatch");
    boundary(event.chargeOffset, "event offset");
    requireSetup(event.chargeOffset >= previousOffset, "audit offset reversed");
    previousOffset = event.chargeOffset;
    requireSetup(
      event.visitTotal === visitsPrefix[event.chargeOffset] &&
        event.readTotal === bytesPrefix[event.chargeOffset],
      "audit prefix mismatch",
    );
    switch (event.kind) {
      case "visitProbe": {
        const probe = probeAt.get(event.chargeOffset);
        requireSetup(
          probe && !markerOrdinals.has(`visit:${event.chargeOffset}`),
          "duplicate/orphan probe marker",
        );
        requireSetup(
          ["count", "L", "C", "leafId", "readId", "pixelId"].every(
            (key) => event[key] === probe[key],
          ),
          "probe marker metadata mismatch",
        );
        requireSetup(
          probe.leafId === (leaf?.id ?? null) &&
            probe.readId === (read?.id ?? null) &&
            probe.pixelId === (pixel?.id ?? null),
          "probe scope mismatch",
        );
        markerOrdinals.set(`visit:${event.chargeOffset}`, ordinal);
        probeCount++;
        break;
      }
      case "leaf.ready":
        requireSetup(
          !leaf && !read && !pixel && event.leafId === nextLeaf,
          "leaf ready order/overlap",
        );
        leaf = leaves[nextLeaf++];
        requireSetup(leaf, "orphan leaf marker");
        leafEnded = false;
        leafReadIndex = 0;
        marker(event, `leaf:${leaf.id}:ready`, leaf.start);
        break;
      case "leaf.readsEnd":
        requireSetup(
          leaf &&
            !read &&
            !pixel &&
            !leafEnded &&
            event.leafId === leaf.id &&
            leafReadIndex === leaf.readIds.length,
          "leaf readsEnd missing/overlap/read IDs",
        );
        leafEnded = true;
        marker(event, `leaf:${leaf.id}:readsEnd`, leaf.readsEnd);
        break;
      case "leaf.exit":
        requireSetup(
          leaf && leafEnded && !read && event.leafId === leaf.id,
          "leaf exit without readsEnd",
        );
        marker(event, `leaf:${leaf.id}:exit`, leaf.end);
        leaf = null;
        leafEnded = false;
        break;
      case "read.enter":
        requireSetup(
          !read && !pixel && !leafEnded && event.readId === nextRead,
          "read enter order/overlap",
        );
        read = reads[nextRead++];
        requireSetup(read && read.leafId === (leaf?.id ?? null), "read/leaf identity mismatch");
        if (leaf)
          requireSetup(
            leaf.readIds[leafReadIndex] === read.id &&
              read.rowIndex === leafReadIndex++ &&
              read.canvasId === leaf.canvasId &&
              read.contextId === leaf.contextId,
            "leaf read order/context/canvas mismatch",
          );
        else requireSetup(read.rowIndex === null, "parent rowIndex must be null");
        chunkIndex = 0;
        readPixelIndex = 0;
        marker(event, `read:${read.id}:enter`, read.start);
        break;
      case "chunk.beforeReserve":
        requireSetup(
          read && !chunk && !pixel && event.readId === read.id && event.chunkOrdinal === chunkIndex,
          "chunk begin order/overlap",
        );
        chunk = read.chunks[chunkIndex];
        requireSetup(chunk && chunk.ordinal === chunkIndex, "orphan chunk");
        nativeReturned = false;
        marker(event, `chunk:${read.id}:${chunkIndex}:before`, chunk.beforeReserve);
        break;
      case "chunk.nativeReturn":
        requireSetup(
          read &&
            chunk &&
            !pixel &&
            !nativeReturned &&
            event.readId === read.id &&
            event.chunkOrdinal === chunkIndex,
          "nativeReturn order/duplicate",
        );
        nativeReturned = true;
        marker(event, `chunk:${read.id}:${chunkIndex}:native`, chunk.nativeReturn);
        break;
      case "pixel.begin":
        requireSetup(
          leaf && read && chunk && nativeReturned && !pixel && event.pixelId === nextPixel,
          "pixel begin order/overlap",
        );
        pixel = pixels[nextPixel++];
        requireSetup(
          pixel &&
            pixel.leafId === leaf.id &&
            pixel.readId === read.id &&
            pixel.chunkOrdinal === chunkIndex &&
            pixel.pass === leaf.pass &&
            pixel.index === leaf.index &&
            read.pixelIds[readPixelIndex++] === pixel.id,
          "pixel linkage mismatch",
        );
        marker(event, `pixel:${pixel.id}:begin`, pixel.start);
        break;
      case "pixel.end":
        requireSetup(pixel && event.pixelId === pixel.id, "pixel end missing/duplicate");
        marker(event, `pixel:${pixel.id}:end`, pixel.end);
        pixel = null;
        break;
      case "chunk.exit":
        requireSetup(
          read &&
            chunk &&
            nativeReturned &&
            !pixel &&
            event.readId === read.id &&
            event.chunkOrdinal === chunkIndex,
          "chunk exit incomplete",
        );
        marker(event, `chunk:${read.id}:${chunkIndex}:exit`, chunk.end);
        chunk = null;
        chunkIndex++;
        break;
      case "read.exit":
        requireSetup(
          read &&
            !chunk &&
            !pixel &&
            event.readId === read.id &&
            chunkIndex === read.chunks.length &&
            readPixelIndex === read.pixelIds.length,
          "read exit incomplete/orphan pixels",
        );
        marker(event, `read:${read.id}:exit`, read.end);
        read = null;
        break;
      default:
        requireSetup(false, `unknown audit marker ${event.kind}`);
    }
  }
  requireSetup(
    !leaf &&
      !read &&
      !chunk &&
      !pixel &&
      nextLeaf === leaves.length &&
      nextRead === reads.length &&
      nextPixel === pixels.length &&
      probeCount === probes.length,
    "missing end marker/orphan ID/probe",
  );

  // Link successful native pairs, original chunks, physical alpha addresses and
  // independent native read records. Parent post-native mask charges stay opaque.
  const nativeGet = [];
  for (let i = 0; i < native.length; i += 2) {
    const a = native[i],
      b = native[i + 1];
    requireSetup(
      a.ordinal === i && b?.ordinal === i + 1 && a.phase === "attempt" && b.phase === "return",
      "native attempt/return pair mismatch",
    );
    boundary(a.chargeOffset, "native offset");
    requireSetup(i === 0 || a.chargeOffset >= native[i - 1].chargeOffset, "native offset reversed");
    requireSetup(
      a.op === b.op &&
        a.canvas === b.canvas &&
        a.chargeOffset === b.chargeOffset &&
        same(a.box, b.box),
      "native return metadata mismatch",
    );
    if (a.op === "getImageData") nativeGet.push({ event: a, nativeOrdinal: i });
  }
  requireSetup(nativeGet.length === nativeReads.length, "native read coverage mismatch");
  let nativeIndex = 0,
    physicalBytes = 0,
    pageWidth = null,
    pageHeight = null;
  const boxes = [],
    nativePositions = [],
    nativeEndPositions = [];
  for (const r of reads) {
    requireSetup(r.byteStart === physicalBytes, "read byteStart discontinuity");
    let yOffset = 0,
      firstBox = null;
    for (let c = 0; c < r.chunks.length; c++) {
      const ch = r.chunks[c],
        external = nativeReads[nativeIndex],
        n = nativeGet[nativeIndex++];
      requireSetup(external && n, "chunk/native read cardinality mismatch");
      const box = ch.box;
      requireSetup(box, "chunk box missing");
      for (const key of ["x", "y", "w", "h"])
        integer(box[key], `box.${key}`, key === "w" || key === "h" ? 1 : 0);
      requireSetup(
        Array.isArray(external.canvas) && external.canvas.length === 2,
        "native canvas dimensions missing",
      );
      const [w, h] = external.canvas;
      integer(w, "page width", 1);
      integer(h, "page height", 1);
      product(w, h, "page pixels");
      if (pageWidth === null) {
        pageWidth = w;
        pageHeight = h;
      }
      requireSetup(
        w === pageWidth &&
          h === pageHeight &&
          sum(box.x, box.w, "right") <= w &&
          sum(box.y, box.h, "bottom") <= h,
        "canvas/box range mismatch",
      );
      requireSetup(
        n.event.canvas === r.canvasId &&
          external.canvasId === r.canvasId &&
          same(n.event.box, [box.x, box.y, box.w, box.h]) &&
          ["x", "y", "w", "h"].every((key) => external[key] === box[key]),
        "native geometry/canvas linkage mismatch",
      );
      requireSetup(
        ch.nativeAttempt === ch.nativeReturn && ch.nativeReturn === n.event.chargeOffset,
        "native charge boundary mismatch",
      );
      requireSetup(
        ch.offsetY === yOffset && ch.rows === box.h && ch.byteStart === physicalBytes,
        "chunk offset/byteStart mismatch",
      );
      const bytes = product(product(box.w, box.h, "chunk pixels"), 4, "chunk bytes");
      requireSetup(ch.bytes === bytes, "chunk byte size mismatch");
      admission(ch.admission);
      if (!firstBox) {
        firstBox = box;
        requireSetup(same(ch.admission, r.admission), "read/chunk admission mismatch");
        nativePositions[r.id] = n.nativeOrdinal;
      }
      nativeEndPositions[r.id] = n.nativeOrdinal;
      requireSetup(
        box.x === firstBox.x && box.w === firstBox.w && box.y === firstBox.y + yOffset,
        "chunk geometry discontinuity",
      );
      requireSetup(
        rb.e
          ? box.h <= rb.value && (c === r.chunks.length - 1 || box.h === rb.value)
          : r.chunks.length === 1,
        "chunk cap/readback mismatch",
      );
      requireSetup(external.debt === bytesPrefix[ch.nativeAttempt], "native debt mismatch");
      physicalBytes = sum(physicalBytes, bytes, "physical byte total");
      yOffset = sum(yOffset, box.h, "tile height");
    }
    boxes[r.id] = { ...firstBox, h: yOffset };
  }
  requireSetup(
    nativeIndex === nativeGet.length && reference.stats?.readBytes === physicalBytes,
    "physical read coverage/stats mismatch",
  );
  if (rb.e)
    requireSetup(pageHeight !== null && rb.value <= pageHeight, "readbackRows exceeds page");
  if (hasRead)
    requireSetup(reference.debt === physicalBytes, "read callbacks do not cover physical bytes");

  const leafStates = new Map();
  for (const v of probes)
    if (v.leafId !== null) {
      const old = leafStates.get(v.leafId);
      if (old) requireSetup(old.L === v.L && old.C === v.C, "leaf L/C changed");
      else leafStates.set(v.leafId, { L: v.L, C: v.C, probeSourceOrdinal: v.ordinal });
    }
  function expectVisit(cursor, count, state, label) {
    if (!hasVisits) return cursor;
    const v = probeAt.get(cursor);
    requireSetup(
      original[cursor]?.type === "visit" &&
        v?.count === count &&
        v.L === state.L &&
        v.C === state.C,
      `${label}: unclassified visit/header`,
    );
    return cursor + 1;
  }
  const headerReadOrdinals = new Set();
  for (const r of reads) {
    const state = hasVisits ? probeAt.get(r.start) : { L: 0, C: 0 };
    requireSetup(state, "read entry probe missing");
    let cursor = expectVisit(r.start, 1, state, "read entry");
    let p = 0,
      lastPixel = -1;
    for (const ch of r.chunks) {
      if (rb.e) cursor = expectVisit(cursor, 1, state, "chunk loop");
      requireSetup(cursor === ch.beforeReserve, "beforeReserve boundary mismatch");
      cursor = expectVisit(cursor, ch.rows, state, "rows");
      cursor = expectVisit(cursor, product(ch.box.w, ch.rows, "scan pixels"), state, "scan width");
      cursor = expectVisit(cursor, 1, state, "native boundary");
      if (hasRead) {
        requireSetup(
          original[cursor]?.type === "read" &&
            original[cursor].n === ch.bytes &&
            !headerReadOrdinals.has(cursor),
          "read header bytes mismatch",
        );
        headerReadOrdinals.add(cursor);
        cursor++;
        cursor = expectVisit(cursor, sum(2, state.C, "close count"), state, "read close");
      }
      requireSetup(cursor === ch.nativeReturn, "header/nativeReturn gap");
      if (r.leafId === null) {
        requireSetup(r.pixelIds.length === 0, "parent has leaf pixels");
        cursor = ch.end;
        continue;
      }
      const l = leaves[r.leafId];
      while (p < r.pixelIds.length && pixels[r.pixelIds[p]].chunkOrdinal === ch.ordinal) {
        const px = pixels[r.pixelIds[p++]];
        requireSetup(px.start === cursor, "unclassified pixel gap");
        const y = Math.floor(px.pixel / pageWidth),
          x = px.pixel % pageWidth;
        requireSetup(
          px.pixel > lastPixel &&
            x >= ch.box.x &&
            x < ch.box.x + ch.box.w &&
            y >= ch.box.y &&
            y < ch.box.y + ch.box.h,
          "pixel address/order outside native box",
        );
        lastPixel = px.pixel;
        const callCount = px.end - px.start;
        const counts = l.clippedOnly ? [2] : l.pass === 0 ? [1, 1] : Array(callCount).fill(1);
        if (hasVisits)
          requireSetup(
            l.clippedOnly
              ? callCount === 1
              : l.pass === 0
                ? callCount === 2
                : callCount === 2 || (callCount === 3 && (px.alpha === 0 || px.alpha === 255)),
            "pixel/store callback count mismatch",
          );
        for (const count of hasVisits ? counts : [])
          cursor = expectVisit(cursor, count, state, "pixel/store");
        requireSetup(cursor === px.end, "pixel end mismatch");
      }
      requireSetup(cursor === ch.end, "unclassified leaf pixel tail");
    }
    requireSetup(cursor === r.end && p === r.pixelIds.length, "read tail/pixel coverage mismatch");
  }

  requireSetup(
    headerReadOrdinals.size === original.filter((c) => c.type === "read").length,
    "read accounting outside a chunk header",
  );
  const charges = [],
    origins = [],
    leafPlans = [];
  const dispositions = Array(original.length).fill(null),
    pixelSpans = Array(pixels.length).fill(null);
  function pixelCoverage(px, outputStart, outputEnd, groupIndex) {
    requireSetup(pixelSpans[px.id] === null, "duplicate pixel coverage");
    pixelSpans[px.id] = {
      pixel: px,
      pixelId: px.id,
      leafId: px.leafId,
      groupIndex,
      sourceStart: px.start,
      sourceEnd: px.end,
      outputStart,
      outputEnd,
    };
  }
  const coverage = {
    originalCharges: original.length,
    preservedCharges: 0,
    replacedHeaderCharges: 0,
    syntheticCharges: 0,
    pixelCharges: 0,
    leaves: leaves.length,
    eligibleLeaves: 0,
    originalLeafReads: 0,
    predictedLeafReads: 0,
    originalReadCallbacks: original.filter((c) => c.type === "read").length,
    predictedReadCallbacks: 0,
  };
  function preserve(start, end) {
    for (let ordinal = start; ordinal < end; ordinal++) {
      requireSetup(dispositions[ordinal] === null, "duplicate original ordinal");
      dispositions[ordinal] = {
        sourceOrdinal: ordinal,
        disposition: "preserved",
        outputOrdinal: charges.length,
      };
      charges.push(original[ordinal]);
      origins.push({ kind: "original", ordinal, sourceOrdinal: ordinal });
      coverage.preservedCharges++;
    }
  }
  function synthetic(type, n, address) {
    if (!hasVisits) return;
    integer(n, "synthetic charge");
    charges.push({ type, n, thisOk: true, argc: 1 });
    origins.push({ kind: "synthetic", ...address });
    coverage.syntheticCharges++;
  }
  let cursor = 0,
    deltaVisits = 0,
    removedNativeReads = 0,
    addedTStages = 0;
  for (const l of leaves) {
    requireSetup(l.start >= cursor, "overlapping leaf spans");
    const rr = l.readIds.map((id) => reads[id]);
    requireSetup(
      rr[0].start === l.start && rr.at(-1).end === l.readsEnd,
      "leaf/read extent mismatch",
    );
    rr.forEach((r, i) =>
      requireSetup(i === 0 || rr[i - 1].end === r.start, "leaf read gap/overlap"),
    );
    const firstNative = nativePositions[rr[0].id],
      lastNative = nativeEndPositions[rr.at(-1).id];
    for (let i = firstNative; i <= lastNative; i += 2)
      requireSetup(native[i].op === "getImageData", "native paint between leaf reads");
    const state = hasVisits ? leafStates.get(l.id) : { L: 0, C: 0 };
    requireSetup(state, "leaf accounting state missing");
    const planned = checkedPlan({
      rows: rr.map((r) => ({ ...boxes[r.id], byteStart: r.byteStart, admission: r.admission })),
      pass: l.pass,
      ...state,
      accounting: mode,
      readbackRows: rb.e ? rb.value : undefined,
      clippedOnly: l.clippedOnly,
      full: l.full,
      mode: meta.strategy === "reference" ? "reference" : "partition",
      partitionStrategy:
        meta.strategy === "adaptive" || meta.strategy === "reference"
          ? "adaptive"
          : "bounded-replay",
    });
    preserve(cursor, l.start);
    const outputStart = charges.length;
    const occurrences = new Map();
    const address = (stage, groupOrdinal, group, extra = {}) => {
      const key = `${groupOrdinal}:${stage}`,
        stageOccurrence = occurrences.get(key) ?? 0;
      occurrences.set(key, stageOccurrence + 1);
      const anchor = stage === "T3" ? l.readsEnd : group ? rr[group.rowIndex].start : l.start;
      return {
        stage,
        stageOccurrence,
        leafId: l.id,
        pass: l.pass,
        index: l.index,
        captureIndex: l.index,
        groupOrdinal,
        groupIndex: groupOrdinal,
        rowIndex: group?.rowIndex ?? 0,
        byteStart: group?.byteStart ?? rr[0].byteStart,
        sourceChargeOffset: anchor,
        ...extra,
      };
    };
    if (!planned.eligible) {
      preserve(l.start, l.readsEnd);
      for (const r of rr)
        for (const id of r.pixelIds) {
          const px = pixels[id];
          pixelCoverage(px, outputStart + px.start - l.start, outputStart + px.end - l.start, null);
        }
    } else {
      coverage.eligibleLeaves++;
      synthetic("visit", sum(4, state.L, "T0 amount"), address("T0", null));
      const prepByRow = new Map();
      for (const step of planned.steps)
        if (step.tag === "T1" || step.tag === "T2") {
          if (!prepByRow.has(step.rowIndex)) prepByRow.set(step.rowIndex, []);
          prepByRow.get(step.rowIndex).push(step);
        }
      planned.groups.forEach((group, groupOrdinal) => {
        for (const step of prepByRow.get(group.rowIndex) ?? [])
          synthetic(
            "visit",
            sum(step.amount, state.L, "prep amount"),
            address(
              step.tag,
              groupOrdinal,
              group,
              step.tag === "T1"
                ? { inspectedRowIndex: step.inspectedRowIndex }
                : { runLength: step.runLength },
            ),
          );
        const slice = rr.slice(group.rowIndex, group.rowIndex + group.rowCount);
        if (group.rowCount === 1) {
          const start = charges.length,
            r = slice[0];
          preserve(r.start, r.end);
          for (const id of r.pixelIds) {
            const px = pixels[id];
            pixelCoverage(px, start + px.start - r.start, start + px.end - r.start, groupOrdinal);
          }
        } else {
          requireSetup(
            slice.every((r) => r.chunks.length === 1 && boxes[r.id].h === 1),
            "merged read is not single h1 chunk",
          );
          for (const r of slice)
            for (let ordinal = r.start; ordinal < r.chunks[0].nativeReturn; ordinal++) {
              requireSetup(dispositions[ordinal] === null, "duplicate removed header");
              dispositions[ordinal] = {
                sourceOrdinal: ordinal,
                disposition: "removed-header",
                leafId: l.id,
                groupIndex: groupOrdinal,
              };
            }
          const v = (count, stage) =>
            synthetic(
              "visit",
              sum(count, state.L, "group header amount"),
              address(stage, groupOrdinal, group),
            );
          v(1, "HEADER_ENTRY");
          if (rb.e) v(1, "CHUNK_LOOP");
          v(group.h, "ROWS");
          v(product(group.w, group.h, "group pixels"), "SCAN");
          v(1, "NATIVE_BOUNDARY");
          if (hasRead) {
            synthetic(
              "read",
              product(product(group.w, group.h, "group pixels"), 4, "group bytes"),
              address("READ_BYTES", groupOrdinal, group),
            );
            v(sum(2, state.C, "close count"), "READ_CLOSE");
          }
          for (const r of slice)
            for (const id of r.pixelIds) {
              const px = pixels[id],
                start = charges.length;
              preserve(px.start, px.end);
              pixelCoverage(px, start, charges.length, groupOrdinal);
            }
        }
      });
      if (hasRead && planned.groups.at(-1)?.rowCount >= 2)
        synthetic(
          "visit",
          sum(sum(2, state.C, "T3 close"), state.L, "T3 amount"),
          address("T3", planned.groups.length - 1, planned.groups.at(-1)),
        );
    }
    removedNativeReads += planned.removedReadCalls;
    addedTStages += planned.addedVisitCalls;
    coverage.originalLeafReads += rr.length;
    coverage.predictedLeafReads += planned.groups.length;
    deltaVisits = integer(
      deltaVisits + planned.deltaVisits,
      "deltaVisits",
      -Number.MAX_SAFE_INTEGER,
    );
    leafPlans.push({
      leafId: l.id,
      pass: l.pass,
      index: l.index,
      captureIndex: l.index,
      L: state.L,
      C: state.C,
      probeSourceOrdinal: state.probeSourceOrdinal ?? null,
      eligible: planned.eligible,
      e: planned.e,
      q: planned.q,
      cap: planned.cap,
      readIds: l.readIds.slice(),
      pixelIds: rr.flatMap((r) => r.pixelIds),
      originalStart: l.start,
      originalEnd: l.readsEnd,
      outputStart,
      outputEnd: charges.length,
      groups: planned.groups,
      deltaVisits: planned.deltaVisits,
      plan: planned,
    });
    cursor = l.readsEnd;
  }
  preserve(cursor, original.length);
  let totalVisits = 0,
    totalReadBytes = 0;
  const budgets = [];
  for (const [outputOrdinal, charge] of charges.entries()) {
    const budget = { outputOrdinal, beforeVisits: totalVisits, beforeReadBytes: totalReadBytes };
    if (charge.type === "visit") totalVisits = sum(totalVisits, charge.n, "candidate visits");
    else {
      totalReadBytes = sum(totalReadBytes, charge.n, "candidate read bytes");
      coverage.predictedReadCallbacks++;
    }
    budgets.push({ ...budget, afterVisits: totalVisits, afterReadBytes: totalReadBytes });
  }
  requireSetup(
    totalVisits - reference.visits === deltaVisits && totalReadBytes === reference.debt,
    "planner/manifest total mismatch",
  );
  coverage.replacedHeaderCharges = original.length - coverage.preservedCharges;
  coverage.pixelCharges = pixels.reduce((n, px) => sum(n, px.end - px.start, "pixel charges"), 0);
  requireSetup(
    coverage.preservedCharges + coverage.replacedHeaderCharges === original.length &&
      origins.length === charges.length,
    "charge coverage mismatch",
  );
  requireSetup(
    dispositions.every((d) => d !== null) && pixelSpans.every((p) => p !== null),
    "incomplete original/pixel coverage",
  );
  const originalVisitCallbacks = original.length - coverage.originalReadCallbacks;
  const visitCallbacks = charges.length - coverage.predictedReadCallbacks;
  const predictedNativeReads = nativeGet.length - removedNativeReads;
  requireSetup(
    coverage.predictedReadCallbacks ===
      coverage.originalReadCallbacks - (hasRead ? removedNativeReads : 0),
    "read callback count mismatch",
  );
  requireSetup(
    charges.length ===
      original.length +
        addedTStages -
        (hasVisits ? removedNativeReads * ((hasRead ? 6 : 4) + rb.e) : 0),
    "total callback coefficient mismatch",
  );
  requireSetup(
    visitCallbacks ===
      originalVisitCallbacks +
        addedTStages -
        (hasVisits ? removedNativeReads * ((hasRead ? 5 : 4) + rb.e) : 0),
    "visit callback coefficient mismatch",
  );
  coverage.originalOrdinals = dispositions;
  coverage.pixelSpans = pixelSpans;
  const callbackTotals = {
    originalCallbacks: original.length,
    callbacks: charges.length,
    deltaCallbacks: charges.length - original.length,
    originalVisitCallbacks,
    visitCallbacks,
    deltaVisitCallbacks: visitCallbacks - originalVisitCallbacks,
    originalReadCallbacks: coverage.originalReadCallbacks,
    readCallbacks: coverage.predictedReadCallbacks,
    deltaReadCallbacks: coverage.predictedReadCallbacks - coverage.originalReadCallbacks,
    originalNativeReads: nativeGet.length,
    nativeReads: predictedNativeReads,
    deltaNativeReads: -removedNativeReads,
  };
  return {
    charges,
    origins,
    budgets,
    pixels: pixels.slice(),
    leafPlans,
    totals: {
      originalVisits: reference.visits,
      visits: totalVisits,
      deltaVisits,
      originalReadBytes: reference.debt,
      readBytes: totalReadBytes,
      physicalReadBytes: physicalBytes,
      ...callbackTotals,
    },
    coverage,
  };
}
