"use client";
import { useEffect, useRef, useState } from "react";
import { LocalAnalysisResults } from "./local-analysis-results";
import {
  changeLocalContextForm,
  readLocalContextForm,
  type LocalContextFormAction,
  type LocalContextFormKind,
} from "@/lib/trace/record-extract/local-context-form";
import {
  resolveLocalAnalysisTarget,
  splitLocalAnalysisText,
  type LocalAnalysisAddress,
  type LocalAnalysisRange,
  type LocalAnalysisTarget,
} from "@/lib/trace/record-extract/local-analysis-view";
import {
  editLocalBlock,
  localDisplayText,
  markLocalBlock,
  readLocalKordocFile,
  type LocalCandidate,
  type LocalBlock,
  type LocalScope,
} from "@/lib/trace/record-extract/local-candidate";

import {
  analyzeLocalJointDraft,
  createLocalJointAnalysisDraftStore,
  type LocalJointAnalysisContexts,
} from "@/lib/trace/record-extract/local-joint-analysis-store";
const emptyContexts = (): LocalJointAnalysisContexts => ({
  grade: null,
  attendance: null,
  narrative: null,
  narrativeJoint: null,
  narrativeLinks: null,
});
const compute = analyzeLocalJointDraft;
const contextKinds = [
  "grade",
  "attendance",
  "narrative",
  "narrativeJoint",
  "narrativeLinks",
] as const;
type ContextStamp = { interactionGeneration: number; candidateDigest: string | null };
type ContextPatch = (previous: LocalJointAnalysisContexts) => LocalJointAnalysisContexts;

