// Nonmutating observations of caller-declared supplied boxes, never grade decisions.
import { analyzeLocalNarratives } from "./local-narrative";

const VERSION = "TRACE-local-grade-order-receipt-1";
const PROFILE = "caller-declared-unrotated-bottom-left-1";
type Base = Awaited<ReturnType<typeof analyzeLocalNarratives>>;
type OrderContext = {
  parentDataDigest: string;
  narrativeContextDigest: string;
  layoutProfile: typeof PROFILE;
};
type Observation = {
  blockId: string;
  markerBlockId: string | null;
  state: "inversion-observed" | "inversion-not-observed" | "unassessed";
  code: string | null;
};
export type GradeOrderReceipt = {
  kind: "trace.local-grade-order-receipt-unverified";
  mappingVersion: typeof VERSION;
  identity: "unknown";
  sourceVerification: "unverified";
  geometryVerification: "unverified";
  baseMappingVersion: string;
  parentDataDigest: string;
  narrativeContextDigest: string;
  orderContextDigest: string;
  assumptions: string[];
  blocks: Observation[];
  issues: { code: string }[];
  coverage: {
    scope: "selected-narrative-blocks-only";
    selectedBlocks: number;
    assessedBlocks: number;
    inversionObserved: number;
    unassessedBlocks: number;
  };
  receiptDigest: string;
};
type Box = { page: number; x: number; y: number; width: number; height: number };
const obj = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
const exactKeys = (value: Record<string, unknown>, keys: string[]) => {
  const actual = Object.keys(value).sort();
  const expected = [...keys].sort();
  return actual.length === expected.length && actual.every((key, index) => key === expected[index]);
};
const contextError = (): never => {
  throw new Error("ORDER_CONTEXT_INVALID");
};

// The closed schema has exactly three string pairs and no nested values. A
// bounded flat-object scanner validates syntax and decoded duplicates before
// parsing can discard them; a generic JSON parser/tree walker is unnecessary.
function parseOrderContext(text: string): OrderContext {
  if (
    typeof text !== "string" ||
    text.length > 65536 ||
    !text.isWellFormed() ||
    new TextEncoder().encode(text).byteLength > 65536
  )
    contextError();
  let cursor = 0;
  const stringToken = /"(?:[^"\\\u0000-\u001f]|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4}))*"/y;
  const skip = () => {
    while (cursor < text.length && /[ \t\r\n]/u.test(text[cursor])) cursor++;
  };
  const punctuation = (expected: string) => {
    skip();
    if (text[cursor++] !== expected) contextError();
  };
  const string = (): string => {
    skip();
    stringToken.lastIndex = cursor;
    const token = stringToken.exec(text);
    if (!token) return contextError();
    cursor = stringToken.lastIndex;
    const value = JSON.parse(token[0]) as string;
    if (!value.isWellFormed()) contextError();
    return value;
  };
  const parsed: Record<string, string> = Object.create(null);
  const keys = ["parentDataDigest", "narrativeContextDigest", "layoutProfile"];
  punctuation("{");
  for (let i = 0; i < 3; i++) {
    if (i) punctuation(",");
    const key = string();
    if (!keys.includes(key) || Object.hasOwn(parsed, key)) contextError();
    punctuation(":");
    parsed[key] = string();
  }
  punctuation("}");
  skip();
  if (
    cursor !== text.length ||
    !/^[a-f0-9]{64}$/u.test(parsed.parentDataDigest) ||
    !/^[a-f0-9]{64}$/u.test(parsed.narrativeContextDigest) ||
    parsed.layoutProfile !== PROFILE
  )
    contextError();
  return {
    parentDataDigest: parsed.parentDataDigest,
    narrativeContextDigest: parsed.narrativeContextDigest,
    layoutProfile: PROFILE,
  };
}

function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, child) => {
    if (!obj(child)) return child;
    const ordered: Record<string, unknown> = Object.create(null);
    for (const key of Object.keys(child).sort()) ordered[key] = child[key];
    return ordered;
  });
}
async function digest(text: string): Promise<string> {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(bytes), (value) => value.toString(16).padStart(2, "0")).join("");
}
function boxOf(block: Record<string, unknown>): Box | null {
  const box = obj(block.bbox);
  if (
    !box ||
    !exactKeys(box, ["page", "x", "y", "width", "height"]) ||
    !Number.isSafeInteger(box.page) ||
    (box.page as number) <= 0 ||
    Object.values(box).some(
      (value) => typeof value !== "number" || !Number.isFinite(value) || value > 1e7,
    ) ||
    (box.x as number) < 0 ||
    (box.y as number) < 0 ||
    (box.width as number) <= 0 ||
    (box.height as number) <= 0 ||
    (box.x as number) + (box.width as number) > 1e7 ||
    (box.y as number) + (box.height as number) > 1e7
  )
    return null;
  return box as Box;
}

