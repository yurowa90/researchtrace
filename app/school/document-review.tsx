"use client";
import { emptyValueLabel } from "@/lib/trace/record-extract/value-label";

import {
  cloneElement,
  createContext,
  useContext,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
  type ReactElement,
  type ComponentType,
} from "react";
import {
  reviewCriteria,
  reviewTemplateVersion,
  type BenchmarkRow,
  type GradeScope,
  type MockEvaluation,
  type ReviewActivity,
  type ReviewCriterion,
  type ReviewRating,
  type ReviewView,
} from "@/lib/trace/review-model";
import { ReviewRestore } from "./review-restore";
import type { ResearchNote } from "@/lib/trace/inquiry-links";
import { RecordMap } from "./record-map";
import { initialCourseSelection, projectCourseAnalysis } from "@/lib/trace/course-analysis";
import { CourseAnalysis } from "./course-analysis";
import { EvidenceDrawer } from "./review-evidence";
import "./document-review.css";

const EvidenceContext = createContext<(revision: number, id: string) => void>(() => {});

type Props = {
  onAccessLost?: (expired: boolean) => void;
  notes?: ResearchNote[];
  studentId: string;
  viewerId: string;
  archive?: boolean;
  disabled?: boolean;
  DataManagement?: ComponentType<{
    view: ReviewView;
    reload: () => Promise<void>;
    onDirty?: (dirty: boolean) => void;
    disabled?: boolean;
  }>;
  onDirty?: (dirty: boolean) => void;
};
type Draft = Pick<
  MockEvaluation,
  "status" | "dataRevision" | "ratings" | "summary" | "questions" | "nextSteps"
> & { id?: string };
type Tab = "overview" | "creative" | "subject" | "individual" | "behavior" | "map" | "evaluation";
const tabs: { id: Tab; label: string }[] = [
  { id: "overview", label: "종합현황" },
  { id: "creative", label: "창체" },
  { id: "subject", label: "세특" },
  { id: "individual", label: "개인별 세특" },
  { id: "behavior", label: "행특" },
  { id: "map", label: "기록 지도" },
  { id: "evaluation", label: "평가·토론" },
];
const scopes: { id: GradeScope; label: string }[] = [
  { id: "all", label: "전 교과" },
  { id: "major", label: "주요교과" },
  { id: "recommended", label: "권장 과목" },
  { id: "core", label: "핵심 과목" },
];
const semesterLabels = ["1-1", "1-2", "2-1", "2-2", "3-1", "3-2"];
const format = (value: number | null | undefined) =>
  value == null ? "자료 없음" : Number(value.toFixed(2)).toString();
const when = (value: string) =>
  new Date(value).toLocaleString("ko-KR", { dateStyle: "short", timeStyle: "short" });
const unique = (values: string[]) => [...new Set(values)].sort((a, b) => a.localeCompare(b, "ko"));
const emptyDraft = (revision: number): Draft => ({
  status: "draft",
  dataRevision: revision,
  ratings: reviewCriteria.map((c) => ({
    criterionId: c.id,
    score: null,
    reason: "",
    evidenceIds: [],
  })),
  summary: "",
  questions: "",
  nextSteps: "",
});
function draftOf(e: MockEvaluation): Draft {
  return {
    id: e.id,
    status: e.status,
    dataRevision: e.dataRevision,
    ratings: reviewCriteria.map(
      (c) =>
        e.ratings.find((r) => r.criterionId === c.id) || {
          criterionId: c.id,
          score: null,
          reason: "",
          evidenceIds: [],
        },
    ),
    summary: e.summary,
    questions: e.questions,
    nextSteps: e.nextSteps,
  };
}
class RequestError extends Error {
  status: number;
  constructor(message: string, status = 0) {
    super(message);
    this.status = status;
  }
}
async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { ...init, cache: "no-store", credentials: "same-origin" });
  const result = (await response.json().catch(() => null)) as { error?: string } | null;
  if (!response.ok)
    throw new RequestError(
      typeof result?.error === "string"
        ? result.error
        : "자료를 확인하지 못했습니다. 연결 상태를 확인하고 다시 불러오세요.",
      response.status,
    );
  if (!result || typeof result !== "object")
    throw new RequestError("서버 응답을 확인하지 못했습니다.");
  return result as T;
}
function Notice({ children }: { children: ReactNode }) {
  return <p className="review-empty">{children}</p>;
}
function Field({
  label,
  children,
}: {
  label: string;
  children: ReactElement<{ "aria-labelledby"?: string }>;
}) {
  const id = useId();
  return (
    <label className="review-field">
      <span id={id}>{label}</span>
      {cloneElement(children, { "aria-labelledby": id })}
    </label>
  );
}
function Source({ view, page }: { view: ReviewView; page: string }) {
  return (
    <p className="review-source">
      {view.data.sourceLabel || "출처명 미입력"}
      {view.data.sourceVersion && ` · ${view.data.sourceVersion}`} ·{" "}
      {page ? `원문 ${page}` : "원문 쪽수 미입력"}
    </p>
  );
}