export function LocalCandidateReview(scope: LocalScope) {
  return <LocalPanel key={JSON.stringify([scope.viewerId, scope.studentId])} scope={scope} />;
}
function LocalPanel({ scope }: { scope: LocalScope }) {
  const store = useRef<ReturnType<typeof createLocalJointAnalysisDraftStore> | null>(null);
  const generation = useRef(0),
    alive = useRef(false),
    running = useRef(false);
  const [candidate, setCandidate] = useState<LocalCandidate | null>(null);
  const [revision, setRevision] = useState(0),
    [selected, setSelected] = useState(0);
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  const [contexts, setContexts] = useState<LocalJointAnalysisContexts>(emptyContexts);
  const [results, setResults] = useState<Awaited<ReturnType<typeof compute>> | null>(null);
  const [dirty, setDirty] = useState(false);
  const [interactionGeneration, setInteractionGeneration] = useState(0);
  const live = useRef({
    contexts,
    dirty: false,
    candidateDigest: null as string | null,
    interactionGeneration: 0,
  });
  const stamp: ContextStamp = {
    interactionGeneration,
    candidateDigest: candidate?.contentDigest ?? null,
  };
  const canAct = (captured: ContextStamp, allowDirty = false) =>
    alive.current &&
    !running.current &&
    (allowDirty || !live.current.dirty) &&
    captured.interactionGeneration === live.current.interactionGeneration &&
    captured.candidateDigest === live.current.candidateDigest;
  const [navigation, setNavigation] = useState<(LocalAnalysisTarget & { sequence: number }) | null>(
    null,
  );
  const navigationSequence = useRef(0);
  const editorRef = useRef<HTMLDivElement>(null);
  const [navigationError, setNavigationError] = useState(false);
  const publishContexts = (patch: ContextPatch) => {
    const previous = live.current.contexts;
    const next = patch(previous);
    if (next === previous) return false;
    live.current = { ...live.current, contexts: next };
    // The updater repeats only the pure patch against React's latest state.
    setContexts((current) => patch(current));
    setResults(null);
    setNavigation(null);
    setNavigationError(false);
    return true;
  };
  const replaceContexts = (next: LocalJointAnalysisContexts) =>
    publishContexts((previous) =>
      contextKinds.every((kind) => previous[kind] === next[kind]) ? previous : { ...next },
    );
  useEffect(() => {
    if (!navigation) return;
    const editor = editorRef.current;
    editor?.focus({ preventScroll: true });
    const highlighted = editor?.querySelector("[data-local-highlight]");
    (highlighted ?? editor)?.scrollIntoView({ block: "nearest" });
  }, [navigation]);
  const navigate = (address: LocalAnalysisAddress) => {
    if (!canAct(stamp) || !candidate) return;
    const target = resolveLocalAnalysisTarget(candidate.blocks, address);
    if (!target) {
      setNavigationError(true);
      return;
    }
    setNavigationError(false);
    setSelected(target.blockIndex);
    setNavigation({ ...target, sequence: ++navigationSequence.current });
  };
  useEffect(() => {
    const currentGeneration = generation;
    const instance = createLocalJointAnalysisDraftStore();
    store.current = instance;
    alive.current = true;
    return () => {
      alive.current = false;
      currentGeneration.current++;
      instance.dispose();
      store.current = null;
    };
  }, []);
  async function perform(
    action: () => Promise<LocalCandidate>,
    success: string,
    accept?: () => void,
    options: { retainEditorUntilSuccess?: boolean } = {},
  ) {
    if (running.current) return;
    running.current = true;
    const token = ++generation.current;
    live.current = { ...live.current, interactionGeneration: token };
    setInteractionGeneration(token);
    setBusy(true);
    setMessage("");
    setResults(null);
    // A rejected edit must retain both the unsaved input and its dirty state.
    if (!options.retainEditorUntilSuccess) setNavigation(null);
    setNavigationError(false);
    try {
      const result = await action();
      if (alive.current && generation.current === token) {
        live.current = { ...live.current, candidateDigest: result.contentDigest, dirty: false };
        setCandidate(result);
        setDirty(false);
        if (options.retainEditorUntilSuccess) setNavigation(null);
        setMessage(success);
        accept?.();
      }
    } catch {
      if (alive.current && generation.current === token)
        setMessage("로컬 후보를 처리하지 못했습니다. 형식·용량·판본을 확인하세요.");
    } finally {
      if (alive.current && generation.current === token) {
        running.current = false;
        setBusy(false);
      }
    }
  }
  return (
    <details className="trace-card" data-private="true">
      <summary>로컬 후보 검수</summary>
      <p>kordoc 4.21.31 결과를 별도 초안으로 확인합니다. 운영 자료에 반영하지 않습니다.</p>
      <p>
        신원·원본 PDF 해시는 미확인입니다. 연결 대상은 사용자가 선택한 학생이며, 위치 정보는 검증된
        근거가 아닙니다.
      </p>
      <p>이 창을 닫거나 새로고침하면 로컬 초안이 사라집니다. 저장은 검수 완료를 뜻하지 않습니다.</p>
      <label className="trace-field">
        kordoc 결과 JSON
        <input
          type="file"
          accept=".json,application/json"
          disabled={busy || dirty}
          onChange={(e) => {
            const file = e.currentTarget.files?.[0];
            e.currentTarget.value = "";
            if (!file || !canAct(stamp)) return;
            void perform(
              () => readLocalKordocFile(file, scope),
              "로컬 후보를 불러왔습니다. 원문을 대조하세요.",
              () => {
                setSelected(0);
                replaceContexts(emptyContexts());
              },
              { retainEditorUntilSuccess: true },
            );
          }}
        />
      </label>
      <button
        type="button"
        className="trace-button"
        disabled={busy || dirty || !candidate}
        onClick={() => {
          if (!canAct(stamp)) return;
          const captured = candidate,
            instance = store.current,
            capturedContexts = live.current.contexts;
          if (!captured || !instance) return;
          void perform(async () => {
            const saved = await instance.save(scope, revision, captured, capturedContexts);
            if (alive.current && store.current === instance) setRevision(saved.revision);
            return saved.candidate;
          }, "로컬 초안을 저장했습니다. 운영 자료는 변경되지 않았습니다.");
        }}
      >
        로컬 초안 저장
      </button>{" "}
      <button
        type="button"
        className="trace-button"
        disabled={busy || dirty || revision === 0}
        onClick={() => {
          if (!canAct(stamp)) return;
          const saved = store.current?.read(scope);
          if (saved) {
            let restored: Awaited<ReturnType<typeof compute>>;
            void perform(
              async () => {
                restored = await compute(saved.candidate, scope, saved.contexts);
                return saved.candidate;
              },
              "저장한 로컬 초안을 다시 불러왔습니다.",
              () => {
                replaceContexts(saved.contexts);
                setResults(restored);
                setRevision(saved.revision);
                setSelected(0);
              },
            );
          }
        }}
      >
        로컬 초안 다시 불러오기
      </button>
      <p role="status" aria-live="polite">
        {busy ? "로컬 후보 처리 중…" : message}
      </p>
      {candidate && (
        <>
          <p data-local-summary>
            초안 v{revision} · {candidate.blocks.length}개 블록 · 직접 확인 표시{" "}
            {candidate.seenBlocks.length}개 · 미지원{" "}
            {candidate.blocks.filter((b) => b.support === "unsupported").length}개
          </p>
          <p>
            도구 버전은 사용자 선택 정보이며 확인되지 않았습니다. 원본 신원 일치나 원문 위치 검증을
            자동 승인하지 않습니다.
          </p>
          <label className="trace-field">
            검수 블록
            <select
              aria-label="검수 블록"
              value={selected}
              disabled={busy || dirty}
              onChange={(e) => {
                if (!canAct(stamp)) return;
                setSelected(Number(e.target.value));
                setNavigation(null);
                setNavigationError(false);
              }}
            >
              {candidate.blocks.map((b, i) => (
                <option key={b.id} value={i}>
                  {b.page}쪽 · {i + 1}번 ·{" "}
                  {b.support === "unsupported" ? "미지원 원시 기록" : "추출 기록"}
                </option>
              ))}
            </select>
          </label>
          <section key={candidate.contentDigest}>
            <h3>{contextCopy.title}</h3>
            <p>{contextCopy.verificationHint}</p>
            <p>{contextCopy.changeHint}</p>
            {(["grade", "attendance"] as const).map((kind) => (
              <LocalContextForm
                key={kind}
                kind={kind}
                raw={contexts[kind]}
                blocks={candidate.blocks}
                disabled={busy || dirty}
                prepareReset={() => (canAct(stamp) ? { raw: live.current.contexts[kind] } : null)}
                onAction={(action, expected) => {
                  if (!canAct(stamp)) return false;
                  return publishContexts((previous) => {
                    if (expected && previous[kind] !== expected.raw) return previous;
                    const next = changeLocalContextForm(
                      previous[kind],
                      kind,
                      candidate.blocks,
                      action,
                    );
                    return next === previous[kind] ? previous : { ...previous, [kind]: next };
                  });
                }}
              />
            ))}
          </section>
          <h4>{contextCopy.advancedTitle}</h4>
          <fieldset disabled={busy || dirty}>
            {contextKinds.map((kind) => (
              <label className="trace-field" key={kind}>
                {kind === "grade"
                  ? "성적"
                  : kind === "attendance"
                    ? "출결"
                    : kind === "narrative"
                      ? "세특"
                      : kind}{" "}
                JSON
                <textarea
                  rows={3}
                  data-local-analysis-context={kind}
                  value={contexts[kind] ?? ""}
                  onChange={(e) => {
                    if (!canAct(stamp)) return;
                    const next = e.target.value || null;
                    publishContexts((previous) =>
                      next === previous[kind] ? previous : { ...previous, [kind]: next },
                    );
                  }}
                />
              </label>
            ))}
            <button
              type="button"
              className="trace-button"
              onClick={() => {
                if (!canAct(stamp)) return;
                const capturedContexts = live.current.contexts;
                let next: Awaited<ReturnType<typeof compute>>;
                void perform(
                  async () => {
                    next = await compute(candidate, scope, capturedContexts);
                    return candidate;
                  },
                  "로컬 후보를 불러왔습니다. 원문을 대조하세요.",
                  () => setResults(next),
                );
              }}
            >
              분석
            </button>
          </fieldset>
          {results && (
            <>
              <LocalAnalysisResults
                results={results}
                blocks={candidate.blocks}
                navigationDisabled={busy || dirty}
                onNavigate={navigate}
              />
              <details>
                <summary>상세 데이터 (JSON)</summary>
                <pre data-local-analysis-results>{JSON.stringify(results, null, 2)}</pre>
              </details>
            </>
          )}
          {navigationError && <p role="status">이동 불가 (참조 주소 미확인)</p>}
          {candidate.blocks[selected] && (
            <div ref={editorRef} role="region" tabIndex={-1} aria-label="추출 근거 입력">
              <h4>추출 근거 입력</h4>
              <BlockEditor
                key={candidate.contentDigest + ":" + selected + ":" + (navigation?.sequence ?? 0)}
                block={candidate.blocks[selected]}
                initialCell={navigation?.blockIndex === selected ? navigation.cellIndex : 0}
                initialRange={navigation?.blockIndex === selected ? navigation.range : null}
                disabled={busy}
                onDirty={(next) => {
                  if (!canAct(stamp, true)) return;
                  live.current = { ...live.current, dirty: next };
                  setDirty(next);
                  setNavigationError(false);
                  if (next) setResults(null);
                }}
                seen={candidate.seenBlocks.includes(candidate.blocks[selected].id)}
                apply={(json) => {
                  if (!canAct(stamp, true)) return;
                  void perform(
                    () => editLocalBlock(candidate, candidate.blocks[selected].id, json),
                    "내용을 수정했습니다. 직접 확인 표시를 초기화했습니다.",
                    undefined,
                    { retainEditorUntilSuccess: true },
                  );
                }}
                mark={() => {
                  if (!canAct(stamp)) return;
                  void perform(
                    () => markLocalBlock(candidate, candidate.blocks[selected].id),
                    "이 블록의 직접 확인 표시를 기록했습니다. 신원·출처 자동 검증과는 다릅니다.",
                    undefined,
                    { retainEditorUntilSuccess: true },
                  );
                }}
              />
            </div>
          )}
        </>
      )}
    </details>
  );
}
const contextCopy = {
  title: "성적·출결 간편 분석 설정",
  gradeStart: "성적 분석 설정하기",
  attendanceStart: "출결 분석 표 선택하기",
  curriculumLabel: "적용 교육과정",
  curriculumUnknown: "미확인 (직접 확인 필요)",
  tableLabel: "성적표 종류 (추출된 표 기준)",
  tableNone: "선택 안 함",
  main: "일반교과",
  career: "진로선택",
  sports: "체육·예술",
  liberal: "교양",
  attendanceSelected: "출결 분석 대상으로 선택됨",
  advancedTitle: "고급 JSON 설정 (세특·복합·이어짐 포함)",
  uneditableMessage:
    "고급 JSON에 형식이 맞지 않거나 간편 설정에서 지원하지 않는 항목이 있어 간편 선택이 잠겼습니다. 입력한 고급 JSON 내용은 그대로 유지됩니다.",
  resetGrade: "성적 설정만 비우고 새로 시작",
  resetAttendance: "출결 설정만 비우고 새로 시작",
  changeHint:
    "설정을 변경하면 이전 분석 결과는 지워집니다. 변경 후 '분석'을 다시 눌러 주세요. (추출된 표·다른 설정·저장된 초안은 자동 변경되지 않음)",
  verificationHint:
    "이 선택은 분석을 위한 임시 설정이며, 추출 내용·학생 신원 최종 승인이나 자동 저장·자동 분석 실행을 의미하지 않습니다.",
};
type ResetExpectation = { raw: string | null };

