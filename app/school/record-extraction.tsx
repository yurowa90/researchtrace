"use client";
import { warningProgress, type WarningTarget } from "./extraction-warning-progress";
import "./record-extraction.css";
import { LocalCandidateReview } from "./local-candidate-review";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { recordPdfBlock } from "@/lib/trace/record-extract/readiness";
import type { Attachment, Student } from "@/lib/trace/model";
import type { ReviewDataV2, ReviewView } from "@/lib/trace/review-model";
import { parseStudentNumber } from "@/lib/trace/student-number";
import {
  browserRecordSession,
  type BrowserRecordSession,
} from "@/lib/trace/record-extract/browser";
import {
  extractionRows,
  requiredExtractionFields,
  requiredSampleRows,
  warningConfirmationKeys,
  extractionCandidateDigest,
  removedExtractionRows,
  remarkAcknowledgementKeys,
  changedRemarkRows,
} from "@/lib/trace/record-extract/review";
import { warningGroup, warningLabels, warningAdvice } from "@/lib/trace/record-extract/warnings";
import { reviewDataSchema } from "@/lib/trace/record-extract/schemas";
import type { ParseResult } from "@/lib/trace/record-extract/parse";
import type { SourceRef } from "@/lib/trace/record-extract/types";
import type { buildDiagnostics } from "@/lib/trace/record-extract/diagnostics";

