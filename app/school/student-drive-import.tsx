"use client";

import {
  createContext,
  useContext,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { Attachment, Student } from "@/lib/trace/model";
import {
  preregistrationCandidates,
  type StudentFileStatus,
  type StudentFileSourceResult,
} from "@/lib/trace/student-files";
import { StudentRegisterPanel } from "./student-register-panel";
import "./student-drive-import.css";

const endpoint = "/api/trace/student-files";
const labels: Record<StudentFileStatus, string> = {
  exact: "정확 일치",
  name_mismatch: "이름 불일치",
  folder_mismatch: "폴더 불일치",
  no_student: "명부에 없음",
  duplicate: "중복 후보",
  imported: "가져오기 완료",
  changed: "원본 변경",
  missing: "원본 없음",
  unsupported: "지원하지 않는 파일",
  excluded: "파일명 확인",
};
type Item = StudentFileSourceResult["items"][number];
type Preview = StudentFileSourceResult;
type Scan = { id: string; year: number; status: string; stage: string; done: number };
type Capability = {
  available: boolean;
  reason?: string;
  activeScan?: Scan & { canResume: boolean };
};
const maxImportFiles = 20;
type ImportRequest = {
  requestId: string;
  sourceId: string;
  fingerprint: string;
  studentId: string;
  year: number;
  mode: "exact" | "manual";
  confirmed?: true;
};
type Queue = { requests: ImportRequest[]; done: number; revision: number; year: number };
const exact = (item: Item) => item.status === "exact" && item.folder === "match";
const reviewable = (item: Item) =>
  ["name_mismatch", "folder_mismatch", "no_student"].includes(item.status) ||
  (item.status === "exact" && item.folder === "unknown");
async function api<T>(
  query: string,
  value?: unknown,
  signal?: AbortSignal,
  url = endpoint,
): Promise<T> {
  const response = await fetch(url + query, {
    cache: "no-store",
    signal,
    ...(value === undefined
      ? {}
      : {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(value),
        }),
  });
  let result: T & { error?: string; code?: string };
  try {
    const parsed: unknown = await response.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error();
    result = parsed as T & { error?: string; code?: string };
  } catch {
    throw Object.assign(new Error("서버의 처리 결과를 확인하지 못했습니다."), {
      status: response.status >= 400 ? response.status : undefined,
    });
  }
  if (!response.ok)
    throw Object.assign(new Error(result.error || "처리하지 못했습니다."), {
      status: response.status,
      code: result.code,
    });
  return result;
}
function definitive(error: unknown) {
  const { status, code } = error as { status?: number; code?: string };
  return (
    code === "SCRIPT_OUTDATED" ||
    (status !== undefined && status >= 400 && status < 500 && ![408, 429].includes(status))
  );
}
function staleFailure(error: unknown) {
  const { status, code } = error as { status?: number; code?: string };
  return status === 409 && code !== "SCAN_INCOMPLETE";
}
function failure(error: unknown) {
  const problem = error as Error & { status?: number; code?: string };
  const codes: Record<string, string> = {
    SCAN_INCOMPLETE: "탐색을 완료한 뒤 목록을 새로 불러오세요.",
    NOT_EXACT: "후보 분류가 바뀌었습니다. 목록을 새로 불러오고 다시 확인하세요.",
    SOURCE_ATTACHED: "이미 다른 학생에게 연결된 파일입니다. 연결 상태를 확인하세요.",
    REQUEST_REUSED: "작업 번호와 요청이 다릅니다. 목록을 새로 불러오세요.",
    STALE_REQUEST: "기존 연결이 바뀌었습니다. 목록을 새로 불러오세요.",
    SCRIPT_OUTDATED: "가져오기 연결을 준비해 주세요. 현재는 PDF를 직접 등록할 수 있습니다.",
    INVALID_STATE: "탐색 상태를 확인하지 못했습니다. 연결 설정을 확인하고 다시 시도하세요.",
  };
  return codes[problem.code || ""] || problem.message || "처리하지 못했습니다.";
}

export function StudentDriveImport({
  students,
  directoryRevision,
  disabled,
  reload,
}: {
  students: Student[];
  directoryRevision: number;
  disabled: boolean;
  reload: () => Promise<void>;
}) {
  const [capability, setCapability] = useState<"loading" | "ready" | "unavailable" | "error">(
    "loading",
  );
  const [year, setYear] = useState(() =>
    Math.max(
      new Date().getFullYear(),
      ...students.filter((s) => s.status === "active").map((s) => s.year),
    ),
  );
  const [scan, setScan] = useState<Scan | null>(null);
  const [scanId, setScanId] = useState<string | null>(null);
  const [scanCanResume, setScanCanResume] = useState(true);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [previewRevision, setPreviewRevision] = useState<number | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [manual, setManual] = useState<Record<string, string>>({});
  const [manualConfirmed, setManualConfirmed] = useState<string[]>([]);
  const [reviewId, setReviewId] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [multipleConfirmed, setMultipleConfirmed] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [queueState, setQueueState] = useState<Queue | null>(null);
  const [busy, setBusy] = useState<"scan" | "import" | "list" | "cancel" | null>(null);
  const [paused, setPaused] = useState(false);
  const [staleError, setStaleError] = useState(false);
  const [needsRefresh, setNeedsRefresh] = useState(false);
  const [terminal, setTerminal] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [filter, setFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const [registration, setRegistration] = useState<{ year: number; paste: string } | null>(null);
  const alive = useRef(true),
    running = useRef(false),
    stop = useRef(false);
  const queue = useRef<Queue | null>(null),
    scanRequest = useRef<string | null>(null);
  const current = useRef({ disabled, directoryRevision });
  const confirmationInput = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => {
    current.current = { disabled, directoryRevision };
  }, [disabled, directoryRevision]);
  const staleSnapshot =
    staleError || (previewRevision !== null && previewRevision !== directoryRevision);
  const stale = staleSnapshot || needsRefresh;
  const unfinished = Boolean(queueState && queueState.done < queueState.requests.length);
  const locked = disabled || busy !== null || unfinished;
  const activeStudents = students.filter((s) => s.status === "active" && s.year === year);
  const selectedItems = (preview?.items || []).filter((item) => selected.includes(item.sourceId));
  const manualTargetOf = (item: Item) =>
    item.status === "exact" && item.folder === "unknown" ? item.studentId : manual[item.sourceId];
  const targetOf = (item: Item) => (exact(item) ? item.studentId : manualTargetOf(item));
  const targets = new Map<string, number>();
  for (const item of selectedItems) {
    const id = targetOf(item);
    if (id) targets.set(id, (targets.get(id) || 0) + 1);
  }
  const multipleTargets = [...targets.keys()].filter(
    (id) =>
      (targets.get(id) || 0) > 1 ||
      preview?.items.some((item) => item.status === "imported" && item.studentId === id),
  );
  useEffect(() => {
    if (confirmOpen) {
      confirmationInput.current?.focus();
      confirmationInput.current?.scrollIntoView({ block: "nearest" });
    }
  }, [confirmOpen]);
  const acceptCapability = useCallback((result: Capability) => {
    const existing = result.activeScan;
    if (
      existing &&
      (!/^[A-Za-z0-9_-]{8,150}$/.test(existing.id) ||
        !Number.isInteger(existing.year) ||
        existing.year < 2000 ||
        existing.year > 2100 ||
        !["running", "complete"].includes(existing.status) ||
        !["scan", "mark"].includes(existing.stage) ||
        !Number.isSafeInteger(existing.done) ||
        existing.done < 0 ||
        typeof existing.canResume !== "boolean")
    )
      throw new Error("기존 탐색 상태를 확인하지 못했습니다. 연결을 다시 확인하세요.");
    setCapability(result.available === true ? "ready" : "unavailable");
    if (result.reason === "SCRIPT_OUTDATED") setMessage(failure({ code: result.reason }));
    if (existing) {
      scanRequest.current = existing.id;
      setScanId(existing.id);
      setScan(existing);
      setYear(existing.year);
      setScanCanResume(result.available === true && existing.canResume);
      setPaused(existing.status === "running");
      setMessage(
        result.available !== true
          ? "설정이 변경된 탐색입니다. 기존 탐색을 취소하고 가져오기 연결을 준비하세요."
          : !existing.canResume
            ? "설정이 변경된 탐색입니다. 취소 후 새로 탐색하세요."
            : existing.status === "running"
              ? "기존 탐색이 진행 중입니다. 탐색 재개 또는 탐색 취소를 선택하세요."
              : "완료된 탐색이 있습니다. 목록을 새로 불러와 확인하세요.",
      );
    } else if (result.available === true) {
      scanRequest.current = null;
      setScanId(null);
      setScan(null);
      setPaused(false);
      setScanCanResume(true);
    } else {
      setScanCanResume(false);
      if (scanRequest.current) {
        setPaused(true);
        setMessage(
          "탐색 상태를 확인할 수 없는 연결입니다. 해당 탐색 번호로 취소를 요청한 뒤 연결을 다시 확인하세요.",
        );
      }
    }
  }, []);

  useEffect(() => {
    alive.current = true;
    const controller = new AbortController();
    void api<Capability>("?action=capabilities", undefined, controller.signal)
      .then((result) => {
        if (alive.current) {
          acceptCapability(result);
        }
      })
      .catch((problem) => {
        if (alive.current && !controller.signal.aborted) {
          setCapability("error");
          setError(failure(problem));
        }
      });
    return () => {
      alive.current = false;
      stop.current = true;
      controller.abort();
    };
  }, [acceptCapability]);

  function clearSelection() {
    setSelected([]);
    setManual({});
    setManualConfirmed([]);
    setConfirmed(false);
    setMultipleConfirmed(false);
    setConfirmOpen(false);
    queue.current = null;
    setQueueState(null);
    setTerminal(false);
    setRegistration(null);
  }
  async function checkCapability() {
    if (running.current) return;
    running.current = true;
    setCapability("loading");
    setError("");
    try {
      const result = await api<Capability>("?action=capabilities");
      if (alive.current) {
        acceptCapability(result);
      }
    } catch (problem) {
      if (alive.current) {
        setCapability("error");
        setError(failure(problem));
        if (scanRequest.current)
          setMessage("서버의 탐색 상태를 다시 확인하거나 해당 탐색 번호로 취소를 요청하세요.");
      }
    } finally {
      running.current = false;
    }
  }
  async function readList(scanYear = year) {
    const result = await api<Preview>("?action=list&year=" + scanYear);
    if (!alive.current) return;
    if (result.year !== scanYear) throw new Error("목록의 학년도가 다릅니다. 다시 탐색하세요.");
    if (
      !Array.isArray(result.items) ||
      !Number.isSafeInteger(result.directoryRevision) ||
      result.directoryRevision < 0 ||
      !result.counts ||
      result.items.some(
        (item) =>
          !item ||
          !item.source ||
          typeof item.sourceId !== "string" ||
          !(item.status in labels) ||
          !["match", "mismatch", "unknown"].includes(item.folder) ||
          typeof item.source.name !== "string" ||
          !Array.isArray(item.source.path) ||
          item.source.path.some((part) => typeof part !== "string") ||
          !Number.isSafeInteger(item.source.bytes) ||
          item.source.bytes < 0 ||
          typeof item.source.fingerprint !== "string" ||
          !/^[A-Za-z0-9_-]{43}$/.test(item.source.fingerprint),
      )
    )
      throw new Error("후보 목록의 결과를 확인하지 못했습니다. 다시 불러오세요.");
    setPreview(result);
    setPreviewRevision(result.directoryRevision);
    setStaleError(false);
    setNeedsRefresh(false);
    setPage(0);
    clearSelection();
    setMessage(
      result.items.length
        ? "전체 탐색 결과를 분류했습니다. 대상 학생과 파일을 확인하세요."
        : "가져올 학생부 파일이 없습니다.",
    );
  }
  async function refreshList() {
    if (running.current || current.current.disabled || (unfinished && !stale)) return;
    running.current = true;
    setBusy("list");
    setError("");
    try {
      await readList();
    } catch (problem) {
      if (alive.current) {
        if (staleFailure(problem)) setStaleError(true);
        setError(failure(problem));
      }
    } finally {
      running.current = false;
      if (alive.current) setBusy(null);
    }
  }
  async function explore(start: boolean) {
    if (running.current || current.current.disabled || unfinished || (!start && !scanCanResume))
      return;
    running.current = true;
    stop.current = false;
    setBusy("scan");
    setPaused(false);
    setError("");
    setMessage("");
    setPreview(null);
    setPreviewRevision(null);
    if (start) setScan(null);
    if (start) setScanCanResume(true);
    clearSelection();
    const id = start ? crypto.randomUUID() : scanRequest.current;
    if (!id) {
      running.current = false;
      setBusy(null);
      return;
    }
    scanRequest.current = id;
    setScanId(id);
    let startConfirmed = false;
    let readingList = false;
    try {
      let result: Scan;
      if (start) result = await api<Scan>("", { action: "scan-start", id, year });
      else {
        try {
          result = await api<Scan>("?action=status&id=" + encodeURIComponent(id));
        } catch (problem) {
          if ((problem as { status?: number }).status !== 404) throw problem;
          result = await api<Scan>("", { action: "scan-start", id, year });
        }
      }
      startConfirmed = true;
      while (alive.current) {
        setScan(result);
        if (result.status !== "running" || stop.current || current.current.disabled) break;
        result = await api<Scan>("", { action: "scan-step", id });
      }
      if (!alive.current) return;
      if (result.status === "complete") {
        readingList = true;
        await readList(result.year);
      } else if (result.status === "cancelled")
        setMessage("탐색을 취소했습니다. 새 탐색을 시작할 수 있습니다.");
      else {
        setPaused(true);
        setMessage("탐색을 일시 중지했습니다. 같은 탐색을 재개할 수 있습니다.");
      }
    } catch (problem) {
      if (alive.current) {
        setError(failure(problem));
        if (readingList) {
          setNeedsRefresh(true);
          if (staleFailure(problem)) setStaleError(true);
          setPaused(false);
          setMessage(
            "탐색을 완료했지만 후보 목록을 확인하지 못했습니다. 목록을 새로 불러와 다시 확인하세요.",
          );
        } else if ((problem as { status?: number }).status === 409) {
          setPaused(true);
          setScanCanResume(false);
          try {
            const result = await api<Capability>("?action=capabilities");
            if (alive.current) {
              acceptCapability(result);
              if (result.available === true && !result.activeScan)
                setMessage("진행 중인 탐색이 없습니다. 연결 상태를 확인한 뒤 새로 탐색하세요.");
            }
          } catch (recoveryProblem) {
            if (alive.current) {
              setError(failure(problem) + " " + failure(recoveryProblem));
              setMessage(
                start && !startConfirmed
                  ? "탐색 시작이 거부되었습니다. 서버의 탐색 상태를 다시 확인하거나 해당 탐색 번호로 취소를 요청하세요."
                  : "기존 탐색 번호를 유지했습니다. 탐색 상태를 다시 확인하거나 취소하세요.",
              );
            }
          }
        } else if (start && !startConfirmed && definitive(problem)) {
          scanRequest.current = null;
          setScanId(null);
          setScan(null);
          setPaused(false);
        } else setPaused(true);
      }
    } finally {
      running.current = false;
      if (alive.current) setBusy(null);
    }
  }
  async function cancelScan() {
    if (running.current || disabled || !scanRequest.current) return;
    if (!window.confirm("탐색을 취소하면 같은 탐색을 재개할 수 없습니다. 취소할까요?")) return;
    running.current = true;
    setBusy("cancel");
    setError("");
    try {
      const result = await api<Scan>("", { action: "scan-cancel", id: scanRequest.current });
      if (alive.current) {
        setScan(result);
        setPaused(false);
        scanRequest.current = null;
        setScanId(null);
        setMessage("탐색을 취소했습니다. 원본 파일은 변경하지 않았습니다.");
      }
    } catch (problem) {
      if (alive.current) {
        setError(failure(problem));
        if ((problem as { status?: number }).status === 404) {
          scanRequest.current = null;
          setScanId(null);
          setScan(null);
          setPaused(false);
        }
      }
    } finally {
      running.current = false;
      if (alive.current) setBusy(null);
    }
  }
  function choose(id: string, checked: boolean) {
    queue.current = null;
    setQueueState(null);
    setSelected((values) =>
      checked ? [...new Set([...values, id])] : values.filter((value) => value !== id),
    );
    setConfirmed(false);
    setMultipleConfirmed(false);
    setConfirmOpen(false);
  }
  async function importFiles() {
    if (running.current || current.current.disabled || stale || terminal) return;
    let job = queue.current;
    if (!job) {
      if (
        !preview ||
        !confirmed ||
        !selected.length ||
        selected.length > maxImportFiles ||
        (multipleTargets.length > 0 && !multipleConfirmed)
      )
        return;
      const requests: ImportRequest[] = [];
      for (const item of preview.items.filter((item) => selected.includes(item.sourceId))) {
        const studentId = targetOf(item);
        if (
          !item.source?.fingerprint ||
          !studentId ||
          !activeStudents.some((s) => s.id === studentId) ||
          (!exact(item) && (!reviewable(item) || !manualConfirmed.includes(item.sourceId)))
        ) {
          setError("원본 지문과 연결 대상 확인이 필요합니다. 목록을 새로 불러오세요.");
          return;
        }
        requests.push({
          requestId: crypto.randomUUID(),
          sourceId: item.sourceId,
          fingerprint: item.source.fingerprint,
          studentId,
          year,
          mode: exact(item) ? "exact" : "manual",
          ...(exact(item) ? {} : { confirmed: true as const }),
        });
      }
      if (!requests.length) return;
      job = { requests, done: 0, year, revision: preview.directoryRevision };
      queue.current = job;
      setQueueState({ ...job });
    }
    if (job.revision !== current.current.directoryRevision || job.year !== year) {
      setStaleError(true);
      setError("명부 또는 학년도가 바뀌었습니다. 목록을 새로 불러오고 다시 분류하세요.");
      return;
    }
    running.current = true;
    stop.current = false;
    setBusy("import");
    setError("");
    setMessage("");
    try {
      while (
        job.done < job.requests.length &&
        alive.current &&
        !stop.current &&
        !current.current.disabled
      ) {
        if (job.revision !== current.current.directoryRevision) {
          setStaleError(true);
          throw new Error("명부가 바뀌었습니다. 목록을 새로 불러오고 다시 확인하세요.");
        }
        const result = await api<{ saved?: unknown }>("", {
          action: "import",
          ...job.requests[job.done],
        });
        if (result.saved !== true) throw new Error("가져오기 결과를 확인하지 못했습니다.");
        job.done++;
        if (alive.current) setQueueState({ ...job });
      }
      if (alive.current && job.done === job.requests.length) {
        setSelected([]);
        setConfirmed(false);
        setConfirmOpen(false);
        try {
          await readList(job.year);
          queue.current = job;
          if (alive.current) setQueueState({ ...job });
        } catch (problem) {
          if (alive.current) {
            setNeedsRefresh(true);
            if (staleFailure(problem)) setStaleError(true);
            setError(
              "선택한 파일은 모두 가져왔지만 후보 목록을 갱신하지 못했습니다. " + failure(problem),
            );
          }
        }
      }
      if (alive.current)
        setMessage(
          job.done === job.requests.length
            ? "선택한 학생부 가져오기를 완료했습니다. PDF 탭에서 연결을 확인하세요."
            : "가져오기를 일시 중지했습니다. 완료한 파일을 제외하고 같은 작업 번호로 이어서 처리합니다.",
        );
    } catch (problem) {
      if (alive.current) {
        if (staleFailure(problem)) setStaleError(true);
        const terminalError = definitive(problem);
        setTerminal(terminalError);
        setError(
          failure(problem) +
            (terminalError
              ? " 남은 가져오기를 중단하고 목록을 다시 확인하세요."
              : " 응답을 확인하지 못한 파일은 같은 작업 번호로 재시도합니다."),
        );
      }
    } finally {
      if (alive.current) {
        try {
          await reload();
        } catch {
          setError(
            (value) => value + " 학생 화면을 다시 불러오지 못했습니다. 새로 불러오기를 누르세요.",
          );
        }
      }
      running.current = false;
      if (alive.current) setBusy(null);
    }
  }
  async function abandonImport() {
    if (running.current || current.current.disabled) return;
    if (
      !window.confirm(
        "남은 가져오기를 중단하고 목록을 다시 확인할까요? 응답을 받지 못한 파일은 이미 연결됐을 수 있습니다.",
      )
    )
      return;
    clearSelection();
    setNeedsRefresh(true);
    setError("");
    running.current = true;
    setBusy("list");
    try {
      await readList();
    } catch (problem) {
      if (alive.current) {
        if (staleFailure(problem)) setStaleError(true);
        setError(failure(problem));
      }
    } finally {
      running.current = false;
      if (alive.current) setBusy(null);
    }
  }
  const filtered = (preview?.items || []).filter(
    (item) =>
      (filter === "all" || item.status === filter) &&
      [item.number || "", item.name || ""].some((value) => value.includes(search)),
  );
  const pages = Math.max(1, Math.ceil(filtered.length / 50));
  const shown = filtered.slice(page * 50, (page + 1) * 50);
  const candidates = preview ? preregistrationCandidates(preview) : [];
  const scanning = Boolean(scanId && (!scan || scan.status === "running"));

  return (
    <section className="trace-card trace-drive-import" aria-labelledby="trace-drive-title">
      <h2 id="trace-drive-title">Drive 학생부 가져오기</h2>
      <p>
        학교에서 설정한 원본 폴더를 탐색합니다. 학년도·학번·이름을 대조하고 확인한 파일을 TRACE에
        보관합니다.
      </p>
      <p>
        다른 화면으로 이동하거나 새로고침하면 가져오기 요청 번호와 선택 정보는 사라집니다. 현재
        요청이 끝난 뒤 추가 요청을 멈추며, 돌아오면 기존 탐색 상태와 목록을 다시 확인하세요.
      </p>
      {capability === "loading" && <p role="status">가져오기 연결을 확인하고 있습니다.</p>}
      {capability === "unavailable" && (
        <>
          <p role="status">
            Drive 학생부 가져오기는 준비 중입니다. 학생을 선택한 뒤 ‘학생부 PDF’ 탭에서 직접
            등록하세요.
          </p>
          {scanning && (
            <div className="trace-toolbar">
              <button
                type="button"
                className="trace-button"
                disabled={disabled || busy !== null}
                onClick={() => void cancelScan()}
              >
                탐색 취소
              </button>
            </div>
          )}
        </>
      )}
      {capability === "error" && (
        <>
          <p>가져오기 연결을 확인하지 못했습니다. 다시 확인하거나 학생부 PDF를 직접 등록하세요.</p>
          <button type="button" className="trace-button" onClick={() => void checkCapability()}>
            가져오기 연결 다시 확인
          </button>
          {scanning && (
            <button
              type="button"
              className="trace-button"
              disabled={disabled || busy !== null}
              onClick={() => void cancelScan()}
            >
              탐색 취소
            </button>
          )}
        </>
      )}
      {capability === "ready" && (
        <>
          <label className="trace-field">
            <span>가져올 학년도</span>
            <input
              type="number"
              min={2000}
              max={2100}
              value={year}
              disabled={locked || scanning}
              onChange={(event) => {
                setYear(Number(event.target.value));
                setPreview(null);
                setPreviewRevision(null);
                clearSelection();
                scanRequest.current = null;
                setScanId(null);
                setScan(null);
              }}
            />
          </label>
          <div className="trace-toolbar">
            <button
              type="button"
              className="trace-button"
              disabled={locked || scanning || !Number.isInteger(year) || year < 2000 || year > 2100}
              onClick={() => {
                scanRequest.current = null;
                void explore(true);
              }}
            >
              탐색 시작
            </button>
            {busy === "scan" && (
              <button
                type="button"
                className="trace-button"
                onClick={() => {
                  stop.current = true;
                  setPaused(true);
                }}
              >
                탐색 일시 중지
              </button>
            )}
            {scanning && busy !== "scan" && (
              <>
                <button
                  type="button"
                  className="trace-button"
                  disabled={locked || !scanCanResume}
                  onClick={() => void explore(false)}
                >
                  탐색 재개
                </button>
                <button
                  type="button"
                  className="trace-button"
                  disabled={locked}
                  onClick={() => void checkCapability()}
                >
                  탐색 상태 다시 확인
                </button>
              </>
            )}
            {scanning && (
              <button
                type="button"
                className="trace-button"
                disabled={disabled || busy !== null}
                onClick={() => void cancelScan()}
              >
                탐색 취소
              </button>
            )}
            <button
              type="button"
              className="trace-button"
              disabled={disabled || busy !== null || scanning || (unfinished && !stale)}
              onClick={() => void refreshList()}
            >
              목록 새로 불러오기
            </button>
          </div>
          {scan && (
            <p role="status">
              탐색한 항목 {scan.done}개 ·{" "}
              {scan.status === "complete"
                ? "탐색 완료"
                : scan.status === "cancelled"
                  ? "탐색 취소"
                  : paused
                    ? "일시 중지"
                    : scan.stage === "mark"
                      ? "원본 상태 확인 중"
                      : "탐색 중"}
            </p>
          )}
          {!scan && scanning && paused && (
            <p role="status">
              탐색 시작 응답을 확인하지 못했습니다. 탐색 재개를 누르면 같은 탐색 번호로 상태를
              확인합니다.
            </p>
          )}
          {busy === "list" && <p role="status">전체 탐색 목록을 분류하고 있습니다.</p>}
          {staleSnapshot && (
            <p role="alert">
              명부 또는 원본 목록이 바뀌었습니다. 가져오기를 멈추고 목록을 새로 불러와 다시
              확인하세요.
            </p>
          )}
          {needsRefresh && !staleSnapshot && (
            <p role="alert">
              연결 상태를 다시 확인해야 합니다. 목록을 새로 불러온 뒤 파일을 다시 선택하세요.
            </p>
          )}
          {preview && (
            <>
              <h3>후보 상태 요약 · 전체 {preview.items.length}개</h3>
              <p>
                {Object.entries(labels)
                  .map(
                    ([status, label]) =>
                      label + " " + (preview.counts[status as StudentFileStatus] || 0) + "개",
                  )
                  .join(" · ")}
              </p>
              {preview.counts.folderUnknown > 0 && (
                <p>
                  정확 일치 중 폴더 학년·반 미확인 {preview.counts.folderUnknown}개: 연결 전 원본을
                  확인하세요.
                </p>
              )}
              <div className="trace-drive-filters">
                <label className="trace-field">
                  <span>후보 상태</span>
                  <select
                    value={filter}
                    onChange={(e) => {
                      setFilter(e.target.value);
                      setPage(0);
                    }}
                  >
                    <option value="all">전체 상태</option>
                    {Object.entries(labels).map(([status, label]) => (
                      <option key={status} value={status}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="trace-field">
                  <span>후보 학번·이름 검색</span>
                  <input
                    value={search}
                    onChange={(e) => {
                      setSearch(e.target.value);
                      setPage(0);
                    }}
                  />
                </label>
              </div>
              <div className="trace-toolbar">
                <button
                  type="button"
                  className="trace-button"
                  disabled={locked || stale}
                  onClick={() => {
                    queue.current = null;
                    setQueueState(null);
                    setSelected(preview.items.filter(exact).map((item) => item.sourceId));
                    setConfirmed(false);
                    setConfirmOpen(false);
                  }}
                >
                  전체 중 폴더까지 일치한 항목 선택
                </button>
                <button
                  type="button"
                  className="trace-button"
                  disabled={locked}
                  onClick={() => {
                    queue.current = null;
                    setQueueState(null);
                    setSelected([]);
                    setConfirmed(false);
                    setConfirmOpen(false);
                  }}
                >
                  선택 해제
                </button>
                <button
                  type="button"
                  className="trace-button"
                  disabled={locked || stale || !candidates.length}
                  onClick={() => {
                    setRegistration({
                      year,
                      paste: candidates.map((item) => item.number + "\t" + item.name).join("\n"),
                    });
                  }}
                >
                  명부에 없는 학생 묶음 등록
                </button>
              </div>
              <div
                className="trace-drive-table"
                tabIndex={0}
                role="region"
                aria-label="학생부 후보 표"
              >
                <table>
                  <caption>
                    학생부 후보 {filtered.length}개 · 페이지 {page + 1} / {pages}
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">선택</th>
                      <th scope="col">학번·이름</th>
                      <th scope="col">분류</th>
                      <th scope="col">연결 대상</th>
                    </tr>
                  </thead>
                  <tbody>
                    {shown.map((item, index) => {
                      const description =
                        (item.number || "학번 미확인") + " " + (item.name || "이름 미확인");
                      return (
                        <tr key={item.sourceId}>
                          <td>
                            <input
                              type="checkbox"
                              aria-label={description + " 선택"}
                              aria-describedby={
                                !exact(item) ? "trace-candidate-reason-" + item.sourceId : undefined
                              }
                              checked={selected.includes(item.sourceId)}
                              disabled={
                                locked ||
                                stale ||
                                (!exact(item) &&
                                  !(reviewable(item) && manualConfirmed.includes(item.sourceId)))
                              }
                              onChange={(e) => choose(item.sourceId, e.target.checked)}
                            />
                          </td>
                          <td>
                            {description}
                            <small>{item.source.name}</small>
                            <small>{item.source.path.join(" / ") || "설정한 원본 폴더"}</small>
                            <small>
                              {(item.source.bytes / 1024 / 1024).toFixed(1)}MB · 후보{" "}
                              {page * 50 + index + 1}
                            </small>
                          </td>
                          <td>
                            {labels[item.status]}
                            {item.folder === "unknown" && <small>폴더 학년·반 미확인</small>}
                            {!exact(item) && (
                              <small id={"trace-candidate-reason-" + item.sourceId}>
                                {item.status === "imported"
                                  ? "기존 연결을 확인하세요. 같은 파일은 다시 가져올 수 없습니다."
                                  : reviewable(item)
                                    ? "개별 연결 검토에서 학생을 지정하고 원본과의 연결을 확인하세요."
                                    : "이 상태의 파일은 가져올 수 없습니다."}
                              </small>
                            )}
                          </td>
                          <td>
                            {reviewable(item) ? (
                              <>
                                <button
                                  type="button"
                                  className="trace-button"
                                  aria-label={description + " 개별 연결 검토"}
                                  aria-expanded={reviewId === item.sourceId}
                                  disabled={locked || stale}
                                  onClick={() =>
                                    setReviewId((value) =>
                                      value === item.sourceId ? "" : item.sourceId,
                                    )
                                  }
                                >
                                  개별 연결 검토
                                </button>
                                {manualTargetOf(item) && (
                                  <small>
                                    지정 학생:{" "}
                                    {activeStudents.find((s) => s.id === manualTargetOf(item))
                                      ?.name || "대상 재확인 필요"}
                                  </small>
                                )}
                                {reviewId === item.sourceId && (
                                  <>
                                    <label className="trace-field">
                                      <span>{description} 연결 학생</span>
                                      <select
                                        value={manualTargetOf(item) || ""}
                                        disabled={locked || stale}
                                        onChange={(e) => {
                                          setManual((values) => ({
                                            ...values,
                                            [item.sourceId]: e.target.value,
                                          }));
                                          setManualConfirmed((values) =>
                                            values.filter((id) => id !== item.sourceId),
                                          );
                                          choose(item.sourceId, false);
                                        }}
                                      >
                                        {item.status !== "exact" && (
                                          <option value="">같은 학년도 재학생을 선택하세요</option>
                                        )}
                                        {activeStudents
                                          .filter(
                                            (s) =>
                                              item.status !== "exact" || s.id === item.studentId,
                                          )
                                          .map((s) => (
                                            <option key={s.id} value={s.id}>
                                              {s.number} · {s.name} · {s.className}
                                            </option>
                                          ))}
                                      </select>
                                    </label>
                                    <label>
                                      <input
                                        type="checkbox"
                                        aria-label={
                                          description + " 원본과 선택한 학생의 연결을 확인했습니다."
                                        }
                                        checked={manualConfirmed.includes(item.sourceId)}
                                        disabled={locked || stale || !manualTargetOf(item)}
                                        onChange={(e) => {
                                          setManualConfirmed((values) =>
                                            e.target.checked
                                              ? [...values, item.sourceId]
                                              : values.filter((id) => id !== item.sourceId),
                                          );
                                          choose(item.sourceId, e.target.checked);
                                        }}
                                      />
                                      원본과 선택한 학생의 연결을 확인했습니다.
                                    </label>
                                  </>
                                )}
                              </>
                            ) : item.studentId ? (
                              (() => {
                                const target = students.find((s) => s.id === item.studentId);
                                return target
                                  ? target.number + " · " + target.name
                                  : "대상 재확인 필요";
                              })()
                            ) : item.status === "imported" ? (
                              "이미 연결된 파일"
                            ) : (
                              "개별 검토 필요"
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {!filtered.length && <p>해당 조건의 후보가 없습니다.</p>}
              <div className="trace-toolbar">
                <button
                  type="button"
                  className="trace-button"
                  disabled={page === 0}
                  onClick={() => setPage((value) => value - 1)}
                >
                  후보 이전 페이지
                </button>
                <span>
                  페이지 {page + 1} / {pages}
                </span>
                <button
                  type="button"
                  className="trace-button"
                  disabled={page + 1 >= pages}
                  onClick={() => setPage((value) => value + 1)}
                >
                  후보 다음 페이지
                </button>
              </div>
              <p>
                선택 {selected.length}개. 정확 일치 외 후보는 학생을 개별 지정하고 원본과
                대조하세요.
              </p>
              {selected.length > maxImportFiles && (
                <p role="alert">
                  한 번에 최대 20개까지 가져올 수 있습니다. 한 학급 표본을 확인한 뒤 나누어
                  선택하세요.
                </p>
              )}
              {!unfinished && (
                <button
                  type="button"
                  className="trace-button"
                  disabled={locked || stale || !selected.length || selected.length > maxImportFiles}
                  onClick={() => {
                    setConfirmOpen(true);
                    setConfirmed(false);
                    setMultipleConfirmed(false);
                  }}
                >
                  선택한 파일 가져오기 확인
                </button>
              )}
              {confirmOpen && !unfinished && (
                <div className="trace-status" role="region" aria-label="학생부 가져오기 확인">
                  <p>
                    {year}학년도 학생부 {selected.length}개를 선택한 학생에게 연결합니다. 파일과
                    대상 학생을 대조했는지 확인하세요.
                  </p>
                  <p>
                    정확 일치 {selectedItems.filter(exact).length}개 · 개별 지정{" "}
                    {selectedItems.filter((item) => !exact(item)).length}개
                  </p>
                  {selectedItems.some((item) => !exact(item)) && (
                    <ul className="trace-drive-confirm-pairs">
                      {selectedItems
                        .filter((item) => !exact(item))
                        .map((item) => {
                          const target = activeStudents.find((s) => s.id === targetOf(item));
                          return (
                            <li key={item.sourceId}>
                              {item.source.name} →{" "}
                              {target ? target.number + " · " + target.name : "대상 재확인 필요"}
                            </li>
                          );
                        })}
                    </ul>
                  )}
                  {multipleTargets.length > 0 && (
                    <>
                      <p role="alert">
                        같은 학생에게 여러 파일이 연결됩니다.{" "}
                        {multipleTargets
                          .map((id) => {
                            const target = activeStudents.find((s) => s.id === id);
                            return target
                              ? target.number + " · " + target.name
                              : "대상 재확인 필요";
                          })
                          .join(", ")}
                        . 기존에 가져온 파일도 포함해 서로 다른 PDF가 이 학생의 자료인지 확인하세요.
                      </p>
                      <label>
                        <input
                          type="checkbox"
                          checked={multipleConfirmed}
                          disabled={locked || stale}
                          onChange={(e) => setMultipleConfirmed(e.target.checked)}
                        />
                        같은 학생의 여러 PDF가 맞는지 확인했습니다.
                      </label>
                    </>
                  )}
                  <label>
                    <input
                      type="checkbox"
                      ref={confirmationInput}
                      checked={confirmed}
                      disabled={locked || stale}
                      onChange={(e) => setConfirmed(e.target.checked)}
                    />
                    선택한 파일과 학생의 연결을 확인했습니다.
                  </label>
                  <div className="trace-toolbar">
                    <button
                      type="button"
                      className="trace-button"
                      disabled={
                        locked ||
                        stale ||
                        !confirmed ||
                        selected.length > maxImportFiles ||
                        (multipleTargets.length > 0 && !multipleConfirmed)
                      }
                      onClick={() => void importFiles()}
                    >
                      확인하고 가져오기
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
          {queueState && (
            <p>
              가져오기 완료 {queueState.done} / {queueState.requests.length}개
            </p>
          )}
          {busy === "import" && (
            <button
              type="button"
              className="trace-button"
              onClick={() => {
                stop.current = true;
                setMessage("현재 요청이 끝나면 가져오기를 일시 중지합니다.");
              }}
            >
              가져오기 일시 중지
            </button>
          )}
          {unfinished && busy !== "import" && !terminal && (
            <button
              type="button"
              className="trace-button"
              disabled={disabled || busy !== null || stale}
              onClick={() => void importFiles()}
            >
              같은 작업 이어서 가져오기
            </button>
          )}
          {unfinished && busy !== "import" && (
            <button
              type="button"
              className="trace-button"
              disabled={disabled || busy !== null}
              onClick={() => void abandonImport()}
            >
              남은 가져오기 중단
            </button>
          )}
          {registration && (
            <div className="trace-drive-registration">
              <p>
                파일명에서 확인한 학번과 이름으로 학생을 등록합니다. 등록 후 후보 목록을 다시
                분류합니다.
              </p>
              <StudentRegisterPanel
                key={registration.year + ":" + registration.paste}
                initial={registration}
                disabled={disabled || busy !== null}
                reload={reload}
                onComplete={async () => {
                  await refreshList();
                  if (alive.current)
                    setMessage(
                      "학생 등록을 완료했습니다. 인증키 발급 전에는 로그인할 수 없습니다.",
                    );
                }}
              />
            </div>
          )}
        </>
      )}
      {message && <p role="status">{message}</p>}
      {error && (
        <p className="trace-error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}

const DetachAvailability = createContext(false);

// Check once per PDF tab, not once per attachment. Unsupported storage and old
// script versions retain downloads/uploads without presenting a failing action.
export function StudentFileActions({
  enabled,
  children,
}: {
  enabled: boolean;
  children: ReactNode;
}) {
  const [available, setAvailable] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    void api<{ available: boolean }>("?action=capabilities", undefined, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setAvailable(result.available === true);
      })
      .catch(() => {
        if (!controller.signal.aborted) setAvailable(false);
      });
    return () => controller.abort();
  }, [enabled]);
  return (
    <DetachAvailability.Provider value={enabled && available}>
      {children}
    </DetachAvailability.Provider>
  );
}

export function StudentFileDetach({
  studentId,
  file,
  disabled,
  reload,
}: {
  studentId: string;
  file: Attachment;
  disabled: boolean;
  reload: () => Promise<void>;
}) {
  const available = useContext(DetachAvailability);
  const [open, setOpen] = useState(false),
    [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  const [saved, setSaved] = useState(false);
  const [terminal, setTerminal] = useState(false);
  const [refreshable, setRefreshable] = useState(false);
  const requestId = useRef<string | null>(null),
    running = useRef(false);
  const current = useRef({ available, disabled, studentId, fileId: file.id });
  const alive = useRef(true);
  useLayoutEffect(() => {
    current.current = { available, disabled, studentId, fileId: file.id };
  }, [available, disabled, studentId, file.id]);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  async function refreshConnection() {
    if (disabled || running.current || !refreshable) return;
    running.current = true;
    setBusy(true);
    setConfirmed(false);
    setOpen(false);
    try {
      await reload();
      if (!alive.current) return;
      const [state, capability] = await Promise.all([
        api<{
          viewer?: { role?: string };
          student?: { id?: string };
          document?: { files?: Attachment[] };
          maintenance?: boolean;
          readOnly?: boolean;
        }>(
          "?student=" + encodeURIComponent(studentId) + "&archive=true",
          undefined,
          undefined,
          "/api/trace/school",
        ),
        api<Capability>("?action=capabilities"),
      ]);
      if (!alive.current) return;
      if (
        state.viewer?.role !== "admin" ||
        state.maintenance !== false ||
        state.readOnly !== false ||
        state.student?.id !== studentId ||
        !Array.isArray(state.document?.files) ||
        capability.available !== true ||
        !current.current.available ||
        current.current.disabled ||
        current.current.studentId !== studentId ||
        current.current.fileId !== file.id
      )
        throw new Error("현재 연결 해제 권한이나 학생 상태를 확인할 수 없습니다.");
      if (!state.document.files.some((candidate) => candidate.id === file.id)) {
        setSaved(true);
        setRefreshable(false);
        setMessage("이 학생의 PDF 목록에 해당 파일이 없습니다. 최신 목록을 확인하세요.");
        return;
      }
      requestId.current = null;
      setTerminal(false);
      setRefreshable(false);
      setMessage("최신 연결 상태를 확인했습니다. 파일과 연결 해제를 다시 확인하세요.");
    } catch (problem) {
      if (alive.current) setMessage(failure(problem) + " 연결 상태 새로 확인을 다시 누르세요.");
    } finally {
      running.current = false;
      if (alive.current) setBusy(false);
    }
  }
  async function detach() {
    if (!available || disabled || running.current || !confirmed || saved || terminal) return;
    running.current = true;
    setBusy(true);
    setMessage("");
    requestId.current ??= crypto.randomUUID();
    try {
      const result = await api<{ saved?: unknown }>("", {
        action: "detach",
        requestId: requestId.current,
        studentId,
        fileId: file.id,
      });
      if (result.saved !== true) throw new Error("연결 해제 결과를 확인하지 못했습니다.");
      setSaved(true);
      setMessage("학생부 연결을 해제했습니다.");
      setOpen(false);
      try {
        await reload();
      } catch {
        setMessage(
          "학생부 연결은 해제됐지만 학생 화면을 갱신하지 못했습니다. 새로 불러오기를 누르세요.",
        );
      }
    } catch (problem) {
      const terminalError = definitive(problem);
      setTerminal(terminalError);
      setRefreshable((problem as { status?: number }).status === 409);
      if (terminalError) setConfirmed(false);
      setMessage(
        failure(problem) +
          (terminalError
            ? " 목록을 새로 불러와 연결 상태를 확인하세요."
            : " 같은 작업 번호로 재시도할 수 있습니다."),
      );
    } finally {
      running.current = false;
      setBusy(false);
    }
  }
  if (!available) return null;
  return (
    <div className="trace-drive-detach">
      <button
        type="button"
        className="trace-button"
        disabled={disabled || busy || saved || terminal}
        onClick={() => {
          setOpen(true);
          setConfirmed(false);
        }}
      >
        학생부 연결 해제
      </button>
      {refreshable && !saved && (
        <button
          type="button"
          className="trace-button"
          disabled={disabled || busy}
          onClick={() => void refreshConnection()}
        >
          연결 상태 새로 확인
        </button>
      )}
      {open && (
        <div className="trace-status" role="region" aria-label={file.name + " 연결 해제 확인"}>
          <p>
            {file.year}학년도 · {file.name}의 학생 연결을 해제합니다. 이 학생의 PDF 목록에서
            제거되어 교사·관리자가 열람할 수 없게 됩니다.
            {!file.source && " 직접 등록한 파일은 원본 PDF를 다시 등록해야 합니다."} 원본과 보관
            파일 자체는 삭제하지 않습니다.
          </p>
          <label>
            <input
              type="checkbox"
              checked={confirmed}
              disabled={disabled || busy}
              onChange={(e) => setConfirmed(e.target.checked)}
            />
            이 파일의 연결 해제를 확인했습니다.
          </label>
          <div className="trace-toolbar">
            <button
              type="button"
              className="trace-button"
              disabled={disabled || busy || !confirmed || terminal}
              onClick={() => void detach()}
            >
              {busy ? "연결 해제 중…" : "확인하고 연결 해제"}
            </button>
            <button
              type="button"
              className="trace-button"
              disabled={busy}
              onClick={() => setOpen(false)}
            >
              해제 취소
            </button>
          </div>
        </div>
      )}
      {message && <p role="status">{message}</p>}
    </div>
  );
}