function observe(
  ledger: Base["ledger"][number],
  narratives: Base["narratives"],
  byId: Map<string, Record<string, unknown>>,
): Observation {
  const blockId = ledger.blockId;
  let markerBlockId: string | null = null;
  const unassessed = (code: string): Observation => ({
    blockId,
    markerBlockId,
    state: "unassessed",
    code,
  });
  if (!("cells" in ledger)) return unassessed("BASE_NOT_MAPPED");
  const indices = new Set<number>();
  for (const cell of ledger.cells)
    for (const range of cell.ranges) {
      const index = range.narrativeIndex;
      if (index === null) continue;
      if (
        !Number.isSafeInteger(index) ||
        index < 0 ||
        index >= narratives.length ||
        cell.input.blockId !== blockId
      )
        return unassessed("BASE_NOT_MAPPED");
      indices.add(index);
    }
  const block = byId.get(blockId);
  if (!indices.size || !block) return unassessed("BASE_NOT_MAPPED");
  let markerId: string | null = null;
  let gradeValue: number | null = null;
  for (const index of indices) {
    const grade = narratives[index].grade;
    const ref = obj(grade.inputs[0]);
    if (
      grade.state !== "value" ||
      !Number.isSafeInteger(grade.value) ||
      ![1, 2, 3].includes(grade.value as number) ||
      grade.inputs.length !== 1 ||
      !ref ||
      !exactKeys(ref, ["blockId"]) ||
      typeof ref.blockId !== "string" ||
      !/^p[1-9]\d*-b(?:0|[1-9]\d*)$/u.test(ref.blockId) ||
      (markerId !== null && markerId !== ref.blockId) ||
      (gradeValue !== null && gradeValue !== grade.value)
    )
      return unassessed("MARKER_UNRESOLVED");
    markerId = ref.blockId;
    gradeValue = grade.value as number;
  }
  const marker = markerId === null ? undefined : byId.get(markerId);
  if (
    !marker ||
    !["heading", "paragraph", "list"].includes(marker.type as string) ||
    typeof marker.text !== "string" ||
    marker.text.normalize("NFC").trim() !== `[${gradeValue}학년]`
  )
    return unassessed("MARKER_UNRESOLVED");
  markerBlockId = markerId;
  if (
    marker.type === "list" ||
    [marker, block].some(
      (value) => Object.hasOwn(value, "items") || Object.hasOwn(value, "children"),
    )
  )
    return unassessed("NESTED_UNSUPPORTED");
  const markerBox = boxOf(marker),
    bodyBox = boxOf(block);
  if (!markerBox || !bodyBox) return unassessed("BBOX_INVALID");
  if (markerBox.page !== marker.pageNumber || bodyBox.page !== block.pageNumber)
    return unassessed("BBOX_PAGE_MISMATCH");
  if (marker.pageNumber !== block.pageNumber) return unassessed("PAGE_DIFFERENT");
  if (
    Math.min(markerBox.x + markerBox.width, bodyBox.x + bodyBox.width) <=
    Math.max(markerBox.x, bodyBox.x)
  )
    return unassessed("HORIZONTAL_NOT_OVERLAPPING");
  const markerTop = markerBox.y + markerBox.height,
    bodyTop = bodyBox.y + bodyBox.height;
  if (bodyBox.y === markerTop || bodyTop === markerBox.y) return unassessed("BOX_TOUCH");
  if (bodyBox.y > markerTop)
    return {
      blockId,
      markerBlockId,
      state: "inversion-observed",
      code: "GRADE_ORDER_INVERSION_OBSERVED",
    };
  if (bodyTop < markerBox.y)
    return { blockId, markerBlockId, state: "inversion-not-observed", code: null };
  return unassessed("VERTICAL_OVERLAP");
}

export async function analyzeLocalGradeOrderReceipt(
  dataJson: string,
  narrativeContextJson: string,
  orderContextJson: string,
): Promise<GradeOrderReceipt> {
  // Preserve base-first failures and all base results. Geometry cannot change them.
  const base = await analyzeLocalNarratives(dataJson, narrativeContextJson);
  const context = parseOrderContext(orderContextJson);
  const material: Omit<GradeOrderReceipt, "receiptDigest"> = {
    kind: "trace.local-grade-order-receipt-unverified",
    mappingVersion: VERSION,
    identity: "unknown",
    sourceVerification: "unverified",
    geometryVerification: "unverified",
    baseMappingVersion: base.mappingVersion,
    parentDataDigest: base.parentDataDigest,
    narrativeContextDigest: base.contextDigest,
    orderContextDigest: await digest("trace.grade-order.context.v1\n" + canonical(context)),
    assumptions: [
      "caller-declared-unrotated-bottom-left-user-space",
      "supplied-box-not-whole-content",
    ],
    blocks: [],
    issues: [],
    coverage: {
      scope: "selected-narrative-blocks-only",
      selectedBlocks: base.ledger.length,
      assessedBlocks: 0,
      inversionObserved: 0,
      unassessedBlocks: base.ledger.length,
    },
  };
  if (
    context.parentDataDigest !== base.parentDataDigest ||
    context.narrativeContextDigest !== base.contextDigest
  ) {
    material.issues.push({ code: "RECEIPT_BINDING_MISMATCH" });
  } else {
    // The original data already passed the base's full JSON budgets and guards.
    const data = JSON.parse(dataJson) as { blocks: Record<string, unknown>[] };
    const byId = new Map(
      data.blocks.map((block, index) => [`p${block.pageNumber}-b${index}`, block]),
    );
    const codes = new Set<string>();
    for (const ledger of base.ledger) {
      const observation = observe(ledger, base.narratives, byId);
      material.blocks.push(observation);
      if (observation.code !== null && !codes.has(observation.code)) {
        codes.add(observation.code);
        material.issues.push({ code: observation.code });
      }
      if (observation.state !== "unassessed") {
        material.coverage.assessedBlocks++;
        material.coverage.unassessedBlocks--;
      }
      if (observation.state === "inversion-observed") material.coverage.inversionObserved++;
    }
  }
  return {
    ...material,
    receiptDigest: await digest("trace.grade-order.receipt.v1\n" + canonical(material)),
  };
}