export function DocumentReview(props: Props) {
  return (
    <ReviewWorkspace
      key={`${props.studentId}/${props.viewerId}/${Boolean(props.archive)}`}
      {...props}
    />
  );
}
function ReviewWorkspace({
  onAccessLost,
  notes,
  studentId,
  viewerId,
  archive,
  disabled,
  DataManagement,
  onDirty,
}: Props) {
  const [refreshFailed, setRefreshFailed] = useState(false);
  const [view, setView] = useState<ReviewView | null>(null);
  const [tab, setTab] = useState<Tab>("overview");
  const [mapVisited, setMapVisited] = useState(false),
    [mapDirty, setMapDirty] = useState(false),
    [sheetDirty, setSheetDirty] = useState(false);
  const [evidence, setEvidence] = useState<{ revision: number; id: string } | null>(null);
  const openEvidence = useCallback(
    (revision: number, id: string) => setEvidence({ revision, id }),
    [],
  );
  const chooseTab = (next: Tab) => {
    setTab(next);
    if (next === "map") setMapVisited(true);
  };
  const [draft, setDraft] = useState<Draft | null>(null);
  const [dirty, setDirty] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [conflict, setConflict] = useState(false);
  const [criterion, setCriterion] = useState<ReviewCriterion>("achievement");
  const [commentTarget, setCommentTarget] = useState("");
  const [commentCriterion, setCommentCriterion] = useState<ReviewCriterion | "">("");
  const [commentBody, setCommentBody] = useState("");
  const draftRef = useRef<Draft | null>(null),
    dirtyRef = useRef(false),
    revisionRef = useRef(0);
  const controller = useRef<AbortController | null>(null),
    sequence = useRef(0),
    alive = useRef(true),
    saving = useRef(false);
  const receipt = useRef<{ signature: string; id: string } | null>(null);
  const prefix = useId();
  const unsaved = dirty || mapDirty || sheetDirty || Boolean(commentBody.trim());
  const load = useCallback(
    async (rebase = false) => {
      controller.current?.abort();
      const abort = new AbortController();
      controller.current = abort;
      const seq = ++sequence.current;
      setLoading(true);
      setError("");
      try {
        const next = await request<ReviewView>(
          `/api/trace/review?student=${encodeURIComponent(studentId)}${archive ? "&archive=true" : ""}`,
          { signal: abort.signal },
        );
        if (!alive.current || seq !== sequence.current) return;
        if (
          next.student?.id !== studentId ||
          next.viewer?.id !== viewerId ||
          !["admin", "teacher"].includes(next.viewer?.role)
        )
          throw new RequestError("자료 접근 권한을 확인하지 못했습니다.", 403);
        setRefreshFailed(false);
        setView(next);
        if (!draftRef.current || !dirtyRef.current) {
          const own = next.evaluations
            .filter((e) => e.authorId === next.viewer.id && e.dataRevision === next.dataRevision)
            .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
          const value = own ? draftOf(own) : emptyDraft(next.dataRevision);
          draftRef.current = value;
          setDraft(value);
          revisionRef.current = next.boardRevision;
        } else if (rebase) {
          revisionRef.current = next.boardRevision;
        }
        if (rebase) {
          setConflict(false);
          setNotice("최신 자료를 불러왔습니다. 작성 중인 내용을 대조한 뒤 저장하세요.");
        }
      } catch (caught) {
        if (!alive.current || seq !== sequence.current || abort.signal.aborted) return;
        // Hide a stale view during outages but keep the map editor mounted for retry.
        setEvidence(null);
        setRefreshFailed(true);
        if (caught instanceof RequestError && [401, 403, 404].includes(caught.status)) {
          onAccessLost?.(caught.status === 401);
          setView(null);
          setMapDirty(false);
          draftRef.current = null;
          dirtyRef.current = false;
          setDraft(null);
          setDirty(false);
          setCommentBody("");
          setCommentTarget("");
          setCommentCriterion("");
          receipt.current = null;
          revisionRef.current = 0;
        }
        setError(caught instanceof Error ? caught.message : "자료를 불러오지 못했습니다.");
      } finally {
        if (alive.current && seq === sequence.current) setLoading(false);
      }
    },
    [studentId, viewerId, archive, onAccessLost],
  );
  useEffect(() => {
    alive.current = true;
    queueMicrotask(() => {
      if (alive.current) void load();
    });
    return () => {
      alive.current = false;
      controller.current?.abort();
    };
  }, [load]);
  const reload = useCallback(async () => {
    await load();
  }, [load]);
  useEffect(() => {
    onDirty?.(unsaved);
  }, [onDirty, unsaved]);
  useEffect(() => () => onDirty?.(false), [onDirty]);
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (unsaved) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsaved]);
  const update = (value: Draft) => {
    draftRef.current = value;
    dirtyRef.current = true;
    setDraft(value);
    setDirty(true);
    setNotice("");
  };
  const changeRating = (id: ReviewCriterion, value: Partial<ReviewRating>) => {
    if (draft)
      update({
        ...draft,
        ratings: draft.ratings.map((r) => (r.criterionId === id ? { ...r, ...value } : r)),
      });
  };
  const locked = Boolean(
    disabled || busy || loading || refreshFailed || !view || view.readOnly || view.maintenance,
  );
  const oldDraft = Boolean(view && draft && draft.dataRevision !== view.dataRevision);
  const chooseDraft = (id: string) => {
    if (
      !view ||
      (dirty && !window.confirm("저장하지 않은 평가를 버리고 다른 평가를 여시겠습니까?"))
    )
      return;
    const found = view.evaluations.find((e) => e.id === id && e.authorId === view.viewer.id);
    const value = found ? draftOf(found) : emptyDraft(view.dataRevision);
    draftRef.current = value;
    dirtyRef.current = false;
    setDraft(value);
    setDirty(false);
    revisionRef.current = view.boardRevision;
    setConflict(false);
    setNotice("");
    receipt.current = null;
  };
  const toggleEvidence = (id: string) => {
    if (!draft || locked || oldDraft) return;
    const rating = draft.ratings.find((r) => r.criterionId === criterion)!;
    if (!rating.evidenceIds.includes(id) && rating.evidenceIds.length >= 50) {
      setError("한 평가 항목에는 근거를 50개까지 선택할 수 있습니다.");
      return;
    }
    changeRating(criterion, {
      evidenceIds: rating.evidenceIds.includes(id)
        ? rating.evidenceIds.filter((v) => v !== id)
        : [...rating.evidenceIds, id],
    });
  };
  const mutate = async (action: "saveEvaluation" | "addComment", input: unknown) => {
    if (locked || !view || saving.current) return;
    saving.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    const signature = JSON.stringify({ studentId, action, input });
    if (receipt.current?.signature !== signature)
      receipt.current = { signature, id: crypto.randomUUID() };
    try {
      const result = await request<{ saved: boolean }>("/api/trace/review", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ requestId: receipt.current.id, studentId, action, input }),
      });
      if (!alive.current) return;
      if (result.saved !== true) throw new RequestError("저장 결과를 확인하지 못했습니다.");
      if (action === "saveEvaluation") {
        dirtyRef.current = false;
        setDirty(false);
      } else setCommentBody("");
      receipt.current = null;
      setConflict(false);
      setNotice(action === "saveEvaluation" ? "평가가 저장되었습니다." : "댓글이 등록되었습니다.");
      await load();
    } catch (caught) {
      if (!alive.current) return;
      if (caught instanceof RequestError && caught.status === 409) setConflict(true);
      if (caught instanceof RequestError && [401, 403, 404].includes(caught.status)) {
        onAccessLost?.(caught.status === 401);
        setView(null);
        draftRef.current = null;
        dirtyRef.current = false;
        setDraft(null);
        setDirty(false);
        setCommentBody("");
        setCommentTarget("");
        setCommentCriterion("");
        receipt.current = null;
        revisionRef.current = 0;
      }
      setError(
        caught instanceof Error
          ? caught.message
          : "변경 결과를 확인하지 못했습니다. 입력은 유지됩니다. 동일한 내용으로 다시 저장할 수 있습니다.",
      );
    } finally {
      saving.current = false;
      if (alive.current) setBusy(false);
    }
  };
  const saveEvaluation = (status: "draft" | "shared") => {
    if (!draft || oldDraft || conflict) return;
    if (
      status === "shared" &&
      draft.ratings.some((r) => r.score !== null && (!r.reason.trim() || !r.evidenceIds.length))
    ) {
      setError("점수를 공유하려면 판단 이유와 학생부 근거를 함께 입력하세요.");
      return;
    }
    void mutate("saveEvaluation", {
      revision: revisionRef.current,
      evaluation: { ...draft, status },
    });
  };
  const selected = draft?.ratings.find((r) => r.criterionId === criterion)?.evidenceIds || [];
  return (
    <EvidenceContext.Provider value={openEvidence}>
      <section className="document-review" aria-label="학생부 서류평가">
        <header className="review-header">
          <div>
            <span className="review-eyebrow">교사 공동 검토</span>
            <h2>학생부 서류평가</h2>
            <p>학생부의 근거를 읽고 각자의 판단을 기록합니다.</p>
          </div>
          <button type="button" onClick={() => void load(true)} disabled={busy || loading}>
            평가 자료 새로 불러오기
          </button>
        </header>
        {error && (
          <div className="review-alert" role="alert">
            {error}
            {conflict && (
              <p>
                다른 변경이 반영되었습니다. 작성 내용은 유지됩니다. ‘평가 자료 새로 불러오기’ 후
                대조하여 다시 저장하세요.
              </p>
            )}
          </div>
        )}
        {notice && (
          <p className="review-status" role="status">
            {notice}
          </p>
        )}
        {loading && <p role="status">자료를 불러오는 중입니다…</p>}
        {view && refreshFailed && (
          <Notice>
            연결을 확인한 뒤 ‘평가 자료 새로 불러오기’를 눌러 작성 중인 내용을 확인하세요.
          </Notice>
        )}
        {!view ? (
          !loading && (
            <Notice>
              학생부 자료를 표시할 수 없습니다. 접근 권한과 연결 상태를 확인해 주세요.
            </Notice>
          )
        ) : (
          <div style={{ display: refreshFailed ? "none" : "contents" }}>
            <div className="review-student">
              <strong>{view.student.name}</strong>
              <span>
                {view.student.year}학년도 · {view.student.grade}학년 {view.student.className} ·{" "}
                {view.student.number}
              </span>
              <span className="review-badge">자료 v{view.dataRevision}</span>
              {unsaved && <span className="review-badge review-unsaved">저장하지 않은 내용</span>}
            </div>
            {(view.readOnly || view.maintenance) && (
              <p className="review-alert">
                {view.readOnly
                  ? "졸업생 자료입니다. 관리자만 열람하며 수정할 수 없습니다."
                  : "현재 학교 자료 점검 중입니다. 작성 내용은 유지되며 저장은 잠시 제한됩니다."}
              </p>
            )}
            <p className="review-disclaimer">
              학교 상담용 공통 평가 기준입니다. 대학의 실제 평가식·합격 가능성을 나타내지 않습니다.
              판단할 근거가 부족하면 점수를 ‘판단 보류’로 남기세요.
            </p>
            <div className="review-tabs" role="tablist" aria-label="학생부 검토 영역">
              {tabs.map((item, index) => (
                <button
                  type="button"
                  key={item.id}
                  role="tab"
                  id={`${prefix}-${item.id}-tab`}
                  aria-controls={`${prefix}-${item.id}`}
                  aria-selected={tab === item.id}
                  tabIndex={tab === item.id ? 0 : -1}
                  onClick={() => chooseTab(item.id)}
                  onKeyDown={(event) => {
                    const next =
                      event.key === "ArrowRight"
                        ? (index + 1) % tabs.length
                        : event.key === "ArrowLeft"
                          ? (index + tabs.length - 1) % tabs.length
                          : event.key === "Home"
                            ? 0
                            : event.key === "End"
                              ? tabs.length - 1
                              : -1;
                    if (next >= 0) {
                      event.preventDefault();
                      chooseTab(tabs[next].id);
                      document.getElementById(`${prefix}-${tabs[next].id}-tab`)?.focus();
                    }
                  }}
                >
                  {item.label}
                </button>
              ))}
            </div>
            <div className="review-evidence-toolbar" hidden={tab === "map"}>
              <Field label="근거를 연결할 평가 항목">
                <select
                  value={criterion}
                  onChange={(event) => setCriterion(event.target.value as ReviewCriterion)}
                >
                  {reviewCriteria.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.area} · {c.label}
                    </option>
                  ))}
                </select>
              </Field>
              <span>선택 근거 {selected.length}개</span>
              <button type="button" onClick={() => setTab("evaluation")}>
                내 평가로 이동
              </button>
            </div>
            <div
              role="tabpanel"
              id={`${prefix}-overview`}
              aria-labelledby={`${prefix}-overview-tab`}
              hidden={tab !== "overview"}
            >
              <Overview
                view={view}
                selected={selected}
                toggle={toggleEvidence}
                disabled={locked || oldDraft}
              />
            </div>
            <div
              role="tabpanel"
              id={`${prefix}-creative`}
              aria-labelledby={`${prefix}-creative-tab`}
              hidden={tab !== "creative"}
            >
              <Activities
                kind="creative"
                view={view}
                selected={selected}
                toggle={toggleEvidence}
                disabled={locked || oldDraft}
              />
            </div>
            <div
              role="tabpanel"
              id={`${prefix}-subject`}
              aria-labelledby={`${prefix}-subject-tab`}
              hidden={tab !== "subject"}
            >
              <Activities
                kind="subject"
                view={view}
                selected={selected}
                toggle={toggleEvidence}
                disabled={locked || oldDraft}
              />
            </div>
            {(["individual", "behavior"] as const).map((kind) => (
              <div
                key={kind}
                role="tabpanel"
                id={`${prefix}-${kind}`}
                aria-labelledby={`${prefix}-${kind}-tab`}
                hidden={tab !== kind}
              >
                <Activities
                  kind={kind}
                  view={view}
                  selected={selected}
                  toggle={toggleEvidence}
                  disabled={locked || oldDraft}
                />
              </div>
            ))}
            <div
              role="tabpanel"
              id={`${prefix}-map`}
              aria-labelledby={`${prefix}-map-tab`}
              hidden={tab !== "map"}
            >
              {mapVisited && (
                <RecordMap
                  onAccessLost={onAccessLost}
                  notes={notes}
                  view={view}
                  disabled={locked}
                  onDirty={setMapDirty}
                  onEvidence={openEvidence}
                />
              )}
            </div>
            <div
              role="tabpanel"
              id={`${prefix}-evaluation`}
              aria-labelledby={`${prefix}-evaluation-tab`}
              hidden={tab !== "evaluation"}
            >
              {draft && (
                <section className="review-card">
                  <div className="review-section-heading">
                    <h3>내 평가</h3>
                    <span>
                      {draft.status === "shared" ? "공유된 평가" : "개인 초안"} · {view.viewer.name}
                    </span>
                  </div>
                  <div className="review-filter-row">
                    <Field label="작성한 평가 선택">
                      <select
                        value={draft.id || ""}
                        disabled={busy}
                        onChange={(event) => chooseDraft(event.target.value)}
                      >
                        <option value="">새 평가</option>
                        {view.evaluations
                          .filter((e) => e.authorId === view.viewer.id)
                          .map((e) => (
                            <option value={e.id} key={e.id}>
                              {e.retracted ? "철회 근거 · " : ""}
                              {e.status === "shared" ? "공유" : "초안"} · 자료 v{e.dataRevision} ·{" "}
                              {when(e.updatedAt)}
                            </option>
                          ))}
                      </select>
                    </Field>
                    <button type="button" onClick={() => chooseDraft("")} disabled={locked}>
                      새 평가 작성
                    </button>
                  </div>
                  {view.evaluations.find((entry) => entry.id === draft.id)?.retracted && (
                    <p className="review-alert">
                      철회된 자료에 근거한 평가입니다. 재검토가 필요합니다.
                    </p>
                  )}
                  {oldDraft && (
                    <p className="review-alert">
                      이 평가는 이전 자료 v{draft.dataRevision}를 바탕으로 작성되었습니다. 원래
                      판단을 보존하기 위해 수정할 수 없습니다. ‘새 평가 작성’을 선택하세요. 근거를
                      열면 평가 당시 판본을 확인할 수 있습니다.
                    </p>
                  )}
                  {oldDraft && (
                    <div className="review-evidence-list" aria-label="이전 평가의 근거">
                      {unique(draft.ratings.flatMap((r) => r.evidenceIds)).map((id) => (
                        <EvidenceLabel key={id} id={id} view={view} revision={draft.dataRevision} />
                      ))}
                    </div>
                  )}
                  <fieldset disabled={locked || oldDraft}>
                    <legend className="review-sr-only">내 평가 입력</legend>
                    {reviewCriteria.map((c) => {
                      const rating = draft.ratings.find((r) => r.criterionId === c.id)!;
                      return (
                        <div className="review-rating" key={c.id}>
                          <div>
                            <span className="review-eyebrow">{c.area}</span>
                            <h4>{c.label}</h4>
                          </div>
                          <Field label={`${c.label} 점수`}>
                            <select
                              value={rating.score ?? ""}
                              onChange={(event) =>
                                changeRating(c.id, {
                                  score: event.target.value ? Number(event.target.value) : null,
                                })
                              }
                            >
                              <option value="">판단 보류</option>
                              {[1, 2, 3, 4, 5].map((value) => (
                                <option value={value} key={value}>
                                  {value} / 5
                                </option>
                              ))}
                            </select>
                          </Field>
                          <Field label={`${c.label} 판단 이유`}>
                            <textarea
                              rows={2}
                              maxLength={4000}
                              value={rating.reason}
                              onChange={(event) =>
                                changeRating(c.id, { reason: event.target.value })
                              }
                            />
                          </Field>
                          <div className="review-evidence-list">
                            <span>선택한 근거 {rating.evidenceIds.length}개</span>
                            {rating.evidenceIds.map((id) => (
                              <div key={id}>
                                <EvidenceLabel id={id} view={view} revision={draft.dataRevision} />
                                <button
                                  type="button"
                                  aria-label={`${c.label} 근거 ${id} 해제`}
                                  onClick={() =>
                                    changeRating(c.id, {
                                      evidenceIds: rating.evidenceIds.filter(
                                        (value) => value !== id,
                                      ),
                                    })
                                  }
                                >
                                  해제
                                </button>
                              </div>
                            ))}
                            <button
                              type="button"
                              onClick={() => {
                                setCriterion(c.id);
                                setTab("subject");
                              }}
                            >
                              이 항목의 근거 선택
                            </button>
                          </div>
                        </div>
                      );
                    })}
                    <Field label="종합 의견">
                      <textarea
                        rows={4}
                        value={draft.summary}
                        maxLength={8000}
                        onChange={(event) => update({ ...draft, summary: event.target.value })}
                      />
                    </Field>
                    <Field label="확인할 질문">
                      <textarea
                        rows={3}
                        value={draft.questions}
                        maxLength={8000}
                        onChange={(event) => update({ ...draft, questions: event.target.value })}
                      />
                    </Field>
                    <Field label="다음 지도 계획">
                      <textarea
                        rows={3}
                        value={draft.nextSteps}
                        maxLength={8000}
                        onChange={(event) => update({ ...draft, nextSteps: event.target.value })}
                      />
                    </Field>
                  </fieldset>
                  <p className="review-source">
                    초안은 작성자와 관리자만 볼 수 있습니다. 공유하면 이 학생을 담당하는 교사들이
                    열람·토론할 수 있습니다. 공유된 평가를 초안으로 저장하면 담당 교사에게 더 이상
                    표시되지 않습니다.
                  </p>
                  <div className="review-actions">
                    <button
                      type="button"
                      disabled={locked || oldDraft || conflict}
                      onClick={() => saveEvaluation("draft")}
                    >
                      초안 저장
                    </button>
                    <button
                      type="button"
                      className="review-primary"
                      disabled={locked || oldDraft || conflict}
                      onClick={() => saveEvaluation("shared")}
                    >
                      {busy ? "저장 중…" : "평가 공유"}
                    </button>
                  </div>
                </section>
              )}
              <EvaluationComparison view={view} />
              <section className="review-card">
                <h3>평가 토론</h3>
                {view.evaluations.some((e) => e.status === "shared") ? (
                  <>
                    <Field label="댓글 대상 평가">
                      <select
                        value={commentTarget}
                        onChange={(event) => setCommentTarget(event.target.value)}
                        disabled={locked}
                      >
                        <option value="">공유된 평가 선택</option>
                        {view.evaluations
                          .filter((e) => e.status === "shared")
                          .map((e) => (
                            <option key={e.id} value={e.id}>
                              {e.authorName} · 자료 v{e.dataRevision} · {when(e.updatedAt)}
                            </option>
                          ))}
                      </select>
                    </Field>
                    <Field label="토론 항목">
                      <select
                        value={commentCriterion}
                        onChange={(event) =>
                          setCommentCriterion(event.target.value as ReviewCriterion | "")
                        }
                        disabled={locked}
                      >
                        <option value="">평가 전반</option>
                        {reviewCriteria.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.label}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <Field label="토론 의견">
                      <textarea
                        rows={3}
                        value={commentBody}
                        maxLength={4000}
                        onChange={(event) => setCommentBody(event.target.value)}
                        disabled={locked}
                      />
                    </Field>
                    <button
                      type="button"
                      className="review-primary"
                      disabled={
                        locked ||
                        conflict ||
                        !commentBody.trim() ||
                        !view.evaluations.some(
                          (e) => e.id === commentTarget && e.status === "shared",
                        )
                      }
                      onClick={() =>
                        void mutate("addComment", {
                          revision: view.boardRevision,
                          evaluationId: commentTarget,
                          criterionId: commentCriterion || null,
                          body: commentBody,
                        })
                      }
                    >
                      댓글 등록
                    </button>
                    <div className="review-comment-list">
                      {view.comments
                        .filter((c) => !commentTarget || c.evaluationId === commentTarget)
                        .map((c) => {
                          const evaluation = view.evaluations.find((e) => e.id === c.evaluationId);
                          return (
                            <article key={c.id}>
                              <p>
                                <strong>{c.authorName}</strong> · {when(c.createdAt)}
                              </p>
                              <p className="review-source">
                                {evaluation?.authorName}의 평가 · 자료 v{evaluation?.dataRevision} ·{" "}
                                {reviewCriteria.find((r) => r.id === c.criterionId)?.label ||
                                  "평가 전반"}
                              </p>
                              {evaluation?.retracted && (
                                <p className="review-alert">
                                  철회된 자료에 근거한 평가의 토론입니다. 재검토가 필요합니다.
                                </p>
                              )}
                              <p className="review-prose">{c.body}</p>
                            </article>
                          );
                        })}
                    </div>
                  </>
                ) : (
                  <Notice>
                    공유된 평가가 생기면 해당 평가와 항목을 지정하여 토론할 수 있습니다.
                  </Notice>
                )}
              </section>
            </div>
            {view.viewer.role === "admin" && !view.readOnly && DataManagement && (
              <DataManagement
                view={view}
                reload={reload}
                onDirty={setSheetDirty}
                disabled={locked}
              />
            )}
            <ReviewRestore key={view.student.id} view={view} reload={reload} />
            {evidence && (
              <EvidenceDrawer
                key={`${evidence.revision}/${evidence.id}`}
                studentId={studentId}
                viewerId={viewerId}
                revision={evidence.revision}
                evidenceId={evidence.id}
                archive={archive}
                onAccessLost={onAccessLost}
                onClose={() => setEvidence(null)}
              />
            )}
          </div>
        )}
      </section>
    </EvidenceContext.Provider>
  );
}

