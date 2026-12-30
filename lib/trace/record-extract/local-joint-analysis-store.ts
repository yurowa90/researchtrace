// Five-context, component-lifetime drafts. No operational or persistent storage.
import {
  createLocalDraftStore,
  materializeLocalAnalysisInput,
  type LocalCandidate,
  type LocalScope,
} from "./local-candidate";
import { analyzeLocalSemantic } from "./local-semantic";
import { analyzeLocalAttendance } from "./local-attendance";
import { analyzeLocalNarratives } from "./local-narrative";
import { analyzeLocalJointNarratives } from "./local-joint-narratives";
import {
  analyzeLocalNarrativeFrameLinks,
  analyzeLocalJointNarrativeFrameLinks,
} from "./local-narrative-links";

export type LocalJointAnalysisContexts = {
  grade: string | null;
  attendance: string | null;
  narrative: string | null;
  narrativeJoint: string | null;
  narrativeLinks: string | null;
};
export type LocalJointAnalysisSavedDraft = {
  revision: number;
  candidate: LocalCandidate;
  contexts: LocalJointAnalysisContexts;
};
export type LocalSourceRecordMarker = {
  narrativeIndex: number;
  input: { blockId: string; row: number; col: number; start: number; end: number };
  state: "source-states-no-record";
  verification: "unverified";
};
type NarrativeResult = Awaited<ReturnType<typeof analyzeLocalNarratives>>;
export type LocalJointAnalysisResult = {
  grade: Awaited<ReturnType<typeof analyzeLocalSemantic>> | null;
  attendance: Awaited<ReturnType<typeof analyzeLocalAttendance>> | null;
  narrative: NarrativeResult | null;
  narrativeJoint: Awaited<ReturnType<typeof analyzeLocalJointNarratives>> | null;
  narrativeLinks:
    | Awaited<ReturnType<typeof analyzeLocalNarrativeFrameLinks>>
    | Awaited<ReturnType<typeof analyzeLocalJointNarrativeFrameLinks>>
    | null;
  sourceRecordMarkers: LocalSourceRecordMarker[];
};

const fail = (code: string): never => {
  throw new Error("LOCAL_ANALYSIS_" + code);
};

function scopeSnapshot(scope: LocalScope): LocalScope {
  if (!scope || typeof scope !== "object") fail("SCOPE");
  const result = {} as LocalScope;
  for (const name of ["viewerId", "studentId"] as const) {
    const descriptor = Object.getOwnPropertyDescriptor(scope, name);
    if (!descriptor || !("value" in descriptor)) fail("SCOPE");
    const value: unknown = descriptor!.value;
    if (typeof value !== "string" || value.length === 0 || value.length > 200) fail("SCOPE");
    result[name] = value as string;
  }
  return result;
}

function contextSnapshot(contexts: LocalJointAnalysisContexts): LocalJointAnalysisContexts {
  const names = ["grade", "attendance", "narrative", "narrativeJoint", "narrativeLinks"] as const;
  if (
    !contexts ||
    typeof contexts !== "object" ||
    Array.isArray(contexts) ||
    ![Object.prototype, null].includes(Object.getPrototypeOf(contexts)) ||
    Reflect.ownKeys(contexts).length !== names.length
  )
    fail("CONTEXT");
  const result = {} as LocalJointAnalysisContexts;
  for (const name of names) {
    const descriptor = Object.getOwnPropertyDescriptor(contexts, name);
    if (!descriptor || !descriptor.enumerable || !("value" in descriptor)) fail("CONTEXT");
    const value = descriptor!.value;
    if (
      value !== null &&
      (typeof value !== "string" || new TextEncoder().encode(value).byteLength > 65536)
    )
      fail("CONTEXT");
    result[name] = value;
  }
  if (
    result.narrative === null &&
    (result.narrativeJoint !== null || result.narrativeLinks !== null)
  )
    fail("CONTEXT");
  return result;
}

function sourceRecordMarkers(
  data: string,
  context: string | null,
  base: NarrativeResult | null,
): LocalSourceRecordMarker[] {
  if (!base || context === null || base.issues.some((i) => i.code === "HINTS_STALE")) return [];
  // Both JSON strings have already passed the existing materializer/parser guards.
  const parsed = JSON.parse(data) as {
    blocks: { pageNumber: number; type: string; table?: { cells: { text: string }[][] } }[];
  };
  const hints = (JSON.parse(context) as { anchorHints: { blockId: string }[] }).anchorHints;
  const rejected = new Set<string>();
  for (const issue of base.issues) {
    if (issue.code === "HINT_REJECTED" && issue.hintIndex !== undefined) {
      const hint = hints[issue.hintIndex];
      if (hint) rejected.add(hint.blockId);
    }
  }
  const byId = new Map(parsed.blocks.map((b, i) => [`p${b.pageNumber}-b${i}`, b]));
  const ledger = new Map(base.ledger.map((l) => [l.blockId, l]));
  const seen = new Set<string>();
  const result: LocalSourceRecordMarker[] = [];
  for (const [narrativeIndex, entry] of base.narratives.entries()) {
    if (!["subject", "individual"].includes(entry.kind) || entry.segments.length !== 1) continue;
    const { input } = entry.segments[0];
    const block = byId.get(input.blockId),
      mapped = ledger.get(input.blockId);
    if (
      rejected.has(input.blockId) ||
      !mapped ||
      !("cells" in mapped) ||
      block?.type !== "table" ||
      input.row !== 1 ||
      input.col !== 0 ||
      input.start !== 0
    )
      continue;
    const raw = block.table?.cells[input.row]?.[input.col]?.text;
    if (raw !== "해당 사항 없음" || input.end !== raw.length) continue;
    if (
      !mapped.cells.some(
        (cell) =>
          cell.input.row === input.row &&
          cell.input.col === input.col &&
          cell.ranges.some(
            (r) =>
              r.kind === "body" &&
              r.narrativeIndex === narrativeIndex &&
              r.start === input.start &&
              r.end === input.end,
          ),
      )
    )
      continue;
    const position = {
      blockId: input.blockId,
      row: input.row,
      col: input.col,
      start: input.start,
      end: input.end,
    };
    const key = JSON.stringify(position);
    if (seen.has(key)) continue;
    seen.add(key);
    result.push({
      narrativeIndex,
      input: position,
      state: "source-states-no-record",
      verification: "unverified",
    });
  }
  return result;
}

