import { planP11Leaf } from "./p11-independent-leaf-plan.mjs";

function requireSetup(condition, message) {
  if (!condition) throw new Error(`P11_VISIT_MANIFEST_SETUP: ${message}`);
}

function integer(value, name, minimum = 0) {
  requireSetup(Number.isSafeInteger(value) && value >= minimum, `${name}: safe integer required`);
  return value;
}

function array(value, name) {
  requireSetup(Array.isArray(value), `${name}: array required`);
  for (let i = 0; i < value.length; i++) {
    requireSetup(Object.hasOwn(value, i) && value[i] != null, `${name}: sparse/null entry`);
  }
  return value;
}

function leafKey(leaf) {
  if (leaf === null) return null;
  requireSetup(leaf && typeof leaf === "object", "leaf metadata missing");
  integer(leaf.pass, "leaf.pass");
  integer(leaf.index, "leaf.index");
  requireSetup([0, 1].includes(leaf.full), "leaf.full must be 0/1");
  requireSetup([0, 1].includes(leaf.clippedOnly), "leaf.clippedOnly must be 0/1");
  return `${leaf.pass}:${leaf.index}:${leaf.full}:${leaf.clippedOnly}`;
}

function eligible(alpha, leaf) {
  return alpha === true && leaf?.full === 0 && leaf?.clippedOnly === 1;
}

/**
 * Converts a successful, complete FROZEN bounded-replay execution, never a
 * candidate result. The caller establishes frozen-source/platform provenance.
 * Events are actual external consumeVisits callbacks; readPoints record the
 * number of those callbacks already observed (including read+loop, before
 * reserve). No native pixels or visits are synthesized from fixture totals.
 *
 * Original events (including pixel callbacks) retain all metadata and order.
 * Only eligible six-call read headers are replaced, plus reviewed T0..T3.
 * Grouping moves native reads relative to pixels; this is an accounting model,
 * not a fabricated native observation or proof of native timing.
 *
 * cutoff.ordinal is the ZERO-based index in returned events. acceptedBefore
 * is the exact limit that admits the prefix but refuses that next callback;
 * requestedTotal is acceptedBefore+amount. Missing T2/T3 yield null cutoffs.
 * Input/output objects must be treated as immutable (preserved events share
 * identity). Ambiguous/reappearing eligible leaf spans fail closed.
 */