function EvidenceLabel({
  id,
  view,
  revision = view.dataRevision,
}: {
  id: string;
  view: ReviewView;
  revision?: number;
}) {
  const open = useContext(EvidenceContext);
  const grade = view.data.grades.find((row) => row.id === id),
    activity = view.data.activities.find((row) => row.id === id);
  const label =
    revision !== view.dataRevision
      ? `이전 자료 v${revision} · 근거 ${id}`
      : grade
        ? `${grade.grade}학년 ${grade.semester}학기 ${grade.subject} · ${grade.sourcePage || "쪽수 미입력"}`
        : activity
          ? `${activity.grade}학년 ${activity.subject || activity.area} · ${activity.sourcePage || "쪽수 미입력"}`
          : `근거 ${id}`;
  return (
    <button type="button" className="review-evidence-link" onClick={() => open(revision, id)}>
      {label} · 근거 열기
    </button>
  );
}
function EvidenceButton({
  id,
  selected,
  toggle,
  disabled,
}: {
  id: string;
  selected: string[];
  toggle: (id: string) => void;
  disabled: boolean;
}) {
  return (
    <button
      type="button"
      className={selected.includes(id) ? "review-selected" : ""}
      aria-pressed={selected.includes(id)}
      disabled={disabled}
      onClick={() => toggle(id)}
    >
      {selected.includes(id) ? "근거 선택됨" : "평가 근거 선택"}
    </button>
  );
}

