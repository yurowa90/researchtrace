// Pure local unverified continuation candidates. No I/O or operational references.
import { analyzeLocalNarratives } from "./local-narrative";
import { analyzeLocalJointNarratives } from "./local-joint-narratives";
// Version-1 isolated copies of bounded primitive JSON, duplicate-key and digest helpers.
// Keep the frozen narrative module private; future common helpers require separate review.
const BYTE_LIMIT = 4 * 1024 * 1024;
function fail(code: string): never {
  throw new Error(code);
}
const norm = (s: string) => s.normalize("NFC").replace(/\s/gu, "");
const obj = (v: unknown): Record<string, unknown> | null =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
// Token budgets precede JSON.parse, including decoded string length and surrogate checks.
function boundedJson(text: string, bytes = BYTE_LIMIT): unknown {
  if (typeof text !== "string") throw new TypeError("INPUT_STRING");
  if (
    text.length > bytes ||
    !text.isWellFormed() ||
    new TextEncoder().encode(text).byteLength > bytes
  )
    fail("ROOT_LIMIT_EXCEEDED");
  let nodes = 0;
  const stack: string[] = [];
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (/[ \t\r\n]/u.test(c) || c === "," || c === ":") continue;
    if (c === "{" || c === "[") {
      stack.push(c === "{" ? "}" : "]");
      if (stack.length > 32 || ++nodes > 200000) fail("ROOT_LIMIT_EXCEEDED");
      continue;
    }
    if (c === "}" || c === "]") {
      if (stack.pop() !== c) fail("JSON_INVALID");
      continue;
    }
    if (++nodes > 200000) fail("ROOT_LIMIT_EXCEEDED");
    if (c === '"') {
      let length = 0,
        high = false,
        closed = false;
      for (i++; i < text.length; i++) {
        if (text[i] === '"') {
          if (high) fail("UNICODE_INVALID");
          closed = true;
          break;
        }
        let code = text.charCodeAt(i);
        if (text[i] === "\\") {
          i++;
          const escape = text[i];
          if (escape === "u") {
            const h = text.slice(i + 1, i + 5);
            if (!/^[a-fA-F0-9]{4}$/u.test(h)) fail("JSON_INVALID");
            code = Number.parseInt(h, 16);
            i += 4;
          } else {
            if (!escape || !'"\\/bfnrt'.includes(escape)) fail("JSON_INVALID");
            code = 0; // These escapes cannot be surrogates.
          }
        } else if (code < 32) fail("JSON_INVALID");
        if (code >= 0xd800 && code <= 0xdbff) {
          if (high) fail("UNICODE_INVALID");
          high = true;
        } else if (code >= 0xdc00 && code <= 0xdfff) {
          if (!high) fail("UNICODE_INVALID");
          high = false;
        } else {
          if (high) fail("UNICODE_INVALID");
          high = false;
        }
        if (++length > 100000) fail("ROOT_LIMIT_EXCEEDED");
      }
      if (!closed) fail("JSON_INVALID");
    } else {
      const start = i;
      while (i < text.length && !/[\s,\]}:]/u.test(text[i])) i++;
      const token = text.slice(start, i);
      i--;
      if (!/^(?:true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?)$/u.test(token))
        fail("JSON_INVALID");
    }
  }
  if (stack.length) fail("JSON_INVALID");
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    fail("JSON_INVALID");
  }
  const todo: unknown[] = [parsed];
  while (todo.length) {
    const v = todo.pop();
    if (
      typeof v === "string" &&
      (!v.isWellFormed() || v.length > 100000 || v.normalize("NFC").length > 100000)
    )
      fail("ROOT_LIMIT_EXCEEDED");
    if (typeof v === "number" && !Number.isFinite(v)) fail("JSON_INVALID");
    if (Array.isArray(v)) {
      for (const child of v) todo.push(child);
    } else if (obj(v))
      for (const [key, child] of Object.entries(v as Record<string, unknown>)) {
        if (["__proto__", "constructor", "prototype"].includes(key)) fail("INPUT_INVALID");
        todo.push(key, child);
      }
  }
  return parsed;
}
function canonical(value: unknown) {
  return JSON.stringify(value, (_key, child) => {
    if (!obj(child)) return child;
    const ordered: Record<string, unknown> = Object.create(null);
    for (const key of Object.keys(child).sort()) ordered[key] = child[key];
    return ordered;
  });
}
async function digest(text: string) {
  const raw = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(raw))
    .map((n) => n.toString(16).padStart(2, "0"))
    .join("");
}
function uniqueKeys(text: string) {
  const stack: (Set<string> | null)[] = [];
  for (let i = 0; i < text.length; i++) {
    if (text[i] === "{") stack.push(new Set());
    else if (text[i] === "[") stack.push(null);
    else if (text[i] === "}" || text[i] === "]") stack.pop();
    else if (text[i] === '"') {
      const start = i++;
      for (; i < text.length; i++) {
        if (text[i] === "\\") i++;
        else if (text[i] === '"') break;
      }
      let next = i + 1;
      while (/[ \t\r\n]/u.test(text[next] ?? "") && next < text.length) next++;
      if (text[next] === ":") {
        const key = JSON.parse(text.slice(start, i + 1)) as string;
        const keys = stack.at(-1);
        if (!keys || keys.has(key)) fail("CONTEXT_DUPLICATE_KEY");
        keys.add(key);
      }
    }
  }
}
type Input = { blockId: string; row: number; col: number; start: number; end: number };
type Edge = { from: Input; to: Input };
const VERSION = "TRACE-local-narrative-links-1";
const key = (r: Input) => JSON.stringify([r.blockId, r.row, r.col, r.start, r.end]);
const exactKeys = (v: Record<string, unknown>, keys: string[]) =>
  Object.keys(v).sort().join(",") === keys.sort().join(",");