const kinds = ["grades", "attendance", "activities"] as const;
const labels: Record<string, string> = {
  grades: "교과 성적",
  attendance: "출결",
  activities: "활동 기록",
  grade: "학년",
  semester: "학기",
  subject: "과목",
  subjectGroup: "교과군",
  credits: "학점·단위",
  scale: "성적 체계",
  rank: "석차등급",
  achievement: "성취도",
  rawScore: "원점수",
  subjectMean: "과목평균",
  stdDev: "표준편차",
  enrollmentCount: "수강자수",
  creditUnit: "단위 종류",
  schoolYear: "학년도",
  major: "주요교과",
  recommended: "권장과목",
  core: "핵심과목",
  schoolDays: "수업일수",
  illness: "질병",
  unexcused: "미인정",
  other: "기타",
  late: "지각",
  early: "조퇴",
  missed: "결과",
  absence: "결석",
  note: "출결 메모",
  kind: "기록 종류",
  area: "활동 영역",
  originalArea: "원문 영역",
  hours: "이수시간",
  text: "기록 내용",
  byReason: "사유별 출결",
  achievementDistribution: "성취도 분포",
};
const choices: Record<string, string[]> = {
  scale: ["rank9", "rank5", "achievement"],
  kind: ["creative", "subject", "individual", "behavior"],
  creditUnit: ["", "unit", "credit"],
};
const reviewLabels = { ...warningLabels, remark: "성적 비고" };
const choiceLabels: Record<string, string> = {
  rank9: "9등급",
  rank5: "5등급",
  achievement: "성취도",
  creative: "창체",
  subject: "과목별 세특",
  individual: "개인별 세특",
  behavior: "행특",
  unit: "단위",
  credit: "학점",
};
const numeric = new Set([
  "grade",
  "semester",
  "credits",
  "rank",
  "rawScore",
  "subjectMean",
  "stdDev",
  "enrollmentCount",
  "schoolYear",
  "hours",
  "schoolDays",
  "illness",
  "unexcused",
  "other",
  "late",
  "early",
  "missed",
  "A",
  "B",
  "C",
  "D",
  "E",
]);
function objectRow(data: ReviewDataV2, key: string) {
  return extractionRows(data).find((entry) => entry.key === key)?.row as unknown as Record<
    string,
    unknown
  >;
}
function cell(data: ReviewDataV2, path: string) {
  const [kind, id, ...parts] = path.split("/");
  let value: unknown = objectRow(data, `${kind}/${id}`);
  for (const part of parts) value = (value as Record<string, unknown>)[part];
  return value;
}
type Props = {
  student: Student;
  file: Attachment;
  viewerId: string;
  directoryRevision: number;
  studentRevision: number;
  onAccessLost: (expired: boolean) => void;
  reload: () => Promise<void>;
};
type Candidate = ParseResult & {
  originalKinds: string[];
  diagnostics: ReturnType<typeof buildDiagnostics>;
  current: ReviewView;
};
// Survives panel unmounts so reopening cannot overlap prior PDF disposal.
let disposalBarrier: Promise<void> = Promise.resolve();
function disposeSession(previous: BrowserRecordSession | null): Promise<void> {
  if (previous)
    disposalBarrier = Promise.all([disposalBarrier, previous.destroy()]).then(() => undefined);
  return disposalBarrier;
}
export function RecordExtraction(props: Props) {
  const [open, setOpen] = useState(false);
  const block = recordPdfBlock(props.file);
  return open ? (
    <ExtractionPanel {...props} close={() => setOpen(false)} />
  ) : (
    <>
      {block && <p>{block}</p>}
      <button type="button" className="trace-button" onClick={() => setOpen(true)}>
        성적·활동 추출
      </button>
    </>
  );
}
function ExtractionPanel({
  student,
  file,
  viewerId,
  directoryRevision,
  studentRevision,
  onAccessLost,
  reload,
  close,
}: Props & { close: () => void }) {
  const [curriculum, setCurriculum] = useState<2015 | 2022>(2022);
  const [candidate, setCandidate] = useState<Candidate | null>(null);
  const [confirmed, setConfirmed] = useState<string[]>([]),
    [warnings, setWarnings] = useState<string[]>([]),
    [samples, setSamples] = useState<string[]>([]),
    [excluded, setExcluded] = useState<string[]>([]),
    [cleared, setCleared] = useState<string[]>([]);
  const [removalApproval, setRemovalApproval] = useState<{
    binding: string;
    kinds: string[];
  } | null>(null);
  const [requiredSamples, setRequiredSamples] = useState<string[]>([]);
  const [remarkKeys, setRemarkKeys] = useState<{ binding: string; keys: string[] }>({
    binding: "",
    keys: [],
  });
  const [identity, setIdentity] = useState(false),
    [busy, setBusy] = useState(false),
    [cleanupWaiting, setCleanupWaiting] = useState(false),
    [saving, setSaving] = useState(false),
    [error, setError] = useState("");
  const [page, setPage] = useState(1),
    [highlight, setHighlight] = useState<SourceRef | undefined>();
  const canvas = useRef<HTMLCanvasElement>(null),
    session = useRef<BrowserRecordSession | null>(null),
    previewSession = useRef<BrowserRecordSession | null>(null),
    requestGeneration = useRef(0),
    alive = useRef(true),
    running = useRef(false),
    postInFlight = useRef(false);
  const warningId = useId();
  const warningInputs = useRef(new Map<string, HTMLInputElement>());
  const panel = useRef<HTMLElement>(null);
  const originalRows = useRef(new Map<string, Record<string, unknown>>());
  const setCanvas = useCallback((element: HTMLCanvasElement | null) => {
    if (canvas.current && canvas.current !== element) {
      const previous = canvas.current;
      const release = () => {
        previous.width = 0;
        previous.height = 0;
      };
      const closing = disposeSession(previewSession.current);
      previewSession.current = null;
      void closing.then(release, release);
    }
    canvas.current = element;
  }, []);
  const abort = useRef<AbortController | null>(null),
    receipt = useRef<{ digest: string; id: string } | null>(null);
  useEffect(() => {
    alive.current = true;
    const requests = requestGeneration;
    return () => {
      alive.current = false;
      requests.current++;
      abort.current?.abort();
      void disposeSession(session.current).catch(() => undefined);
      session.current = null;
      originalRows.current.clear();
      setCanvas(null);
    };
  }, [setCanvas]);
  useEffect(() => {
    let active = true;
    const generation = requestGeneration.current,
      currentSession = session.current;
    const current = () =>
      active &&
      alive.current &&
      requestGeneration.current === generation &&
      session.current === currentSession;
    if (candidate)
      void requiredSampleRows(candidate.data)
        .then((rows) => {
          if (current()) setRequiredSamples(rows);
        })
        .catch(() => {
          if (current()) setRequiredSamples([]);
        });
    return () => {
      active = false;
    };
  }, [candidate]);
  const remarkBinding = JSON.stringify({
    data: candidate?.data,
    baseDataRevision: candidate?.current.dataRevision,
  });
  useEffect(() => {
    let active = true;
    if (candidate?.data.extractionProvenance) {
      const input = {
        ...candidate.data.extractionProvenance,
        baseDataRevision: candidate.current.dataRevision,
      };
      void remarkAcknowledgementKeys(candidate.data, input)
        .then((keys) => {
          if (active) {
            setRemarkKeys({ binding: remarkBinding, keys });
            setWarnings((previous) =>
              previous.filter((key) => !key.startsWith("remark/") || keys.includes(key)),
            );
          }
        })
        .catch(() => {
          if (active) setRemarkKeys({ binding: "", keys: [] });
        });
    }
    return () => {
      active = false;
    };
  }, [candidate, remarkBinding]);
  useEffect(() => {
    if (!candidate || !session.current || !canvas.current) return;
    let active = true;
    const currentSession = session.current,
      generation = requestGeneration.current;
    previewSession.current = currentSession;
    const preview = canvas.current;
    void currentSession
      .render(preview, page, highlight)
      .then(() => {
        const container = preview.parentElement;
        if (!active || !highlight || !container || canvas.current !== preview) return;
        const [, y, , height] = highlight.bbox;
        container.scrollTop = (y + height / 2) * preview.clientHeight - container.clientHeight / 2;
      })
      .catch(() => {
        if (
          active &&
          alive.current &&
          requestGeneration.current === generation &&
          session.current === currentSession
        )
          setError("원문을 그리지 못했습니다. 추출을 취소한 뒤 다시 읽으세요.");
      });
    return () => {
      active = false;
    };
  }, [candidate, page, highlight]);
  const toggle = (
    list: string[],
    setter: (value: string[]) => void,
    key: string,
    checked: boolean,
  ) => setter(checked ? [...new Set([...list, key])] : list.filter((item) => item !== key));
  const readBlock = recordPdfBlock(file);
  const reasonId = useId();
  async function read() {
    if (readBlock || running.current || !alive.current) return;
    running.current = true;
    const generation = ++requestGeneration.current;
    setBusy(true);
    setError("");
    setCandidate(null);
    setConfirmed([]);
    setWarnings([]);
    setSamples([]);
    setRequiredSamples([]);
    setExcluded([]);
    setCleared([]);
    setRemovalApproval(null);
    setIdentity(false);
    receipt.current = null;
    originalRows.current.clear();
    const previous = session.current;
    session.current = null;
    let currentSession: BrowserRecordSession | null = null;
    const controller = new AbortController();
    abort.current = controller;
    const currentRequest = () =>
      alive.current &&
      requestGeneration.current === generation &&
      abort.current === controller &&
      !controller.signal.aborted &&
      session.current === currentSession;
    try {
      setCleanupWaiting(true);
      try {
        await disposeSession(previous);
      } finally {
        if (currentRequest()) setCleanupWaiting(false);
      }
      if (!currentRequest()) return;
      currentSession = browserRecordSession(student.id, file, (expired) => {
        if (currentRequest()) onAccessLost(expired);
      });
      session.current = currentSession;
      const response = await fetch(
        "/api/trace/review?" + new URLSearchParams({ student: student.id }),
        { cache: "no-store", signal: controller.signal },
      );
      if (!currentRequest()) return;
      if ([401, 403, 404].includes(response.status)) return onAccessLost(response.status === 401);
      if (!response.ok) throw new Error("현재 자료와 관리자 권한을 확인하지 못했습니다.");
      const current = (await response.json()) as ReviewView;
      if (!currentRequest()) return;
      if (
        current.viewer.id !== viewerId ||
        current.viewer.role !== "admin" ||
        current.student.id !== student.id
      )
        return onAccessLost(false);
      if (
        current.maintenance ||
        current.readOnly ||
        current.directoryRevision !== directoryRevision
      )
        throw new Error("학생·권한·명부 판본이 변경되었습니다. 학생 화면을 새로 불러오세요.");
      const placement = parseStudentNumber(student.number);
      if (!placement)
        throw new Error("학생 학번에서 학급과 번호를 확인할 수 없습니다. 명부를 먼저 확인하세요.");
      const result = await currentSession.read({
        studentId: student.id,
        attachmentId: file.id,
        sha256: file.sha256,
        extractorVersion: "TRACE-extract-2",
        layoutVersion: "TRACE-auto-2",
        curriculum,
        expectedIdentity: { name: student.name, ...placement },
      });
      if (!currentRequest()) return;
      result.data.sourceVersion = [
        `${file.year}학년도`,
        result.data.extractionProvenance?.extractorVersion,
      ]
        .filter(Boolean)
        .join(" · ");
      result.data.courseBasis = current.data.courseBasis || result.data.courseBasis;
      originalRows.current = new Map(
        extractionRows(result.data).map(({ key, row }) => [
          key,
          structuredClone(row) as unknown as Record<string, unknown>,
        ]),
      );
      setPage(1);
      setHighlight(undefined);
      setCandidate({
        ...result,
        current,
        originalKinds: result.data.activities.map((a) => a.kind),
      });
    } catch (problem) {
      if (currentRequest())
        setError(
          problem instanceof Error
            ? problem.message
            : "PDF를 읽지 못했습니다. CSV 양식을 이용하세요.",
        );
    } finally {
      if (currentRequest()) {
        running.current = false;
        setBusy(false);
      }
    }
  }
  const fields = candidate ? requiredExtractionFields(candidate.data) : [];
  const currentRemarkKeys = remarkKeys.binding === remarkBinding ? remarkKeys.keys : [];
  // Generic warning controls must never include row-bound remark acknowledgements.
  const warningKeys = candidate ? warningConfirmationKeys(candidate) : [];
  const progress = warningProgress(
    candidate?.issues ?? [],
    candidate?.originalKinds ?? [],
    currentRemarkKeys,
    warnings,
  );
  const allWarningKeys = [...warningKeys, ...currentRemarkKeys];
  const pendingFields = fields.length - confirmed.length;
  const pendingSamples = requiredSamples.length - samples.length;
  const pendingIdentity = candidate?.identity === "matched" && !identity;
  const changedRemarks = candidate ? changedRemarkRows(candidate.current.data, candidate.data) : [];
  const clearKinds = candidate
    ? kinds.filter(
        (kind) => candidate.current.data[kind].length > 0 && !candidate.data[kind].length,
      )
    : [];
  const removedRows = candidate
    ? removedExtractionRows(candidate.current.data, candidate.data)
    : [];
  const removalKinds = kinds.filter((kind) =>
    removedRows.some((key) => key.startsWith(kind + "/")),
  );
  const removalBinding = JSON.stringify({
    baseDataRevision: candidate?.current.dataRevision,
    removedRows,
  });
  const approvedRemovalKinds =
    removalApproval?.binding === removalBinding ? removalApproval.kinds : [];
  const removalLabels: Record<string, string> = {
    grades: "성적",
    attendance: "출결",
    activities: "활동",
  };
  const validity = candidate ? reviewDataSchema.safeParse(candidate.data) : null;
  const validationMessage =
    validity && !validity.success
      ? validity.error.issues
          .map(
            (issue) =>
              `${issue.path.map((part) => labels[String(part)] || part).join(" / ")}: ${issue.message}`,
          )
          .join(" · ")
      : "";
  const reviewed =
    !!candidate &&
    candidate.identity === "matched" &&
    identity &&
    validity?.success &&
    !candidate.issues.some((issue) => issue.severity === "blocking") &&
    fields.length > 0 &&
    fields.every((field) => confirmed.includes(field)) &&
    warningKeys.every((key) => warnings.includes(key)) &&
    currentRemarkKeys.every((key) => warnings.includes(key)) &&
    currentRemarkKeys.length === candidate.data.grades.filter((row) => row.remarkState).length &&
    requiredSamples.length > 0 &&
    requiredSamples.every((key) => samples.includes(key)) &&
    clearKinds.every((kind) => cleared.includes(kind)) &&
    removalKinds.every((kind) => approvedRemovalKinds.includes(kind));
  const extraction = candidate?.data.extractionProvenance
    ? {
        directoryRevision,
        studentRevision,
        baseDataRevision: candidate.current.dataRevision,
        attachmentId: file.id,
        sha256: file.sha256,
        extractorVersion: candidate.data.extractionProvenance.extractorVersion,
        layoutVersion: candidate.data.extractionProvenance.layoutVersion,
        candidateDigest: "x".repeat(43),
        issues: candidate.issues,
        review: {
          identityConfirmed: true as const,
          confirmedFields: confirmed,
          acknowledgedWarnings: warnings.filter((key) => allWarningKeys.includes(key)),
          sampledRows: samples,
          excludedRows: excluded,
          removedRows: removedRows.filter((key) =>
            approvedRemovalKinds.includes(key.split("/")[0]),
          ),
        },
      }
    : null;
  const approximateBytes =
    candidate && extraction
      ? new TextEncoder().encode(
          JSON.stringify({
            studentId: student.id,
            requestId: "x".repeat(36),
            action: "saveData",
            input: {
              revision: candidate.current.dataRevision,
              data: candidate.data,
              clearKinds,
              extraction,
            },
          }),
        ).byteLength
      : 0;
  function edit(path: string, value: unknown) {
    if (!candidate) return;
    const data = structuredClone(candidate.data);
    const [kind, id, ...parts] = path.split("/");
    const row = objectRow(data, `${kind}/${id}`);
    let target = row;
    for (const part of parts.slice(0, -1)) target = target[part] as Record<string, unknown>;
    target[parts.at(-1)!] = value;
    const states = row.valueStates as Record<string, string> | undefined;
    const original = originalRows.current.get(`${kind}/${id}`);
    if (states && parts.length === 1 && parts[0] in states) {
      const field = parts[0];
      const originalState = (original?.valueStates as Record<string, string> | undefined)?.[field];
      states[field] =
        value === null || value === ""
          ? original &&
            (original[field] === null || original[field] === "" || original[field] === undefined)
            ? originalState || "missing"
            : "missing"
          : "value";
    }
    if (kind === "attendance" && parts[0] === "grade" && original) {
      originalRows.current.delete(`${kind}/${id}`);
      originalRows.current.set(`${kind}/${value}`, original);
    }
    setCandidate({ ...candidate, data });
    const validFields = new Set(requiredExtractionFields(data));
    setConfirmed((current) => current.filter((key) => key !== path && validFields.has(key)));
    setSamples([]);
    setRequiredSamples([]);
    setWarnings([]);
    setRemovalApproval(null);
    receipt.current = null;
  }
  function exclude(key: string) {
    if (!candidate) return;
    const data = structuredClone(candidate.data);
    const [kind, id] = key.split("/");
    if (kind === "grades") data.grades = data.grades.filter((row) => row.id !== id);
    else if (kind === "attendance")
      data.attendance = data.attendance.filter((row) => String(row.grade) !== id);
    else data.activities = data.activities.filter((row) => row.id !== id);
    setCandidate({
      ...candidate,
      data,
      issues: candidate.issues.filter(
        (issue) =>
          issue.severity === "blocking" ||
          (issue.path !== key && !issue.path.startsWith(key + "/")),
      ),
    });
    setExcluded([...excluded, key]);
    setConfirmed(confirmed.filter((field) => !field.startsWith(key + "/")));
    setWarnings([]);
    setSamples([]);
    setRequiredSamples([]);
    setRemovalApproval(null);
    receipt.current = null;
  }
  async function save() {
    if (!reviewed || !candidate || !extraction || running.current || approximateBytes > 1_000_000)
      return;
    running.current = true;
    const generation = requestGeneration.current,
      controller = abort.current;
    let currentSession = session.current;
    const currentRequest = () =>
      alive.current &&
      requestGeneration.current === generation &&
      abort.current === controller &&
      !controller?.signal.aborted &&
      session.current === currentSession;
    setBusy(true);
    setError("");
    try {
      const boundExtraction = {
        ...extraction,
        candidateDigest: await extractionCandidateDigest(candidate.data, extraction),
      };
      if (!currentRequest()) return;
      const payload = {
        studentId: student.id,
        action: "saveData",
        input: {
          revision: candidate.current.dataRevision,
          data: candidate.data,
          clearKinds,
          extraction: boundExtraction,
        },
      };
      const digest = JSON.stringify(payload);
      if (receipt.current?.digest !== digest) receipt.current = { digest, id: crypto.randomUUID() };
      const body = JSON.stringify({ ...payload, requestId: receipt.current.id });
      if (new TextEncoder().encode(body).byteLength > 1_000_000)
        throw new Error("확인 항목을 포함한 저장 내용이 1MB 상한을 넘습니다.");
      if (!currentRequest()) return;
      postInFlight.current = true;
      setSaving(true);
      const response = await fetch("/api/trace/review", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
        cache: "no-store",
      });
      if (!currentRequest()) return;
      // A revoked session can return an empty body. Drop private content before parsing.
      if ([401, 403, 404].includes(response.status)) return onAccessLost(response.status === 401);
      if (response.status === 409) {
        setConfirmed([]);
        setIdentity(false);
        setRemovalApproval(null);
      }
      const result = (await response.json()) as { saved?: boolean; error?: string };
      if (!currentRequest()) return;
      if (!response.ok || result.saved !== true) {
        throw new Error(
          result.error || "반영 결과를 확인하지 못했습니다. 같은 내용으로 다시 반영할 수 있습니다.",
        );
      }
      await disposeSession(currentSession);
      if (!currentRequest()) return;
      session.current = null;
      currentSession = null;
      originalRows.current.clear();
      setCandidate(null);
      await reload();
      if (currentRequest()) close();
    } catch (problem) {
      if (currentRequest())
        setError(problem instanceof Error ? problem.message : "반영하지 못했습니다.");
    } finally {
      if (currentRequest()) {
        postInFlight.current = false;
        running.current = false;
        setBusy(false);
        setSaving(false);
      }
    }
  }
  const source = (ref: SourceRef) => {
    setPage(ref.page);
    setHighlight({ ...ref });
  };
  const bindWarning = (key: string) => (input: HTMLInputElement | null) => {
    if (input) warningInputs.current.set(key, input);
    else warningInputs.current.delete(key);
  };
  function focusCheck(input?: HTMLInputElement | null, ref?: SourceRef) {
    if (!input || input.matches(":disabled")) return;
    if (ref) source(ref);
    input.focus({ preventScroll: true });
    input.scrollIntoView({ block: "center" });
  }
  function findPending(kind: "identity" | "confirm" | "sample") {
    // Follow the visible row order, not the sorted validation keys. Moving never checks a box.
    const attribute = "data-extract-" + kind;
    const input = panel.current?.querySelector<HTMLInputElement>(
      `input[${attribute}]:not(:checked):enabled`,
    );
    if (!input || !candidate) return;
    if (kind === "identity") {
      setPage(1);
      setHighlight(undefined);
      canvas.current?.parentElement?.scrollTo(0, 0);
      focusCheck(input);
      return;
    }
    const rowKey = input.getAttribute(attribute)?.split("/").slice(0, 2).join("/");
    const entry = extractionRows(candidate.data).find(({ key }) => key === rowKey);
    focusCheck(input, entry?.row.sourceRef?.[0]);
  }
  function warningLink(target?: WarningTarget, groupLabel?: string) {
    if (!target) return null;
    return (
      <button
        type="button"
        className="trace-button"
        disabled={busy}
        aria-label={
          groupLabel
            ? `${groupLabel} 미확인 항목으로 이동${target.source ? " · " + target.source.page + "쪽" : ""}`
            : undefined
        }
        onClick={() => focusCheck(warningInputs.current.get(target.key), target.source)}
      >
        {groupLabel ? "미확인 항목으로 이동" : "다음 미확인 경고"}
        {target.source && ` · ${target.source.page}쪽`}
      </button>
    );
  }
  return (
    <section ref={panel} role="region" aria-label="학생부 추출 검토" className="trace-card">
      <h3>학생부 추출 검토</h3>
      <LocalCandidateReview viewerId={viewerId} studentId={student.id} />
      <p>
        초안은 현재 화면에만 유지되며 새로고침·학생 전환·취소 시 사라집니다. 원문 대조를 마친 자료만
        교사 화면에 반영하세요.
      </p>
      <label className="trace-field">
        교육과정
        <select
          aria-label="교육과정"
          value={curriculum}
          disabled={busy || !!candidate}
          onChange={(e) => setCurriculum(Number(e.target.value) as 2015 | 2022)}
        >
          <option value="2015">2015 교육과정</option>
          <option value="2022">2022 교육과정</option>
        </select>
      </label>
      <p id={reasonId}>
        {readBlock
          ? readBlock +
            " 원본은 그대로 보관됩니다. 로컬 후보 검수는 별도로 만든 JSON 초안만 확인하며, 이 PDF를 변환하거나 학교 자료에 반영하지 않습니다."
          : "글자층이 있는 40쪽 이하의 PDF를 읽습니다. 제한 시간은 60초이며, 원문을 확인한 뒤 반영하세요."}
      </p>
      <button
        className="trace-button"
        type="button"
        disabled={busy || !!readBlock}
        aria-describedby={reasonId}
        onClick={() => void read()}
      >
        PDF 읽기
      </button>{" "}
      <button
        className="trace-button"
        type="button"
        disabled={saving}
        onClick={() => {
          if (postInFlight.current) return;
          alive.current = false;
          requestGeneration.current++;
          abort.current?.abort();
          void disposeSession(session.current).catch(() => undefined);
          session.current = null;
          close();
        }}
      >
        추출 취소
      </button>
      {busy && (
        <p role="status">
          {cleanupWaiting
            ? "이전 작업을 정리하는 중입니다. 잠시만 기다려 주세요."
            : "PDF 읽기 또는 자료 반영 중…"}
        </p>
      )}
      {error && (
        <p role="alert" className="trace-error">
          {error}
        </p>
      )}
      {candidate && (
        <>
          <p>
            현재 자료 v{candidate.current.dataRevision} → 검토 초안 ·{" "}
            {kinds
              .map(
                (kind) =>
                  `${labels[kind]} ${candidate.current.data[kind].length}행 → ${candidate.data[kind].length}행`,
              )
              .join(" / ")}
          </p>
          {progress.groups.size > 0 && (
            <section aria-label="경고 원인별 확인" className="trace-extraction-summary">
              <h4>경고 원인별 확인</h4>
              <p role="status">경고·비고 미확인 {progress.remaining}건</p>
              <ul>
                {Array.from(progress.groups, ([group, { total, remaining, next }]) => (
                  <li key={group}>
                    <div className="trace-toolbar">
                      <strong>
                        {reviewLabels[group]} {total}건 · 미확인 {remaining}건
                      </strong>
                      {warningLink(next, reviewLabels[group])}
                    </div>
                    {warningAdvice(group)}
                  </li>
                ))}
              </ul>
            </section>
          )}
          <p>
            원문 전체의 위치 확인은 아래 원문 버튼으로 이동합니다. 기존 자료와 같은 행도 모든 항목을
            확인하세요.
          </p>
          <label>
            <input
              type="checkbox"
              aria-label="대상 학생과 원문 신원 일치 확인"
              data-extract-identity="true"
              checked={identity}
              disabled={busy || candidate.identity !== "matched"}
              onChange={(e) => setIdentity(e.target.checked)}
            />{" "}
            대상 학생과 원문 신원 일치 확인
          </label>
          <div className="trace-grid trace-extraction-grid">
            <div className="trace-extraction-preview">
              <canvas
                ref={setCanvas}
                aria-label={`학생부 원문 ${page}쪽`}
                style={{ width: "100%", height: "auto" }}
              />
            </div>
            <div style={{ minWidth: 0 }}>
              {candidate.issues.map((issue, index) => {
                if (issue.code === "REMARK_UNRESOLVED") return null;
                const group = warningGroup(issue, candidate.originalKinds);
                const key = `${index}/${issue.code}/${issue.path}`;
                return (
                  <p
                    key={key}
                    className="trace-entry trace-extraction-issue"
                    role={issue.severity === "blocking" ? "alert" : undefined}
                  >
                    <span id={warningId + "-warning-" + index}>
                      {issue.severity === "blocking" ? "반영 중단" : warningLabels[group]}:{" "}
                      {issue.code} · {issue.path}{" "}
                      {issue.sources.map((ref, i) => (
                        <button key={i} type="button" onClick={() => source(ref)}>
                          원문 {ref.page}쪽
                        </button>
                      ))}
                    </span>
                    {issue.severity === "warning" && (
                      <label>
                        <input
                          type="checkbox"
                          ref={bindWarning(key)}
                          aria-describedby={warningId + "-warning-" + index}
                          data-extract-warning={key}
                          checked={warnings.includes(key)}
                          disabled={busy}
                          onChange={(e) => toggle(warnings, setWarnings, key, e.target.checked)}
                        />{" "}
                        {group === "masked"
                          ? "이름 가림 위치와 남은 본문을 원문에서 확인했습니다."
                          : "경고와 누락 상태를 확인했습니다."}
                      </label>
                    )}
                    {warningLink(progress.after.get(key))}
                  </p>
                );
              })}
              {extractionRows(candidate.data).map(({ key, row }, rowIndex) => (
                <fieldset
                  key={key}
                  disabled={busy}
                  data-extract-remark-changed={changedRemarks.includes(key) || undefined}
                  style={{
                    marginBottom: 16,
                    ...(changedRemarks.includes(key)
                      ? { borderColor: "#b7791f", background: "#fff9eb" }
                      : {}),
                  }}
                >
                  <legend>
                    {labels[key.split("/")[0]]} · {row.grade}학년 ·{" "}
                    {"subject" in row ? row.subject || ("area" in row ? row.area : "") : "출결"}
                  </legend>
                  <p>
                    {row.sourceRef?.map((ref, index) => (
                      <button key={index} type="button" onClick={() => source(ref)}>
                        원문 {ref.page}쪽 확인
                      </button>
                    ))}{" "}
                    <button type="button" onClick={() => exclude(key)}>
                      이 행 제외
                    </button>
                  </p>
                  {"remarkState" in row && row.remarkState === "unresolved" && (
                    <div>
                      <p id={warningId + "-remark-" + rowIndex} style={{ whiteSpace: "pre-wrap" }}>
                        {row.rawValues?.remark}
                      </p>
                      {currentRemarkKeys
                        .filter((ack) => ack.startsWith(`remark/${row.id}/`))
                        .map((ack) => (
                          <div key={ack}>
                            <label>
                              <input
                                type="checkbox"
                                ref={bindWarning(ack)}
                                aria-describedby={warningId + "-remark-" + rowIndex}
                                data-extract-remark-ack={ack}
                                checked={warnings.includes(ack)}
                                onChange={(event) =>
                                  toggle(warnings, setWarnings, ack, event.target.checked)
                                }
                              />{" "}
                              비고 원문 표기 대조 확인 · 의미 미분류
                            </label>
                            {warningLink(progress.after.get(ack))}
                          </div>
                        ))}
                    </div>
                  )}
                  {fields
                    .filter((path) => path.startsWith(key + "/"))
                    .map((path) => {
                      const field = path.split("/").at(-1)!,
                        value = cell(candidate.data, path),
                        title = path
                          .split("/")
                          .slice(2)
                          .map((part) => labels[part] || part)
                          .join(" / ");
                      return (
                        <div key={path} style={{ marginBottom: 8 }}>
                          <label className="trace-field">
                            {title}
                            {typeof value === "boolean" ? (
                              <select
                                data-extract-field={path}
                                value={String(value)}
                                onChange={(e) => edit(path, e.target.value === "true")}
                              >
                                <option value="false">포함하지 않음</option>
                                <option value="true">포함</option>
                              </select>
                            ) : choices[field] ? (
                              <select
                                data-extract-field={path}
                                value={value === null ? "" : String(value)}
                                onChange={(e) => edit(path, e.target.value || null)}
                              >
                                {choices[field].map((choice) => (
                                  <option key={choice} value={choice}>
                                    {choiceLabels[choice] || "미기재"}
                                  </option>
                                ))}
                              </select>
                            ) : field === "text" ? (
                              <textarea
                                readOnly={candidate.issues.some(
                                  (issue) => issue.path === key + "/redacted_name",
                                )}
                                rows={4}
                                data-extract-field={path}
                                value={String(value ?? "")}
                                onChange={(e) => edit(path, e.target.value)}
                              />
                            ) : (
                              <input
                                data-extract-field={path}
                                readOnly={field === "note" || field === "originalArea"}
                                type={numeric.has(field) ? "number" : "text"}
                                step="any"
                                value={value === null ? "" : String(value)}
                                placeholder="미기재"
                                onChange={(e) =>
                                  edit(
                                    path,
                                    numeric.has(field)
                                      ? e.target.value === ""
                                        ? null
                                        : Number(e.target.value)
                                      : e.target.value,
                                  )
                                }
                              />
                            )}
                          </label>
                          <label>
                            <input
                              type="checkbox"
                              data-extract-confirm={path}
                              checked={confirmed.includes(path)}
                              onChange={(e) =>
                                toggle(confirmed, setConfirmed, path, e.target.checked)
                              }
                            />{" "}
                            {title} 원문 대조 확인
                            {row.rawValues && field in row.rawValues
                              ? ` · 원문 표기: ${(row.rawValues as Record<string, string>)[field]}`
                              : ""}
                            {row.valueStates && field in row.valueStates
                              ? ` · 상태: ${(row.valueStates as Record<string, string>)[field]}`
                              : ""}
                          </label>
                        </div>
                      );
                    })}
                  {requiredSamples.includes(key) && (
                    <label>
                      <input
                        type="checkbox"
                        data-extract-sample={key}
                        checked={samples.includes(key)}
                        onChange={(e) => toggle(samples, setSamples, key, e.target.checked)}
                      />{" "}
                      지정 표본 행의 학년·학기·과목·수치를 원문과 다시 대조했습니다.
                    </label>
                  )}
                </fieldset>
              ))}
            </div>
          </div>
          {candidate.lossCodes.length > 0 && (
            <p>보존 범위 안내: {candidate.lossCodes.join(", ")}</p>
          )}
          {excluded.length > 0 && <p>제외한 행: {excluded.join(", ")}</p>}
          {removalKinds.map((kind) => (
            <fieldset key={kind} disabled={busy}>
              <legend>반영 시 제외되는 기존 {labels[kind]}</legend>
              <label>
                <input
                  type="checkbox"
                  data-extract-removal-kind={kind}
                  checked={approvedRemovalKinds.includes(kind)}
                  onChange={(e) =>
                    setRemovalApproval({
                      binding: removalBinding,
                      kinds: e.target.checked
                        ? [...new Set([...approvedRemovalKinds, kind])]
                        : approvedRemovalKinds.filter((entry) => entry !== kind),
                    })
                  }
                />{" "}
                기존 {removalLabels[kind]} 행 제외 확인 ·{" "}
                {extractionRows(candidate.current.data)
                  .filter(({ key }) => key.startsWith(kind + "/") && removedRows.includes(key))
                  .map(({ row }) =>
                    [
                      `${row.grade}학년`,
                      "semester" in row && row.semester !== null ? `${row.semester}학기` : "",
                      "subject" in row
                        ? row.subject ||
                          ("area" in row ? row.area : "") ||
                          ("kind" in row ? choiceLabels[row.kind] : "")
                        : "출결",
                    ]
                      .filter(Boolean)
                      .join(" · "),
                  )
                  .join(" / ")}
              </label>
            </fieldset>
          ))}
          {clearKinds.map((kind) => (
            <p key={kind}>
              <label>
                <input
                  type="checkbox"
                  checked={cleared.includes(kind)}
                  disabled={busy}
                  onChange={(e) => toggle(cleared, setCleared, kind, e.target.checked)}
                />{" "}
                기존 {labels[kind]} {candidate.current.data[kind].length}행을 비우는 것을
                확인했습니다.
              </label>
            </p>
          ))}
          {validationMessage && (
            <p role="alert" className="trace-error">
              입력값을 확인하세요: {validationMessage}
            </p>
          )}
          <p>
            확인 항목 {confirmed.length}/{fields.length} · 지정 표본 {samples.length}/
            {requiredSamples.length} · 저장 요청 {approximateBytes.toLocaleString()} /
            1,000,000바이트
          </p>
          {(pendingIdentity ||
            pendingFields > 0 ||
            pendingSamples > 0 ||
            progress.remaining > 0) && (
            <section aria-label="남은 검수 항목" className="trace-entry">
              <h4>남은 검수 항목</h4>
              {pendingIdentity && (
                <button
                  type="button"
                  className="trace-button"
                  disabled={busy}
                  onClick={() => findPending("identity")}
                >
                  학생 신원 확인으로 이동
                </button>
              )}
              {progress.remaining > 0 && (
                <div className="trace-toolbar">
                  미확인 경고·비고 {progress.remaining}건{warningLink(progress.first)}
                </div>
              )}
              {pendingFields > 0 && (
                <div className="trace-toolbar">
                  원문 대조 {pendingFields}건
                  <button
                    type="button"
                    className="trace-button"
                    disabled={busy}
                    onClick={() => findPending("confirm")}
                  >
                    다음 미확인 원문 항목
                  </button>
                </div>
              )}
              {pendingSamples > 0 && (
                <div className="trace-toolbar">
                  지정 표본 {pendingSamples}건
                  <button
                    type="button"
                    className="trace-button"
                    disabled={busy}
                    onClick={() => findPending("sample")}
                  >
                    다음 미확인 지정 표본
                  </button>
                </div>
              )}
            </section>
          )}
          {approximateBytes > 1_000_000 && (
            <p role="alert">
              확인 항목을 포함한 저장 요청이 1MB 상한을 넘습니다. 반영 범위를 줄이세요.
            </p>
          )}
          <button
            type="button"
            className="trace-button"
            disabled={busy || !reviewed || approximateBytes > 1_000_000}
            onClick={() => void save()}
          >
            확인한 자료 반영
          </button>
          <details>
            <summary>구조 진단</summary>
            <p>코드와 건수만 포함합니다.</p>
            <pre>{JSON.stringify(candidate.diagnostics, null, 2)}</pre>
            <button
              type="button"
              onClick={() =>
                void navigator.clipboard
                  .writeText(JSON.stringify(candidate.diagnostics))
                  .catch(() => setError("진단 복사를 허용하지 않았습니다."))
              }
            >
              구조 진단 복사
            </button>
          </details>
        </>
      )}
    </section>
  );
}