function Activities({
  kind,
  view,
  selected,
  toggle,
  disabled,
}: {
  kind: ReviewActivity["kind"];
  view: ReviewView;
  selected: string[];
  toggle: (id: string) => void;
  disabled: boolean;
}) {
  const [group, setGroup] = useState("grade"),
    [gradeFilter, setGradeFilter] = useState("");
  const [textFilter, setTextFilter] = useState("");
  const rows = view.data.activities.filter(
    (row) =>
      row.kind === kind &&
      (!gradeFilter || String(row.grade) === gradeFilter) &&
      (!textFilter ||
        `${row.area} ${row.originalArea || ""} ${row.subject} ${row.subjectGroup} ${row.text}`.includes(
          textFilter,
        )),
  );
  const groups = new Map<string, ReviewActivity[]>();
  for (const row of rows) {
    const key =
      group === "grade"
        ? `${row.grade}학년`
        : group === "area"
          ? row.area
          : group === "subjectGroup"
            ? row.subjectGroup
            : row.subject;
    groups.set(key, [...(groups.get(key) || []), row]);
  }
  return (
    <section className="review-card">
      <h3>
        {kind === "creative"
          ? "창의적 체험활동"
          : kind === "individual"
            ? "개인별 세부능력 및 특기사항"
            : kind === "behavior"
              ? "행동특성 및 종합의견"
              : "세부능력 및 특기사항"}
      </h3>
      <div className="review-filter-row">
        <Field
          label={`${kind === "creative" ? "창체" : kind === "individual" ? "개인별 세특" : kind === "behavior" ? "행특" : "세특"} 묶음 기준`}
        >
          <select value={group} onChange={(event) => setGroup(event.target.value)}>
            <option value="grade">학년별</option>
            {kind === "creative" ? (
              <option value="area">활동 영역별</option>
            ) : (
              <>
                <option value="subjectGroup">교과군별</option>
                <option value="subject">과목별</option>
              </>
            )}
          </select>
        </Field>
        <Field
          label={`${kind === "creative" ? "창체" : kind === "individual" ? "개인별 세특" : kind === "behavior" ? "행특" : "세특"} 학년`}
        >
          <select value={gradeFilter} onChange={(event) => setGradeFilter(event.target.value)}>
            <option value="">모든 학년</option>
            {[1, 2, 3].map((grade) => (
              <option key={grade} value={grade}>
                {grade}학년
              </option>
            ))}
          </select>
        </Field>
        <Field
          label={`${kind === "creative" ? "창체" : kind === "individual" ? "개인별 세특" : kind === "behavior" ? "행특" : "세특"} 내용 검색`}
        >
          <input
            value={textFilter}
            onChange={(event) => setTextFilter(event.target.value)}
            placeholder="과목·활동·본문 검색"
          />
        </Field>
      </div>
      {!rows.length && (
        <Notice>
          {view.data.activities.some((row) => row.kind === kind)
            ? "선택한 조건에 해당하는 기록이 없습니다."
            : "아직 등록된 기록이 없습니다. 관리자가 확인한 학생부 자료를 등록하면 원문 맥락과 함께 표시됩니다."}
        </Notice>
      )}
      {[...groups.entries()]
        .sort(([a], [b]) => a.localeCompare(b, "ko"))
        .map(([label, entries]) => (
          <section className="review-activity-group" key={label}>
            <h4>{label || "분류 미입력"}</h4>
            {entries.map((row) => (
              <article className="review-activity" key={row.id}>
                <div className="review-section-heading">
                  <h5>
                    {row.subject ||
                      row.area ||
                      (kind === "behavior"
                        ? "행동특성 및 종합의견"
                        : "개인별 세부능력 및 특기사항")}
                  </h5>
                  <span>
                    {row.grade}학년 ·{" "}
                    {row.semester === null
                      ? emptyValueLabel(row, "semester", "학기 구분 없음")
                      : `${row.semester}학기`}{" "}
                    ·{" "}
                    {row.credits === null
                      ? `학점·단위: ${emptyValueLabel(row, "credits", "미입력")}`
                      : `${row.credits}학점`}
                  </span>
                </div>
                <p className="review-source">
                  {row.subjectGroup || row.area}
                  {row.originalArea ? ` · 원문 영역: ${row.originalArea}` : ""}
                  {row.hours !== undefined
                    ? ` · 이수시간: ${row.hours ?? emptyValueLabel(row, "hours")}`
                    : ""}
                </p>
                <p className="review-prose">{row.text}</p>
                <Source
                  view={view}
                  page={
                    row.sourceRef
                      ?.map((source) => source.page)
                      .filter((page, i, all) => all.indexOf(page) === i)
                      .join(", ") || row.sourcePage
                  }
                />
                <EvidenceLabel id={row.id} view={view} />
                <EvidenceButton
                  id={row.id}
                  selected={selected}
                  toggle={toggle}
                  disabled={disabled}
                />
              </article>
            ))}
          </section>
        ))}
    </section>
  );
}