function LocalContextForm({
  kind,
  raw,
  blocks,
  disabled,
  prepareReset,
  onAction,
}: {
  kind: LocalContextFormKind;
  raw: string | null;
  blocks: readonly LocalBlock[];
  disabled: boolean;
  prepareReset: () => ResetExpectation | null;
  onAction: (action: LocalContextFormAction, expected?: ResetExpectation) => boolean;
}) {
  const view = readLocalContextForm(raw, kind, blocks);
  const [prompt, setPrompt] = useState<ResetExpectation | null>(null);
  const resetLabel = kind === "grade" ? contextCopy.resetGrade : contextCopy.resetAttendance;
  return (
    <section data-local-context-form={kind}>
      <h4>{kind === "grade" ? contextCopy.gradeStart : contextCopy.attendanceStart}</h4>
      {view.status === "empty" && (
        <button
          type="button"
          className="trace-button"
          data-local-context-start={kind}
          disabled={disabled}
          onClick={() => {
            if (!disabled) onAction({ type: "reset" }, { raw: null });
          }}
        >
          {kind === "grade" ? contextCopy.gradeStart : contextCopy.attendanceStart}
        </button>
      )}
      {view.status === "locked" && <p>{contextCopy.uneditableMessage}</p>}
      {view.status !== "empty" && (
        <button
          type="button"
          className="trace-button"
          data-local-context-reset={kind}
          disabled={disabled}
          onClick={() => {
            if (disabled) return;
            const latest = prepareReset();
            if (latest) setPrompt(latest);
          }}
        >
          {resetLabel}
        </button>
      )}
      {prompt && (
        <div>
          <p>{resetLabel}?</p>
          <button
            type="button"
            className="trace-button"
            data-local-context-confirm={kind}
            disabled={disabled}
            onClick={() => {
              if (disabled || !prepareReset()) return;
              onAction({ type: "reset" }, prompt);
              setPrompt((current) => (current === prompt ? null : current));
            }}
          >
            확인
          </button>{" "}
          <button
            type="button"
            className="trace-button"
            data-local-context-cancel={kind}
            disabled={disabled}
            onClick={() => {
              if (disabled || !prepareReset()) return;
              setPrompt((current) => (current === prompt ? null : current));
            }}
          >
            취소
          </button>
        </div>
      )}
      {view.status === "ready" && (
        <fieldset disabled={disabled}>
          {kind === "grade" && (
            <label className="trace-field">
              {contextCopy.curriculumLabel}
              <select
                data-local-context-curriculum
                value={"curriculum" in view ? (view.curriculum ?? "") : ""}
                onChange={(e) => {
                  const value = e.currentTarget.value;
                  if (disabled || !["", "2015", "2022"].includes(value)) return;
                  onAction({
                    type: "curriculum",
                    value: value === "" ? null : value === "2015" ? 2015 : 2022,
                  });
                }}
              >
                <option value="">{contextCopy.curriculumUnknown}</option>
                <option value="2015">2015</option>
                <option value="2022">2022</option>
              </select>
            </label>
          )}
          {blocks
            .filter((block) => block.type === "table")
            .map((block) => {
              const source = JSON.parse(block.json) as { table: { cells: { text: string }[][] } };
              const preview = source.table.cells
                .slice(0, 3)
                .map((row) =>
                  row.slice(0, 3).map((cell) => localDisplayText(cell.text.slice(0, 80))),
                );
              return (
                <div key={block.id}>
                  <label className="trace-field">
                    {kind === "grade" ? contextCopy.tableLabel : contextCopy.attendanceStart}
                    {" · "}
                    {block.page}쪽 · {localDisplayText(block.id)}
                    <select
                      data-local-context-table={block.id}
                      value={view.tableKinds[block.id] ?? ""}
                      onChange={(e) => {
                        const value = e.currentTarget.value;
                        if (disabled) return;
                        if (value === "") {
                          onAction({ type: "table", blockId: block.id, value: null });
                        } else if (
                          kind === "grade" &&
                          (value === "main" ||
                            value === "career" ||
                            value === "sports" ||
                            value === "liberal")
                        ) {
                          onAction({ type: "table", blockId: block.id, value });
                        } else if (kind === "attendance" && value === "attendance") {
                          onAction({ type: "table", blockId: block.id, value });
                        }
                      }}
                    >
                      <option value="">{contextCopy.tableNone}</option>
                      {kind === "grade" ? (
                        (["main", "career", "sports", "liberal"] as const).map((value) => (
                          <option key={value} value={value}>
                            {contextCopy[value]}
                          </option>
                        ))
                      ) : (
                        <option value="attendance">{contextCopy.attendanceSelected}</option>
                      )}
                    </select>
                  </label>
                  <div style={{ overflowX: "auto" }}>
                    <table>
                      <tbody>
                        {preview.map((row, r) => (
                          <tr key={r}>
                            {row.map((text, c) => (
                              <td
                                key={c}
                                style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}
                              >
                                {text}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              );
            })}
        </fieldset>
      )}
    </section>
  );
}

function BlockEditor({
  block,
  initialCell,
  initialRange,
  disabled,
  seen,
  apply,
  mark,
  onDirty,
}: {
  block: LocalBlock;
  initialCell: number;
  initialRange: LocalAnalysisRange | null;
  disabled: boolean;
  seen: boolean;
  apply: (json: string) => void;
  mark: () => void;
  onDirty: (dirty: boolean) => void;
}) {
  const raw = JSON.parse(block.json);
  const cells: { row: number; col: number; text: string }[] =
    raw.type === "table"
      ? raw.table.cells.flatMap((row: { text: string }[], r: number) =>
          row.map((c, col) => ({ row: r, col, text: c.text })),
        )
      : [];
  const [cell, setCell] = useState(initialCell);
  const [range, setRange] = useState(initialRange);
  const original: string = cells.length
    ? cells[cell].text
    : typeof raw.text === "string"
      ? raw.text
      : "";
  const [value, setValue] = useState(original);
  const parts = range ? splitLocalAnalysisText(value, range) : null;
  const editable = block.support === "raw" && (cells.length > 0 || typeof raw.text === "string");
  const dirty = value !== original;
  return (
    <div>
      <p>
        {block.page}쪽 · 원문 위치 미검증 · {seen ? "직접 확인 표시 있음" : "직접 확인 표시 없음"}
      </p>
      {cells.length > 0 && (
        <label className="trace-field">
          표 항목
          <select
            aria-label="표 항목"
            value={cell}
            disabled={disabled || dirty}
            onChange={(e) => {
              const i = Number(e.target.value);
              setCell(i);
              setRange(null);
              setValue(cells[i].text);
              onDirty(false);
            }}
          >
            {cells.map((c, i) => (
              <option key={i} value={i}>
                {c.row + 1}행 · {c.col + 1}열
              </option>
            ))}
          </select>
        </label>
      )}
      {editable ? (
        <>
          <label className="trace-field">
            추출 내용
            <textarea
              aria-label="추출 내용"
              rows={8}
              value={value}
              disabled={disabled}
              onChange={(e) => {
                setValue(e.target.value);
                setRange(null);
                onDirty(e.target.value !== original);
              }}
              style={{ unicodeBidi: "plaintext" }}
            />
          </label>
          <pre
            style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}
            aria-label="표시 문자 확인"
          >
            {parts ? (
              <>
                {localDisplayText(parts.before)}
                <mark data-local-highlight>{localDisplayText(parts.selected)}</mark>
                {localDisplayText(parts.after)}
              </>
            ) : (
              localDisplayText(value)
            )}
          </pre>
          <button
            type="button"
            className="trace-button"
            disabled={disabled || !dirty}
            onClick={() => {
              const edited = JSON.parse(block.json);
              if (cells.length) {
                const c = cells[cell];
                edited.table.cells[c.row][c.col].text = value;
              } else edited.text = value;
              apply(JSON.stringify(edited));
            }}
          >
            수정 적용
          </button>{" "}
        </>
      ) : (
        <pre style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
          {localDisplayText(block.json)}
        </pre>
      )}
      <button
        type="button"
        className="trace-button"
        disabled={disabled || dirty || seen}
        onClick={mark}
      >
        이 블록 직접 확인 표시
      </button>
    </div>
  );
}