type Box = { page: number; x: number; y: number; width: number; height: number };
function frameBox(block: Record<string, unknown>): Box | null {
  const b = obj(block.bbox);
  if (
    !b ||
    !exactKeys(b, ["page", "x", "y", "width", "height"]) ||
    b.page !== block.pageNumber ||
    !["page", "x", "y", "width", "height"].every(
      (k) => typeof b[k] === "number" && Number.isFinite(b[k]),
    ) ||
    (b.x as number) < 0 ||
    (b.y as number) < 0 ||
    (b.width as number) <= 0 ||
    (b.height as number) <= 0 ||
    Object.values(b).some((v) => (v as number) > 10000000) ||
    (b.x as number) + (b.width as number) > 10000000 ||
    (b.y as number) + (b.height as number) > 10000000
  )
    return null;
  return b as Box;
}
function frameShape(block: Record<string, unknown>): boolean {
  if (block.type === "paragraph") {
    if (typeof block.text !== "string" || block.text.length > 12) return false;
    const s = block.text.replace(/^[ \t]+|[ \t]+$/gu, "");
    if (s === "/") return true;
    const parts = s.split("/");
    return (
      parts.length <= 2 && parts.every((p) => /^[1-9][0-9]{0,2}$/u.test(p) && Number(p) <= 300)
    );
  }
  if (block.type !== "table") return false;
  const t = obj(block.table);
  if (
    !t ||
    t.rows !== 1 ||
    ![3, 6].includes(t.cols as number) ||
    !Array.isArray(t.cells) ||
    t.cells.length !== 1 ||
    !Array.isArray(t.cells[0]) ||
    t.cells[0].length !== t.cols
  )
    return false;
  let total = 0;
  for (const value of t.cells[0]) {
    const c = obj(value);
    if (
      !c ||
      !exactKeys(c, ["text", "rowSpan", "colSpan"]) ||
      typeof c.text !== "string" ||
      c.rowSpan !== 1 ||
      c.colSpan !== 1 ||
      c.text.length > 64
    )
      return false;
    total += c.text.length;
  }
  return total <= 256;
}
export function analyzeLocalNarrativeLinks(
  dataJson: string,
  narrativeContextJson: string,
  linkContextJson: string,
) {
  return analyzeLinkEngine(dataJson, narrativeContextJson, linkContextJson, "base");
}
export function analyzeLocalNarrativeFrameLinks(
  dataJson: string,
  narrativeContextJson: string,
  linkContextJson: string,
) {
  return analyzeLinkEngine(dataJson, narrativeContextJson, linkContextJson, "frame");
}
export function analyzeLocalJointNarrativeFrameLinks(
  dataJson: string,
  narrativeContextJson: string,
  jointContextJson: string,
  linkContextJson: string,
) {
  return analyzeLinkEngine(
    dataJson,
    narrativeContextJson,
    linkContextJson,
    "joint-frame",
    jointContextJson,
  );
}