function Overview({
  view,
  selected,
  toggle,
  disabled,
}: {
  view: ReviewView;
  selected: string[];
  toggle: (id: string) => void;
  disabled: boolean;
}) {
  const [scope, setScope] = useState<GradeScope>("all"),
    [chosenScale, setScale] = useState<"rank9" | "rank5" | null>(null);
  const rows = view.data.grades.filter((row) => scope === "all" || row[scope]);
  const initial = initialCourseSelection(view.data.grades);
  const scale = chosenScale ?? initial.scale;
  const projection = projectCourseAnalysis(rows, { ...initial, scale });
  const points = projection.semesters.map(({ all }) => ({
    value: all.mean,
    display: all.display,
    held: all.held,
    credits: all.averageCredits,
    count: all.averageCount,
  }));
  const provenance =
    view.data.format === "TRACE-review-data-v2" ? view.data.extractionProvenance : undefined;
  const heldRows = view.data.grades.filter((r) => r.remarkState === "unresolved").length;
  const periods = new Set(view.data.grades.map((r) => r.grade + "-" + r.semester)).size;
  return (
    <>
      {provenance && view.data.grades.length > 0 && (
        <section className="review-card" aria-label="성적 대시보드">
          <h3>성적 대시보드</h3>
          <p>
            검수한 학생부 PDF · 판본 v{view.dataRevision} · 성적 {view.data.grades.length}행 ·{" "}
            {periods}개 학기
          </p>
          <p className="review-source">
            판독 버전 {provenance.extractorVersion} · 검수한 성적을 불러왔습니다. 학생에게
            공개하려면 별도 승인이 필요합니다.
          </p>
          {heldRows > 0 && (
            <Notice>
              비고 미확인 {heldRows}행이 있어 해당 과목을 포함한 학기 평균과 이수량 계산을
              보류합니다. 과목별 원문 쪽수를 확인하세요.
            </Notice>
          )}
        </section>
      )}
      <CourseAnalysis
        key={`${view.student.id}:${view.dataRevision}`}
        rows={view.data.grades}
        metadata={{
          sourceLabel: view.data.sourceLabel,
          sourceVersion: view.data.sourceVersion,
          dataRevision: view.dataRevision,
          courseBasis: view.data.courseBasis,
        }}
      />
      <section className="review-card">
        <h3>학업 기초 · 6학기 추이</h3>
        <p className="review-source">
          등록된 석차등급에 이수량을 곱한 가중평균입니다.{" "}
          {initial.unit === "unit" ? "단위" : "학점"} 기록만 계산합니다. 성취도와 등급 미기재 과목은
          평균에서 제외합니다. 5등급제와 9등급제는 서로 환산하지 않습니다.
        </p>
        <div className="review-filter-row">
          <Field label="교과 범위">
            <select value={scope} onChange={(event) => setScope(event.target.value as GradeScope)}>
              {scopes.map((item) => (
                <option value={item.id} key={item.id}>
                  {item.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="성적 체계">
            <select
              value={scale}
              onChange={(event) => setScale(event.target.value as "rank9" | "rank5")}
            >
              <option value="rank9">9등급제</option>
              <option value="rank5">5등급제</option>
            </select>
          </Field>
        </div>
        <p className="review-source">
          이수 기준:{" "}
          {view.data.courseBasis || "미입력 — 비교 자료와의 동일 기준 확인이 필요합니다."}
        </p>
        <TrendChart
          scale={scale}
          lines={[{ name: "학생", color: "#126a70", values: points.map((point) => point.value) }]}
        />
        <div className="review-table-wrap">
          <table>
            <caption>학기별 가중평균과 산정 학점</caption>
            <thead>
              <tr>
                <th>구분</th>
                {semesterLabels.map((label) => (
                  <th key={label}>{label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr>
                <th>가중평균 등급</th>
                {points.map((point, i) => (
                  <td key={i}>
                    {point.value === null && !point.held ? "자료 없음" : point.display}
                  </td>
                ))}
              </tr>
              <tr>
                <th>산정 학점</th>
                {points.map((point, i) => (
                  <td key={i}>{point.held ? "보류" : point.credits || "—"}</td>
                ))}
              </tr>
              <tr>
                <th>산정 과목 수</th>
                {points.map((point, i) => (
                  <td key={i}>{point.held ? "보류" : point.count || "—"}</td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
        <Benchmarks
          rows={view.benchmarks}
          scope={scope}
          scale={scale}
          courseBasis={view.data.courseBasis}
          studentYear={view.student.year}
          studentGrade={view.student.grade}
          studentPoints={points.map((point) => point.value)}
        />
        <h4>과목별 성적 · 이수 학점</h4>
        {!rows.length ? (
          <Notice>
            선택한 범위의 성적 자료가 없습니다. 근거 없는 점수나 평균을 생성하지 않습니다.
          </Notice>
        ) : (
          <div className="review-table-wrap">
            <table className="review-subject-grades">
              <caption>{scopes.find((item) => item.id === scope)?.label} 성적 원자료</caption>
              <thead>
                <tr>
                  <th>학기</th>
                  <th>교과 / 과목</th>
                  <th>학점</th>
                  <th>체계</th>
                  <th>등급 / 성취도</th>
                  <th>원점수</th>
                  <th>과목평균</th>
                  <th>표준편차</th>
                  <th>수강자수</th>
                  <th>성취도 분포</th>
                  <th>학년도</th>
                  <th>원문 쪽수</th>
                  <th>평균 산정</th>
                  <th>평가 연결</th>
                </tr>
              </thead>
              <tbody>
                {projection.rows.map(({ row, held, averageExclusion }) => (
                  <tr key={row.id}>
                    <td>
                      {row.grade}-{row.semester}
                    </td>
                    <td>
                      {row.subjectGroup}
                      <br />
                      <strong>{row.subject}</strong>
                    </td>
                    <td>
                      {row.credits}{" "}
                      {row.creditUnit === "unit"
                        ? "단위"
                        : row.creditUnit === "credit"
                          ? "학점"
                          : ""}
                    </td>
                    <td>
                      {row.scale === "achievement"
                        ? "성취도"
                        : row.scale === "rank5"
                          ? "5등급"
                          : "9등급"}
                    </td>
                    <td>
                      {row.scale === "achievement"
                        ? row.achievement || emptyValueLabel(row, "achievement", "미기재")
                        : (row.rank ?? emptyValueLabel(row, "rank", "미기재"))}
                    </td>
                    <td>{row.rawScore ?? emptyValueLabel(row, "rawScore", "미기재")}</td>
                    <td>{row.subjectMean ?? emptyValueLabel(row, "subjectMean", "미기재")}</td>
                    <td>{row.stdDev ?? emptyValueLabel(row, "stdDev", "미산출")}</td>
                    <td>
                      {row.enrollmentCount ?? emptyValueLabel(row, "enrollmentCount", "미기재")}
                    </td>
                    <td>
                      {row.achievementDistribution
                        ? Object.entries(row.achievementDistribution)
                            .map(([level, value]) => `${level}: ${value}%`)
                            .join(" · ")
                        : emptyValueLabel(row, "achievementDistribution")}
                    </td>
                    <td>{row.schoolYear ?? "미기재"}</td>
                    <td>
                      {row.sourceRef
                        ?.map((source) => source.page)
                        .filter((page, i, all) => all.indexOf(page) === i)
                        .join(", ") ||
                        row.sourcePage ||
                        "미입력"}
                      <EvidenceLabel id={row.id} view={view} />
                    </td>
                    <td>
                      {held
                        ? "비고 미확인 · 보류"
                        : averageExclusion
                          ? `제외 · ${averageExclusion}`
                          : "포함"}
                    </td>
                    <td>
                      <EvidenceButton
                        id={row.id}
                        selected={selected}
                        toggle={toggle}
                        disabled={disabled}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <section className="review-card">
        <h3>출결</h3>
        {!view.data.attendance.length ? (
          <Notice>등록된 출결 자료가 없습니다.</Notice>
        ) : (
          <div className="review-table-wrap">
            <table>
              <caption>학년별 출결 원자료 · 결석은 일수, 지각·조퇴·결과는 횟수</caption>
              <thead>
                <tr>
                  {[
                    "학년",
                    "수업일수",
                    "질병 결석",
                    "미인정 결석",
                    "기타 결석",
                    "지각",
                    "조퇴",
                    "결과",
                    "특기사항",
                  ].map((label) => (
                    <th key={label}>{label}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {view.data.attendance.map((row) => (
                  <tr key={row.grade}>
                    <th>{row.grade}학년</th>
                    <td>{row.schoolDays ?? emptyValueLabel(row, "schoolDays", "미기재")}</td>
                    <td>{row.illness ?? emptyValueLabel(row, "illness", "미기재")}</td>
                    <td>{row.unexcused ?? emptyValueLabel(row, "unexcused", "미기재")}</td>
                    <td>{row.other ?? emptyValueLabel(row, "other", "미기재")}</td>
                    <td>{row.late ?? emptyValueLabel(row, "late", "미기재")}</td>
                    <td>{row.early ?? emptyValueLabel(row, "early", "미기재")}</td>
                    <td>{row.missed ?? emptyValueLabel(row, "missed", "미기재")}</td>
                    <td className="review-prose">{row.note || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {view.data.attendance
          .filter((row) => row.byReason)
          .map((row) => (
            <div className="review-table-wrap" key={row.grade}>
              <table>
                <caption>
                  {row.grade}학년 사유별 출결 · 원문{" "}
                  {row.sourceRef
                    ?.map((ref) => ref.page)
                    .filter((page, i, all) => all.indexOf(page) === i)
                    .join(", ") || "쪽수 미기재"}
                </caption>
                <thead>
                  <tr>
                    <th>항목</th>
                    <th>질병</th>
                    <th>미인정</th>
                    <th>기타</th>
                  </tr>
                </thead>
                <tbody>
                  {(["absence", "late", "early", "missed"] as const).map((kind) => (
                    <tr key={kind}>
                      <th>
                        {{ absence: "결석", late: "지각", early: "조퇴", missed: "결과" }[kind]}
                      </th>
                      <td>{row.byReason![kind].illness ?? "미기재"}</td>
                      <td>{row.byReason![kind].unexcused ?? "미기재"}</td>
                      <td>{row.byReason![kind].other ?? "미기재"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
      </section>
    </>
  );
}

type Line = { name: string; color: string; values: (number | null)[]; dash?: string };
function TrendChart({ scale, lines }: { scale: "rank9" | "rank5"; lines: Line[] }) {
  const id = useId(),
    max = scale === "rank9" ? 9 : 5,
    x = (i: number) => 48 + i * 106,
    y = (v: number) => 28 + ((v - 1) / (max - 1)) * 184;
  if (!lines.some((line) => line.values.some((value) => value !== null)))
    return <Notice>선택한 성적 체계의 학기별 평균을 계산할 자료가 없습니다.</Notice>;
  return (
    <figure className="review-chart">
      <svg viewBox="0 0 632 256" role="img" aria-labelledby={`${id}-title ${id}-desc`}>
        <title id={`${id}-title`}>6학기 이수 학점 가중평균 추이</title>
        <desc id={`${id}-desc`}>
          {max}등급제이며 숫자가 낮을수록 높은 성취를 나타냅니다. 결측 학기는 연결하지 않습니다.
          정확한 수치는 아래 표에서 확인할 수 있습니다.
        </desc>
        {Array.from({ length: max }, (_, i) => i + 1).map((value) => (
          <g key={value}>
            <line x1="48" x2="578" y1={y(value)} y2={y(value)} className="review-chart-grid" />
            <text x="32" y={y(value) + 4} textAnchor="end">
              {value}
            </text>
          </g>
        ))}
        {semesterLabels.map((label, i) => (
          <text key={label} x={x(i)} y="240" textAnchor="middle">
            {label}
          </text>
        ))}
        {lines.map((line) => (
          <g key={line.name}>
            {line.values.map((value, i) =>
              value === null ? null : (
                <g key={i}>
                  {i > 0 && line.values[i - 1] !== null && (
                    <line
                      x1={x(i - 1)}
                      y1={y(line.values[i - 1]!)}
                      x2={x(i)}
                      y2={y(value)}
                      stroke={line.color}
                      strokeWidth="2.6"
                      strokeDasharray={line.dash}
                    />
                  )}
                  <circle cx={x(i)} cy={y(value)} r="4" fill={line.color}>
                    <title>
                      {line.name} {semesterLabels[i]}: {format(value)}등급
                    </title>
                  </circle>
                </g>
              ),
            )}
          </g>
        ))}
      </svg>
      <figcaption>
        {lines.map((line) => (
          <span key={line.name}>
            <i style={{ background: line.color }} />
            {line.name}
          </span>
        ))}
      </figcaption>
    </figure>
  );
}

type Dataset = {
  key: string;
  year: number;
  source: string;
  definition: string;
  courseBasis: string;
  rows: BenchmarkRow[];
};
function datasets(rows: BenchmarkRow[]): Dataset[] {
  const groups = new Map<string, Dataset>();
  for (const row of rows) {
    const key = JSON.stringify([
      row.year,
      row.university,
      row.department,
      row.admission,
      row.source,
      row.definition,
      row.courseBasis,
    ]);
    const dataset = groups.get(key) || {
      key,
      year: row.year,
      source: row.source,
      definition: row.definition,
      courseBasis: row.courseBasis,
      rows: [],
    };
    dataset.rows.push(row);
    groups.set(key, dataset);
  }
  return [...groups.values()].sort((a, b) => b.year - a.year || a.source.localeCompare(b.source));
}
function Benchmarks({
  rows,
  scope,
  scale,
  courseBasis,
  studentYear,
  studentGrade,
  studentPoints,
}: {
  rows: BenchmarkRow[];
  scope: GradeScope;
  scale: "rank9" | "rank5";
  courseBasis: string;
  studentYear: number;
  studentGrade: number;
  studentPoints: (number | null)[];
}) {
  const [university, setUniversity] = useState(""),
    [department, setDepartment] = useState(""),
    [admission, setAdmission] = useState(""),
    [year, setYear] = useState("latest");
  const [selectedDatasets, setSelectedDatasets] = useState<string[]>([]);
  const eligible = rows.filter(
    (row) => row.sampleSize >= 10 && row.scope === scope && row.scale === scale,
  );
  const applicants = eligible.filter((row) => row.population === "applicants");
  const admissions = unique(
    applicants
      .filter((row) => row.university === university && row.department === department)
      .map((row) => row.admission),
  );
  const matches = applicants.filter(
    (row) =>
      university &&
      department &&
      row.university === university &&
      row.department === department &&
      row.admission === admission,
  );
  const years = [...new Set(matches.map((row) => row.year))].sort((a, b) => b - a);
  const yearsShown = year === "latest" ? years.slice(0, 3) : [Number(year)];
  const applicantSets = datasets(matches.filter((row) => yearsShown.includes(row.year)));
  // School rows match the academic year in which the student attended each grade.
  const schoolSets = datasets(
    eligible.filter(
      (row) =>
        row.population === "school" &&
        !row.university &&
        !row.department &&
        !row.admission &&
        row.year === studentYear - studentGrade + row.grade,
    ),
  );
  const choices = [
    ...schoolSets.map((dataset) => ({ ...dataset, populationLabel: "교내" })),
    ...applicantSets.map((dataset) => ({ ...dataset, populationLabel: "지원자" })),
  ];
  const picked = choices.filter((dataset) =>
    selectedDatasets.includes(`${dataset.populationLabel}/${dataset.key}`),
  );
  const usable = picked.filter(
    (dataset) =>
      courseBasis &&
      dataset.courseBasis === courseBasis &&
      new Set(dataset.rows.map((row) => `${row.grade}-${row.semester}`)).size ===
        dataset.rows.length,
  );
  const palette = ["#be6940", "#7761ac", "#247fa1", "#8c742d", "#c04878", "#657942"];
  const lines: Line[] = [
    { name: "학생", color: "#126a70", values: studentPoints },
    ...usable.map((dataset, index) => ({
      name: `${dataset.populationLabel} ${dataset.year} · ${dataset.source}`,
      color: palette[index % palette.length],
      dash: index % 2 ? "5 3" : undefined,
      values: semesterLabels.map(
        (_, i) =>
          dataset.rows.find(
            (row) => row.grade === Math.floor(i / 2) + 1 && row.semester === (i % 2) + 1,
          )?.mean ?? null,
      ),
    })),
  ];
  return (
    <section className="review-comparison">
      <h4>교내 · 지원자 비교 자료</h4>
      <p className="review-source">
        표본 10명 이상이며 선택한 교과 범위·등급 체계가 같은 자료만 표시합니다. 이수 기준이 일치하는
        자료만 그래프에 겹칩니다. 서로 다른 출처와 정의의 평균은 합치지 않습니다. 교내 자료는 학생이
        각 학년을 이수한 학년도에 맞춥니다.
      </p>
      <div className="review-filter-row">
        <Field label="비교 대학">
          <select
            value={university}
            onChange={(event) => {
              setUniversity(event.target.value);
              setDepartment("");
              setAdmission("");
              setYear("latest");
            }}
          >
            <option value="">대학 선택</option>
            {unique(applicants.map((row) => row.university)).map((value) => (
              <option key={value}>{value}</option>
            ))}
          </select>
        </Field>
        <Field label="비교 학과">
          <select
            value={department}
            onChange={(event) => {
              setDepartment(event.target.value);
              setAdmission("");
              setYear("latest");
            }}
            disabled={!university}
          >
            <option value="">학과 선택</option>
            {unique(
              applicants
                .filter((row) => row.university === university)
                .map((row) => row.department),
            ).map((value) => (
              <option key={value}>{value}</option>
            ))}
          </select>
        </Field>
        <Field label="비교 전형">
          <select
            value={admission}
            onChange={(event) => setAdmission(event.target.value)}
            disabled={!department}
          >
            {!admissions.includes("") && <option value="">전형 선택</option>}
            {admissions.map((value) => (
              <option value={value} key={value}>
                {value || "전형 구분 없음"}
              </option>
            ))}
          </select>
        </Field>
        <Field label="비교 연도">
          <select value={year} onChange={(event) => setYear(event.target.value)}>
            <option value="latest">최근 3개년</option>
            {years.map((value) => (
              <option key={value}>{value}</option>
            ))}
          </select>
        </Field>
      </div>
      <p className="review-source">
        ‘최근 3개년’은 선택한 대학·학과·전형으로 등록된 자료의 최신 3개 연도입니다.
        {yearsShown.length > 0 && year === "latest" ? ` (${yearsShown.join(", ")})` : ""}
      </p>
      {!choices.length ? (
        <Notice>
          해당 조건의 비교 자료가 없습니다. 실제 등록된 집계 자료만 사용하며 임의 평균은 표시하지
          않습니다.
        </Notice>
      ) : (
        <>
          <div className="review-dataset-list">
            {choices.map((dataset) => {
              const key = `${dataset.populationLabel}/${dataset.key}`;
              const duplicate =
                new Set(dataset.rows.map((row) => `${row.grade}-${row.semester}`)).size !==
                dataset.rows.length;
              const comparable = courseBasis && dataset.courseBasis === courseBasis && !duplicate;
              return (
                <article key={key}>
                  <label className="review-checkbox">
                    <input
                      type="checkbox"
                      checked={selectedDatasets.includes(key)}
                      disabled={!comparable}
                      onChange={(event) =>
                        setSelectedDatasets((previous) =>
                          event.target.checked
                            ? [...previous, key]
                            : previous.filter((value) => value !== key),
                        )
                      }
                    />
                    <strong>
                      {dataset.populationLabel} · {dataset.year} · {dataset.source}
                    </strong>
                  </label>
                  <p>{dataset.definition}</p>
                  <p className="review-source">
                    이수 기준: {dataset.courseBasis || "미입력"}
                    {!comparable &&
                      ` · 비교선 제외: ${duplicate ? "동일 학기에 중복 자료가 있습니다." : "학생과 이수 기준이 일치하지 않습니다."}`}
                  </p>
                  <div className="review-table-wrap">
                    <table>
                      <caption>
                        {dataset.populationLabel} {dataset.year} 출처별 집계값
                      </caption>
                      <thead>
                        <tr>
                          <th>학기</th>
                          <th>평균 등급</th>
                          <th>표본 수</th>
                        </tr>
                      </thead>
                      <tbody>
                        {dataset.rows.map((row) => (
                          <tr key={row.id}>
                            <td>
                              {row.grade}-{row.semester}
                            </td>
                            <td>{format(row.mean)}</td>
                            <td>{row.sampleSize}명</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </article>
              );
            })}
          </div>
          {usable.length > 0 && <TrendChart scale={scale} lines={lines} />}
        </>
      )}
    </section>
  );
}

function EvaluationComparison({ view }: { view: ReviewView }) {
  const shared = view.evaluations.filter((e) => e.status === "shared");
  const eligible = shared.filter(
    (e) =>
      !e.retracted &&
      e.dataRevision === view.dataRevision &&
      e.templateVersion === reviewTemplateVersion,
  );
  return (
    <section className="review-card">
      <h3>교사별 평가 비교</h3>
      <p className="review-source">
        현재 자료와 같은 학교 공통 기준으로 작성한 공유 평가만 점수를 나란히 표시합니다. 교사별
        판단을 합격 점수나 통합 평균으로 환산하지 않습니다.
      </p>
      {!eligible.length ? (
        <Notice>비교할 수 있는 현재 자료의 공유 평가가 없습니다.</Notice>
      ) : (
        <div className="review-table-wrap">
          <table>
            <caption>항목별 독립 평가 · 1~5점, 미평가 항목은 판단 보류</caption>
            <thead>
              <tr>
                <th>평가 항목</th>
                {eligible.map((e) => (
                  <th key={e.id}>
                    {e.authorName}
                    <br />
                    <small>{when(e.updatedAt)}</small>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {reviewCriteria.map((c) => (
                <tr key={c.id}>
                  <th>
                    {c.area}
                    <br />
                    {c.label}
                  </th>
                  {eligible.map((e) => {
                    const score = e.ratings.find((r) => r.criterionId === c.id)?.score;
                    return (
                      <td key={e.id}>
                        {score == null ? (
                          "판단 보류"
                        ) : (
                          <div className="review-score">
                            <span>{score} / 5</span>
                            <span className="review-score-track" aria-hidden="true">
                              <i style={{ width: `${(score / 5) * 100}%` }} />
                            </span>
                          </div>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {shared.some((evaluation) => evaluation.retracted) && (
        <p className="review-alert">철회된 자료에 근거한 평가입니다. 재검토가 필요합니다.</p>
      )}
      <div className="review-shared-list">
        {shared.map((e) => (
          <details key={e.id}>
            <summary>
              {e.authorName} · 자료 v{e.dataRevision} · {when(e.updatedAt)}
              {e.retracted ? " · 철회 근거 · 재검토 필요" : ""}
              {e.dataRevision !== view.dataRevision || e.templateVersion !== reviewTemplateVersion
                ? " · 비교 제외 (이전 자료 또는 기준)"
                : " · 공유 평가"}
            </summary>
            {e.retracted && (
              <p className="review-alert">철회된 자료에 근거한 평가입니다. 재검토가 필요합니다.</p>
            )}
            {e.ratings.map((r) => (
              <div key={r.criterionId}>
                <h4>
                  {reviewCriteria.find((c) => c.id === r.criterionId)?.label} ·{" "}
                  {r.score === null ? "판단 보류" : `${r.score}/5`}
                </h4>
                <p className="review-prose">{r.reason || "판단 이유 미입력"}</p>
                {r.evidenceIds.map((id) => (
                  <p className="review-source" key={id}>
                    <EvidenceLabel id={id} view={view} revision={e.dataRevision} />
                  </p>
                ))}
              </div>
            ))}
            <h4>종합 의견</h4>
            <p className="review-prose">{e.summary || "미입력"}</p>
            <h4>확인할 질문</h4>
            <p className="review-prose">{e.questions || "미입력"}</p>
            <h4>다음 지도 계획</h4>
            <p className="review-prose">{e.nextSteps || "미입력"}</p>
          </details>
        ))}
      </div>
    </section>
  );
}