async function analyzeCaptured(
  candidate: LocalCandidate,
  scope: LocalScope,
  contexts: LocalJointAnalysisContexts,
): Promise<LocalJointAnalysisResult> {
  // The existing minted/check path captures the candidate synchronously before its await.
  const data = await materializeLocalAnalysisInput(candidate, scope);
  const grade = contexts.grade === null ? null : await analyzeLocalSemantic(data, contexts.grade);
  const attendance =
    contexts.attendance === null ? null : await analyzeLocalAttendance(data, contexts.attendance);
  const narrative =
    contexts.narrative === null ? null : await analyzeLocalNarratives(data, contexts.narrative);
  const narrativeJoint =
    contexts.narrativeJoint === null
      ? null
      : await analyzeLocalJointNarratives(data, contexts.narrative!, contexts.narrativeJoint);
  const narrativeLinks =
    contexts.narrativeLinks === null
      ? null
      : contexts.narrativeJoint === null
        ? await analyzeLocalNarrativeFrameLinks(data, contexts.narrative!, contexts.narrativeLinks)
        : await analyzeLocalJointNarrativeFrameLinks(
            data,
            contexts.narrative!,
            contexts.narrativeJoint,
            contexts.narrativeLinks,
          );
  return {
    grade,
    attendance,
    narrative,
    narrativeJoint,
    narrativeLinks,
    sourceRecordMarkers: sourceRecordMarkers(data, contexts.narrative, narrative),
  };
}

export async function analyzeLocalJointDraft(
  candidate: LocalCandidate,
  scope: LocalScope,
  contexts: LocalJointAnalysisContexts,
): Promise<LocalJointAnalysisResult> {
  const capturedScope = scopeSnapshot(scope),
    capturedContexts = contextSnapshot(contexts);
  return analyzeCaptured(candidate, capturedScope, capturedContexts);
}

export function createLocalJointAnalysisDraftStore() {
  const records = new Map<
    string,
    {
      revision: number;
      draft: ReturnType<typeof createLocalDraftStore>;
      contexts: LocalJointAnalysisContexts;
    }
  >();
  let disposed = false;
  const key = (scope: LocalScope) => JSON.stringify([scope.viewerId, scope.studentId]);
  return {
    read(scope: LocalScope): LocalJointAnalysisSavedDraft | null {
      if (disposed) return null;
      const captured = scopeSnapshot(scope),
        saved = records.get(key(captured));
      if (!saved) return null;
      const value = saved.draft.read(captured);
      if (!value) return null;
      return {
        revision: saved.revision,
        candidate: value.candidate,
        contexts: { ...saved.contexts },
      };
    },
    async save(
      scope: LocalScope,
      expectedRevision: number,
      candidate: LocalCandidate,
      contexts: LocalJointAnalysisContexts,
    ): Promise<LocalJointAnalysisSavedDraft> {
      if (disposed) fail("DISPOSED");
      const capturedScope = scopeSnapshot(scope),
        capturedContexts = contextSnapshot(contexts);
      if (
        !Number.isSafeInteger(expectedRevision) ||
        expectedRevision < 0 ||
        expectedRevision >= Number.MAX_SAFE_INTEGER
      )
        fail("REVISION");
      const staging = createLocalDraftStore();
      let committed = false;
      try {
        const snapshot = (await staging.save(capturedScope, 0, candidate)).candidate;
        if (disposed) fail("DISPOSED");
        await analyzeCaptured(snapshot, capturedScope, capturedContexts);
        if (disposed) fail("DISPOSED");
        // CAS and publication of the complete pair are synchronous.
        const recordKey = key(capturedScope),
          previous = records.get(recordKey);
        if (expectedRevision !== (previous?.revision ?? 0)) fail("CONFLICT");
        const revision = expectedRevision + 1,
          result = staging.read(capturedScope)!;
        records.set(recordKey, { revision, draft: staging, contexts: capturedContexts });
        committed = true;
        previous?.draft.dispose();
        return { revision, candidate: result.candidate, contexts: { ...capturedContexts } };
      } finally {
        if (!committed) staging.dispose();
      }
    },
    dispose() {
      disposed = true;
      for (const saved of records.values()) saved.draft.dispose();
      records.clear();
    },
  };
}