async function analyzeLinkEngine(
  dataJson: string,
  narrativeContextJson: string,
  linkContextJson: string,
  mode: "base" | "frame" | "joint-frame",
  jointContextJson?: string,
) {
  const frames = mode !== "base",
    jointMode = mode === "joint-frame";
  const version = jointMode
    ? "TRACE-local-joint-narrative-frame-links-1"
    : frames
      ? "TRACE-local-narrative-frame-links-1"
      : VERSION;
  const context = obj(boundedJson(linkContextJson, 65536));
  uniqueKeys(linkContextJson);
  if (
    !context ||
    !exactKeys(context, [
      "parentDataDigest",
      "narrativeContextDigest",
      "links",
      ...(jointMode ? ["jointDigest"] : []),
      ...(frames && Object.hasOwn(context, "pageFrameHints") ? ["pageFrameHints"] : []),
    ]) ||
    !Array.isArray(context.links)
  )
    fail("LINK_CONTEXT_INVALID");
  for (const name of [
    "parentDataDigest",
    "narrativeContextDigest",
    ...(jointMode ? ["jointDigest"] : []),
  ])
    if (typeof context[name] !== "string" || !/^[a-f0-9]{64}$/u.test(context[name] as string))
      fail("LINK_CONTEXT_INVALID");
  if (context.links.length > 128) fail("LINK_LIMIT_EXCEEDED");
  for (const value of context.links) {
    const edge = obj(value);
    if (!edge || !exactKeys(edge, ["from", "to"])) fail("LINK_CONTEXT_INVALID");
    for (const name of ["from", "to"]) {
      const r = obj(edge[name]);
      if (
        !r ||
        !exactKeys(r, ["blockId", "row", "col", "start", "end"]) ||
        typeof r.blockId !== "string" ||
        !/^p[1-9]\d*-b(?:0|[1-9]\d*)$/u.test(r.blockId) ||
        r.row !== 1 ||
        r.col !== 0 ||
        !Number.isSafeInteger(r.start) ||
        !Number.isSafeInteger(r.end) ||
        (r.start as number) < 0 ||
        (r.end as number) <= (r.start as number)
      )
        fail("LINK_CONTEXT_INVALID");
    }
  }
  if (frames) {
    if (context.pageFrameHints === undefined) context.pageFrameHints = [];
    if (!Array.isArray(context.pageFrameHints) || context.pageFrameHints.length > 256)
      fail("FRAME_CONTEXT_INVALID");
    for (const value of context.pageFrameHints) {
      const h = obj(value);
      if (
        !h ||
        !exactKeys(h, ["blockId", "profile"]) ||
        typeof h.blockId !== "string" ||
        !/^p[1-9]\d*-b(?:0|[1-9]\d*)$/u.test(h.blockId) ||
        h.profile !== "kordoc-bottom-left-footer-1"
      )
        fail("FRAME_CONTEXT_INVALID");
    }
  }
  const frameHints = frames
    ? (context.pageFrameHints as { blockId: string; profile: string }[])
    : [];
  const links = context.links as Edge[];
  const base = await analyzeLocalNarratives(dataJson, narrativeContextJson);
  // Preserve base-before-joint exceptions and pass the original strings unchanged.
  const joint = jointMode
    ? await analyzeLocalJointNarratives(dataJson, narrativeContextJson, jointContextJson as string)
    : null;
  const linkContextDigest = await digest(
    (jointMode
      ? "trace.narrative.joint.frame.links.context.v1\n"
      : frames
        ? "trace.narrative.frame.links.context.v1\n"
        : "trace.narrative.links.context.v1\n") +
      canonical({
        mappingVersion: version,
        baseMappingVersion: base.mappingVersion,
        baseCatalogueVersion: base.catalogueVersion,
        ...(joint
          ? { jointMappingVersion: joint.mappingVersion, jointDigest: joint.jointDigest }
          : {}),
        context,
      }),
  );
  type RootAttribution =
    | { kind: "single"; narrativeIndex: number }
    | { kind: "joint"; narrativeIndex: number; jointIndex: number };
  type Chain = {
    root: Input;
    members: Input[];
    association: { rule: string; verification: string };
    rootAttribution?: RootAttribution;
    segments: { text: string; input: Input }[];
  };
  const out = {
    kind: jointMode
      ? "trace.local-joint-narrative-frame-links-unverified"
      : frames
        ? "trace.local-narrative-frame-links-unverified"
        : "trace.local-narrative-links-unverified",
    ...(frames ? { skippedInputs: [] as { blockId: string }[] } : {}),
    mappingVersion: version,
    identity: "unknown",
    sourceVerification: "unverified",
    parentDataDigest: base.parentDataDigest,
    narrativeContextDigest: base.contextDigest,
    ...(joint
      ? {
          jointMappingVersion: joint.mappingVersion,
          jointDigest: joint.jointDigest,
          jointContextDigest: joint.jointContextDigest,
        }
      : {}),
    linkContextDigest,
    chains: [] as Chain[],
    issues: [] as { code: string; linkIndex?: number }[],
    coverage: {
      scope: jointMode
        ? "requested-joint-aware-narrative-links-only"
        : "requested-narrative-links-only",
      state: "partial" as "complete" | "partial",
      requestedLinks: links.length,
      acceptedLinks: 0,
      rejectedLinks: links.length,
    },
  };
  const reject = (code: string, linkIndex?: number) => {
    out.chains = [];
    if (frames) out.skippedInputs = [];
    out.issues = [{ code, ...(linkIndex === undefined ? {} : { linkIndex }) }];
    return out;
  };
  if (
    context.parentDataDigest !== base.parentDataDigest ||
    context.narrativeContextDigest !== base.contextDigest
  )
    return reject("LINK_BINDING_MISMATCH");
  if (base.issues.some((i) => i.code === "HINTS_STALE")) return reject("LINK_BASE_STALE");
  if (joint) {
    if (
      joint.parentDataDigest !== base.parentDataDigest ||
      joint.contextDigest !== base.contextDigest ||
      joint.baseMappingVersion !== base.mappingVersion ||
      joint.catalogueVersion !== base.catalogueVersion
    )
      return reject("LINK_JOINT_BASE_MISMATCH");
    if (context.jointDigest !== joint.jointDigest) return reject("LINK_JOINT_DIGEST_MISMATCH");
    if (joint.issues.some((i) => i.narrativeIndex === null)) return reject("LINK_JOINT_INVALID");
  }
  if (!links.length) return reject("LINK_INPUT_NOT_FOUND");
  // These strings already passed the frozen analyzer's full budgets and strict context checks.
  const data = JSON.parse(dataJson) as { blocks: Record<string, unknown>[] };
  const narrativeContext = JSON.parse(narrativeContextJson) as {
    anchorHints: Input[];
    courseContext?: { tableKinds: Record<string, unknown> };
  };
  const scopes = new Map<string, { section: number; grade: number | null }>();
  const indices = new Map<string, number>();
  let section = 0,
    active = false,
    grade: number | null = null;
  for (const [index, b] of data.blocks.entries()) {
    const id = `p${b.pageNumber}-b${index}`;
    indices.set(id, index);
    const title =
      ["heading", "paragraph", "list"].includes(b.type as string) && typeof b.text === "string"
        ? b.text.normalize("NFC").trim()
        : "";
    if (["7. 교과학습발달상황", "7.교과학습발달상황"].includes(title)) {
      active = true;
      section++;
      grade = null;
    } else if (/^[0-9０-９]+\.(?![0-9０-９])/u.test(title)) {
      active = false;
      grade = null;
    } else if (active && /^\[[123]학년\]$/u.test(title)) grade = Number(title[1]);
    else if (
      b.type === "heading" &&
      !["<체육예술>", "<체육예술/과학탐구실험>", "<진로선택과목>", "<교양>", "<교양교과>"].includes(
        norm(title),
      )
    ) {
      active = false;
      grade = null;
    }
    scopes.set(id, { section: active ? section : 0, grade });
  }
  const frameIds = new Set<string>(),
    usedFrames = new Set<string>();
  const forbiddenFrames = new Set([
    ...base.ledger.map((l) => l.blockId),
    ...Object.keys(narrativeContext.courseContext?.tableKinds ?? {}),
  ]);
  for (const h of frameHints) {
    if (frameIds.has(h.blockId) || !indices.has(h.blockId) || forbiddenFrames.has(h.blockId))
      return reject("FRAME_HINT_INVALID");
    frameIds.add(h.blockId);
  }
  type Node = {
    input: Input;
    text: string;
    root: boolean;
    rootAttribution?: RootAttribution;
    follower: boolean;
    forward: boolean;
    backward: boolean;
    index: number;
  };
  const endpointSet = new Set(links.flatMap((e) => [key(e.from), key(e.to)]));
  const ledgerMap = new Map(base.ledger.map((l) => [l.blockId, l]));
  const cellMap = new Map(
    base.ledger.flatMap((l) =>
      "cells" in l
        ? l.cells.map(
            (cell) =>
              [
                JSON.stringify([l.blockId, cell.input.row, cell.input.col]),
                {
                  cell,
                  anchorStarts: new Set(
                    cell.ranges.filter((r) => r.kind === "anchor").map((r) => r.start),
                  ),
                },
              ] as const,
          )
        : [],
    ),
  );
  const requestedHintsMap = new Map<string, Input[]>();
  for (const hint of narrativeContext.anchorHints) {
    const requested = requestedHintsMap.get(hint.blockId) ?? [];
    requested.push(hint);
    requestedHintsMap.set(hint.blockId, requested);
  }
  const cancelledBlocks = new Set<string>();
  for (const issue of base.issues) {
    if (issue.code !== "HINT_REJECTED" || issue.hintIndex === undefined) continue;
    const hint = narrativeContext.anchorHints[issue.hintIndex];
    if (hint) cancelledBlocks.add(hint.blockId);
  }
  // Catalogue exclusions stay inside the joint analyzer; they grant no frame passage.
  const jointRoots = new Map(
    joint?.joints.map((j, jointIndex) => [
      JSON.stringify([j.narrativeIndex, key(j.segment.input as Input)]),
      { jointIndex, text: j.segment.text },
    ]) ?? [],
  );
  const nodes = new Map<string, Node>();
  for (const [narrativeIndex, n] of base.narratives.entries())
    for (const segment of n.segments) {
      const r = segment.input as Input;
      const endpointKey = key(r);
      if (!endpointSet.has(endpointKey)) continue;
      if (n.kind !== "subject" || n.bodyState !== "value" || n.grade.state !== "value") continue;
      const ledger = ledgerMap.get(r.blockId);
      if (!ledger || !("cells" in ledger)) continue;
      const indexedCell = cellMap.get(JSON.stringify([r.blockId, r.row, r.col]));
      if (!indexedCell) continue;
      const { cell, anchorStarts } = indexedCell;
      const requested = requestedHintsMap.get(r.blockId) ?? [];
      const cancelled = cancelledBlocks.has(r.blockId);
      const prefix = anchorStarts.has(r.end);
      const singleRoot =
        n.subject.state === "value" && n.association.rule === "caller-offset-anchor";
      const jointRoot = jointRoots.get(JSON.stringify([narrativeIndex, endpointKey]));
      const rootAttribution: RootAttribution | undefined = singleRoot
        ? { kind: "single", narrativeIndex }
        : jointRoot && jointRoot.text === segment.text
          ? { kind: "joint", narrativeIndex, jointIndex: jointRoot.jointIndex }
          : undefined;
      // Both accepted and deferred compound anchors use caller-offset-anchor;
      // only unresolved fragments (including a separate prefix) may follow.
      const follower =
        n.association.rule === "unresolved" &&
        n.subject.state === "ambiguous" &&
        !cancelled &&
        (requested.length === 0 || prefix);
      nodes.set(endpointKey, {
        input: r,
        text: segment.text,
        root: singleRoot || rootAttribution?.kind === "joint",
        ...(jointMode ? { rootAttribution } : {}),
        follower,
        forward:
          r.end === cell.length && cell.ranges.every((x) => x.start < r.end || x.kind === "empty"),
        backward: r.start === 0 && cell.ranges.every((x) => x.end > r.start || x.kind === "empty"),
        index: indices.get(r.blockId)!,
      });
    }
  const outgoing = new Map<string, { to: string; index: number }>(),
    incoming = new Map<string, { from: string; index: number }>();
  for (const [index, e] of links.entries()) {
    const fromKey = key(e.from),
      toKey = key(e.to),
      from = nodes.get(fromKey),
      to = nodes.get(toKey);
    if (outgoing.has(fromKey) || incoming.has(toKey)) return reject("LINK_DEGREE_CONFLICT", index);
    if (!from || !to || from.index >= to.index || !from.forward || !to.backward || !to.follower)
      return reject("LINK_ENDPOINT_UNSUPPORTED", index);
    const fs = scopes.get(e.from.blockId)!,
      ts = scopes.get(e.to.blockId)!;
    if (!fs.section || fs.section !== ts.section || fs.grade !== ts.grade)
      return reject("LINK_SCOPE_BOUNDARY", index);
    const page = Number(data.blocks[from.index].pageNumber),
      targetPage = Number(data.blocks[to.index].pageNumber);
    if (targetPage - page < 0 || targetPage - page > 1) return reject("LINK_PAGE_BOUNDARY", index);
    let previousPage = page;
    const edgeFrames: { id: string; box: Box }[] = [];
    for (let i = from.index + 1; i < to.index; i++) {
      const b = data.blocks[i],
        p = Number(b.pageNumber);
      if (p < previousPage || p > targetPage) return reject("LINK_PAGE_BOUNDARY", index);
      previousPage = p;
      const allowed =
        (b.type === "paragraph" &&
          (b.text === "" ||
            (typeof b.text === "string" &&
              (b.text.normalize("NFC").trim() === `[${fs.grade}학년]` ||
                ["과목/세부능력및특기사항", "과목세부능력및특기사항"].includes(norm(b.text)))))) ||
        (b.type === "list" &&
          (b.items === undefined || (Array.isArray(b.items) && b.items.length === 0)) &&
          (b.text === undefined || b.text === ""));
      if (!allowed) {
        const id = `p${b.pageNumber}-b${i}`,
          scope = scopes.get(id)!;
        if (!frames || !frameIds.has(id)) return reject("LINK_INTERVENING_CONTENT", index);
        const box = frameBox(b);
        if (
          targetPage !== page + 1 ||
          Number(b.pageNumber) !== page ||
          scope.section !== fs.section ||
          scope.grade !== fs.grade ||
          !box ||
          box.y + box.height > 80 ||
          !frameShape(b)
        )
          return reject("FRAME_UNSUPPORTED", index);
        edgeFrames.push({ id, box });
      }
    }
    if (previousPage > targetPage) return reject("LINK_PAGE_BOUNDARY", index);
    if (edgeFrames.length) {
      const sourceBox = frameBox(data.blocks[from.index]),
        targetBox = frameBox(data.blocks[to.index]);
      if (!sourceBox || !targetBox) return reject("FRAME_BODY_BBOX_INVALID", index);
      for (const frame of edgeFrames) {
        if (sourceBox.y < frame.box.y + frame.box.height)
          return reject("FRAME_BODY_OVERLAP", index);
        usedFrames.add(frame.id);
      }
    }
    outgoing.set(fromKey, { to: toKey, index });
    incoming.set(toKey, { from: fromKey, index });
  }
  const heads = [...outgoing.keys()]
    .filter((k) => !incoming.has(k))
    .sort((a, b) => nodes.get(a)!.index - nodes.get(b)!.index);
  const visited = new Set<string>();
  for (const head of heads) {
    const members: Node[] = [];
    let current = head;
    let minIndex = Infinity;
    while (true) {
      if (visited.has(current)) return reject("LINK_GRAPH_INVALID", minIndex);
      visited.add(current);
      members.push(nodes.get(current)!);
      if (members.length > 32) fail("LINK_CHAIN_LIMIT_EXCEEDED");
      const next = outgoing.get(current);
      if (!next) break;
      minIndex = Math.min(minIndex, next.index);
      current = next.to;
    }
    if (!members[0].root) return reject("LINK_ROOT_MISSING", minIndex);
    out.chains.push({
      root: members[0].input,
      members: members.map((n) => n.input),
      association: { rule: "caller-location-continuation", verification: "unverified" },
      ...(jointMode ? { rootAttribution: members[0].rootAttribution } : {}),
      segments: members.map((n) => ({ text: n.text, input: n.input })),
    });
  }
  if (visited.size !== endpointSet.size) {
    out.chains = [];
    return reject("LINK_GRAPH_INVALID", 0);
  }
  if (frameIds.size !== usedFrames.size) return reject("FRAME_HINT_UNUSED");
  if (frames)
    out.skippedInputs = [...usedFrames]
      .sort((a, b) => indices.get(a)! - indices.get(b)!)
      .map((blockId) => ({ blockId }));
  out.coverage.state = "complete";
  out.coverage.acceptedLinks = links.length;
  out.coverage.rejectedLinks = 0;
  return out;
}
