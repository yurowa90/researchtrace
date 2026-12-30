// Separate four-context variant. The three-context module stays unchanged.
// Private guards are versioned copies; changes require checking both store contracts.
// Component-lifetime memory only. Not an operational or persistent store.
import {
  createLocalDraftStore,
  materializeLocalAnalysisInput,
  type LocalCandidate,
  type LocalScope,
} from "./local-candidate";
import { analyzeLocalSemantic } from "./local-semantic";
import { analyzeLocalAttendance } from "./local-attendance";
import { analyzeLocalNarratives } from "./local-narrative";
import { analyzeLocalNarrativeFrameLinks } from "./local-narrative-links";
export type LocalLinkedAnalysisContexts = {
  grade: string | null;
  attendance: string | null;
  narrative: string | null;
  narrativeLinks: string | null;
};
export type LocalLinkedAnalysisSavedDraft = {
  revision: number;
  candidate: LocalCandidate;
  contexts: LocalLinkedAnalysisContexts;
};
const fail = (code: string): never => {
  throw new Error("LOCAL_ANALYSIS_" + code);
};
function scopeSnapshot(scope: LocalScope): LocalScope {
  const snapshot = { viewerId: scope?.viewerId, studentId: scope?.studentId };
  if (
    ![snapshot.viewerId, snapshot.studentId].every(
      (v) => typeof v === "string" && v.length > 0 && v.length <= 200,
    )
  )
    fail("SCOPE");
  return snapshot;
}

function contextSnapshot(contexts: LocalLinkedAnalysisContexts): LocalLinkedAnalysisContexts {
  const names = ["grade", "attendance", "narrative", "narrativeLinks"] as const;
  if (
    !contexts ||
    typeof contexts !== "object" ||
    Array.isArray(contexts) ||
    ![Object.prototype, null].includes(Object.getPrototypeOf(contexts)) ||
    Reflect.ownKeys(contexts).length !== 4 ||
    names.some((k) => !Object.hasOwn(contexts, k))
  )
    fail("CONTEXT");
  const result = {} as LocalLinkedAnalysisContexts;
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
  if (result.narrativeLinks !== null && result.narrative === null) fail("CONTEXT");
  return result;
}
export function createLocalLinkedAnalysisDraftStore() {
  const records = new Map<
    string,
    {
      revision: number;
      draft: ReturnType<typeof createLocalDraftStore>;
      contexts: LocalLinkedAnalysisContexts;
    }
  >();
  let disposed = false;
  const key = (scope: LocalScope) => JSON.stringify([scope.viewerId, scope.studentId]);
  return {
    read(scope: LocalScope): LocalLinkedAnalysisSavedDraft | null {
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
      contexts: LocalLinkedAnalysisContexts,
    ): Promise<LocalLinkedAnalysisSavedDraft> {
      if (disposed) fail("DISPOSED");
      const capturedScope = scopeSnapshot(scope),
        capturedContexts = contextSnapshot(contexts);
      if (
        !Number.isSafeInteger(expectedRevision) ||
        expectedRevision < 0 ||
        expectedRevision >= Number.MAX_SAFE_INTEGER
      )
        fail("REVISION");
      // Private staging mints an isolated snapshot before any further awaits.
      const staging = createLocalDraftStore();
      let committed = false;
      try {
        const snapshot = (await staging.save(capturedScope, 0, candidate)).candidate;
        if (disposed) fail("DISPOSED");
        const data = await materializeLocalAnalysisInput(snapshot, capturedScope);
        if (capturedContexts.grade !== null)
          await analyzeLocalSemantic(data, capturedContexts.grade);
        if (capturedContexts.attendance !== null)
          await analyzeLocalAttendance(data, capturedContexts.attendance);
        if (capturedContexts.narrative !== null)
          await analyzeLocalNarratives(data, capturedContexts.narrative);
        if (capturedContexts.narrativeLinks !== null) {
          await analyzeLocalNarrativeFrameLinks(
            data,
            capturedContexts.narrative!,
            capturedContexts.narrativeLinks,
          );
        }
        if (disposed) fail("DISPOSED");
        // No await between CAS and publishing the complete candidate/context pair.
        const recordKey = key(capturedScope),
          previous = records.get(recordKey);
        if (expectedRevision !== (previous?.revision ?? 0)) fail("CONFLICT");
        const revision = expectedRevision + 1;
        const result = staging.read(capturedScope)!;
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