export function buildP11VisitManifest(reference, { K = 16 } = {}) {
  integer(K, "K");
  requireSetup(K <= 16, "K must be capped at 16");
  requireSetup(reference?.base && reference?.audit, "reference.base/audit required");
  requireSetup(reference.base.accepted !== false, "reference execution failed");
  const original = array(reference.audit.visitEvents, "visitEvents");
  const reads = array(reference.audit.readPoints, "readPoints");
  const baseVisits = integer(reference.base.visits, "base.visits");
  const spans = [];
  const seenLeaves = new Set();
  let originalTotal = 0;
  let current = null;
  for (let i = 0; i < original.length; i++) {
    const event = original[i];
    integer(event.amount, "event.amount", 1);
    requireSetup(typeof event.alpha === "boolean", "event.alpha must be boolean");
    const key = leafKey(event.leaf);
    // Non-alpha callers can legitimately lack the private visit probe.
    const probed = [event.count, event.L, event.C].some((v) => v !== null);
    if (probed || eligible(event.alpha, event.leaf)) {
      integer(event.count, "event.count");
      integer(event.L, "event.L");
      integer(event.C, "event.C");
      requireSetup(
        event.amount === integer(event.count + event.L, "event charge"),
        "event amount != count+L",
      );
    }
    originalTotal = integer(originalTotal + event.amount, "original event sum");
    if (!eligible(event.alpha, event.leaf)) {
      current = null;
      continue;
    }
    if (!current || current.key !== key) {
      requireSetup(!seenLeaves.has(key), "eligible leaf reappears/ambiguous span");
      seenLeaves.add(key);
      current = { key, start: i, end: i + 1, leaf: event.leaf, L: event.L, C: event.C, rows: [] };
      spans.push(current);
    }
    requireSetup(event.L === current.L && event.C === current.C, "leaf L/C changed");
    current.end = i + 1;
  }
  requireSetup(originalTotal === baseVisits, "original event sum != base.visits");

  let byteEnd = 0;
  let previousStart = -1;
  let spanIndex = 0;
  for (const point of reads) {
    requireSetup(point.privateAlpha === true, "readPoint must be private alpha");
    const key = leafKey(point.leaf);
    integer(point.contextId, "read contextId");
    integer(point.w, "read width", 1);
    integer(point.h, "read height", 1);
    integer(point.byteStart, "read byteStart");
    requireSetup(point.byteStart === byteEnd, "alpha byteStart must be contiguous from zero");
    byteEnd = integer(
      point.byteStart + integer(4 * point.w * point.h, "read bytes"),
      "alpha byte end",
    );
    const start = integer(point.visitCallbackCount, "visitCallbackCount", 2) - 2;
    requireSetup(
      start > previousStart && start + 2 <= original.length,
      "read callback address/order invalid",
    );
    previousStart = start;
    const first = original[start];
    requireSetup(
      first.alpha === true && leafKey(first.leaf) === key,
      "read callback leaf mismatch",
    );
    if (!eligible(point.privateAlpha, point.leaf)) continue;
    requireSetup(
      point.clippedOnly === true || point.clippedOnly === 1,
      "read clippedOnly mismatch",
    );
    requireSetup(point.h === 1, "frozen eligible read height must be 1");
    while (spanIndex < spans.length && spans[spanIndex].end <= start) spanIndex++;
    const span = spans[spanIndex];
    requireSetup(
      span && span.key === key && span.start <= start && start < span.end,
      "read outside leaf span",
    );
    requireSetup(
      point.visitState?.L === span.L && point.visitState?.C === span.C,
      "read L/C mismatch",
    );
    if (span.rows.length) {
      requireSetup(span.contextId === point.contextId, "leaf context changed");
    } else {
      span.contextId = point.contextId;
      requireSetup(start === span.start, "leaf starts before its first read header");
    }
    span.rows.push({ ...point, start });
  }

  const events = [];
  const groups = [];
  const cutoffs = { firstPrep: null, lastTrailing: null };
  let totalVisits = 0;
  let deltaVisits = 0;
  let cursor = 0;
  function emit(event, added = false) {
    const acceptedBefore = totalVisits;
    totalVisits = integer(totalVisits + event.amount, "manifest event sum");
    const ordinal = events.length;
    events.push(event);
    if (added && ((event.tag === "T2" && cutoffs.firstPrep === null) || event.tag === "T3")) {
      const cutoff = { ...event, ordinal, acceptedBefore, requestedTotal: totalVisits };
      if (event.tag === "T2") cutoffs.firstPrep = cutoff;
      else cutoffs.lastTrailing = cutoff;
    }
  }
  function preserve(start, end) {
    for (let i = start; i < end; i++) emit(original[i]);
  }
  for (const span of spans) {
    requireSetup(span.rows.length > 0, "eligible leaf has no readPoint");
    const { rows, L, C, leaf, contextId } = span;
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      row.end = rows[i + 1]?.start ?? span.end;
      requireSetup(row.start + 6 <= row.end, "incomplete read header");
      const counts = [1, 1, 1, row.w, 1, integer(2 + C, "close count")];
      for (let j = 0; j < counts.length; j++) {
        requireSetup(
          original[row.start + j].count === counts[j],
          `read header[${j}] count mismatch`,
        );
      }
      for (let j = row.start + 6; j < row.end; j++) {
        requireSetup(original[j].count === 2, "pixel callback count must be 2");
      }
    }
    const plan = planP11Leaf({ rows, K, L, C });
    deltaVisits = integer(
      deltaVisits + plan.deltaVisits,
      "independent delta",
      -Number.MAX_SAFE_INTEGER,
    );
    preserve(cursor, span.start);
    let rowIndex = 0;
    let stepIndex = 0;
    function charge(step) {
      emit(
        {
          amount: integer(step.amount + L, "new charge"),
          alpha: true,
          leaf,
          count: step.amount,
          L,
          C,
          tag: step.tag,
          rowIndex: step.rowIndex,
          contextId,
          byteStart: rows[step.rowIndex].byteStart,
          ...(step.inspectedRowIndex === undefined
            ? {}
            : { inspectedRowIndex: step.inspectedRowIndex }),
        },
        true,
      );
    }
    for (const group of plan.groups) {
      while (stepIndex < plan.steps.length) {
        const step = plan.steps[stepIndex];
        if (step.rowIndex !== rowIndex || step.tag === "T3") break;
        stepIndex++;
        if (step.tag !== "READ_SAVING") charge(step);
      }
      const row = rows[rowIndex];
      groups.push({
        ...group,
        leaf,
        contextId,
        pass: leaf.pass,
        index: leaf.index,
        id: `${contextId}:${leaf.pass}:${leaf.index}`,
        rowIndex,
      });
      if (group.h === 1) preserve(row.start, row.start + 6);
      else {
        const counts = [1, 1, group.h, integer(group.w * group.h, "group pixels"), 1, 2 + C];
        for (let j = 0; j < counts.length; j++) {
          emit({
            ...original[row.start + j],
            count: counts[j],
            amount: integer(counts[j] + L, "group header charge"),
          });
        }
      }
      for (let i = rowIndex; i < rowIndex + group.h; i++) preserve(rows[i].start + 6, rows[i].end);
      rowIndex += group.h;
    }
    if (stepIndex < plan.steps.length) {
      requireSetup(plan.steps[stepIndex].tag === "T3", "unexpected remaining plan step");
      charge(plan.steps[stepIndex++]);
    }
    requireSetup(stepIndex === plan.steps.length && rowIndex === rows.length, "unconsumed plan");
    cursor = span.end;
  }
  preserve(cursor, original.length);
  requireSetup(
    totalVisits === integer(baseVisits + deltaVisits, "predicted total"),
    "event sum != independent delta prediction",
  );
  return { events, totalVisits, deltaVisits, groups, cutoffs };
}
