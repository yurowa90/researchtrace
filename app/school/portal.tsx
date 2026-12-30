"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { KeySlips, openKeySlips } from "./key-slips";
import { StudentGradePanel } from "./student-grades";
import { StudentPortfolioPanel } from "./student-portfolio";
import { LegacyStudentReplacement } from "./legacy-student-replacement";
import { StudentRegisterPanel } from "./student-register-panel";
import { StudentDriveImport, StudentFileActions, StudentFileDetach } from "./student-drive-import";
import { PilotFeedback } from "./pilot-feedback";
import { RecordExtraction } from "./record-extraction";
import { studentNotes } from "@/lib/trace/inquiry-links";
import { DocumentReview } from "./document-review";
import { ReviewSheetImport } from "./review-sheet-import";
import { RosterPanel, download } from "./roster-panel";
import { RecoveryPanel } from "./recovery-panel";
import { LibraryPanel, CitationLink } from "./library-panel";
import { AdminTransferPanel, AdminTransferAccept } from "./admin-transfer-panel";
import { TeacherPasswordPanel } from "./teacher-password-panel";
import { requestSchoolLogout, logoutMessage, type LogoutResult } from "./logout";
import { PDF_READ_LIMIT, recordPdfSize } from "@/lib/trace/record-extract/readiness";
import { parseStudentNumber } from "@/lib/trace/student-number";
import "./school-login.css";
import type { Citation } from "@/lib/trace/library";
import { isKeyIssued } from "@/lib/trace/model";
import { formatLoginId, normalizeLoginId } from "@/lib/trace/login-id";
import { requestJson } from "@/lib/trace/client-request";
import type {
  Member,
  Student,
  Group,
  Reference,
  Entry,
  Attachment,
  EntryKind,
} from "@/lib/trace/model";

type View = {
  viewer: Member;
  schoolName: string;
  schoolId?: string;
  students: Student[];
  members: Member[];
  groups: Group[];
  references: Reference[];
  directoryRevision: number;
  revision?: number;
  maintenance: boolean;
  backupId?: string;
  student?: Student;
  document?: { entries: Entry[]; files: Attachment[] };
  shareTargets?: { id: string; name: string }[];
  readOnly?: boolean;
  page?: number;
  hasNext?: boolean;
};
const kinds: Record<EntryKind, string> = {
  plan: "연구 계획",
  activity: "활동 기록",
  reflection: "성찰",
  question: "질문",
  counseling: "비공개 상담",
  feedback: "학생에게 보내는 피드백",
  grades: "성적",
  analysis: "학생부 분석",
};
const groupKinds = { class: "학급", club: "동아리", career: "희망 진로", first_academy: "1학사" };
type Result = {
  issuedKey?: string;
  schoolKey?: string;
  schoolId?: string;
  name?: string;
  email?: string | null;
  studentId?: string | null;
  saved?: boolean;
};
async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, { ...init, cache: "no-store" });
  const v = (await r.json().catch(() => {
    throw Object.assign(new Error("응답을 확인하지 못했습니다. 다시 확인해 주세요."), {
      status: r.status,
    });
  })) as T & { error?: string; code?: string };
  if (!r.ok || !v)
    throw Object.assign(new Error(v?.error || "처리하지 못했습니다."), {
      status: r.status,
      code: v?.code,
    });
  return v;
}
const post = <T,>(url: string, value: unknown) =>
  api<T>(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(value),
  });
const field = (form: HTMLFormElement, name: string) => String(new FormData(form).get(name) || "");
function Button({ children, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button {...props} className={"trace-button " + (props.className || "")}>
      {children}
    </button>
  );
}
function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="trace-field">
      <span>{label}</span>
      {children}
    </label>
  );
}
function Choices({
  values,
  selected,
  onChange,
}: {
  values: { id: string; name: string }[];
  selected: string[];
  onChange: (ids: string[]) => void;
}) {
  return (
    <div className="trace-choices">
      {values.map((v) => (
        <label key={v.id}>
          <input
            type="checkbox"
            checked={selected.includes(v.id)}
            onChange={(e) =>
              onChange(
                e.target.checked ? [...selected, v.id] : selected.filter((id) => id !== v.id),
              )
            }
          />
          {v.name}
        </label>
      ))}
    </div>
  );
}
function accountLabel(
  value: { email?: string | null; studentId?: string | null },
  students: Student[],
) {
  if (value.email != null) return value.email;
  const student = students.find((s) => s.id === value.studentId);
  return student ? formatLoginId(student.year, student.number) : "";
}
function Issued({
  value,
  students,
  onClose,
}: {
  value: Result;
  students: Student[];
  onClose: () => void;
}) {
  return (
    <section className="trace-issued" role="status">
      <h3>발급정보를 안전하게 전달하세요</h3>
      <p>
        {value.name} {accountLabel(value, students)}
      </p>
      <p>
        개인 발급키: <code>{value.issuedKey}</code>
      </p>
      <p>이 화면의 정보는 당사자에게만 전달하고 공개 문서에 붙여 넣지 마세요.</p>
      <Button onClick={onClose}>전달 완료 · 화면에서 지우기</Button>
    </section>
  );
}

type PortalProps = {
  enabled: boolean;
  pilot?: boolean;
  feedback?: boolean;
  studentFeedback?: boolean;
  studentLogin?: boolean;
};

export function SchoolPortal(props: PortalProps) {
  // Drop all child editors, previews and delayed UI results together on loss of access.
  const [session, setSession] = useState({ epoch: 0, expired: false });
  const reset = useCallback(
    (expired: boolean) => {
      setSession((current) =>
        current.epoch === session.epoch ? { epoch: current.epoch + 1, expired } : current,
      );
    },
    [session.epoch],
  );
  return (
    <PortalSession
      key={session.epoch}
      {...props}
      reset={reset}
      expired={session.expired}
      restarted={session.epoch > 0}
    />
  );
}

function PortalSession({
  enabled,
  pilot = false,
  feedback = false,
  studentFeedback = false,
  studentLogin = false,
  reset,
  expired,
  restarted,
}: PortalProps & { reset: (expired: boolean) => void; expired: boolean; restarted: boolean }) {
  const [view, setView] = useState<View | null>(null),
    [error, setError] = useState(""),
    [message, setMessage] = useState(
      restarted && !expired ? "계정 또는 접근 권한이 바뀌어 이전 화면을 닫았습니다." : "",
    ),
    [priorEntry, setPriorEntry] = useState(""),
    [busy, setBusy] = useState(false),
    [login, setLogin] = useState(expired);
  const [selection, setSelection] = useState(""),
    [archive, setArchive] = useState(false),
    [perspective, setPerspective] = useState(""),
    [page, setPage] = useState(0),
    [search, setSearch] = useState("");
  const [issued, setIssued] = useState<Result | null>(null),
    [edit, setEdit] = useState<Entry | null>(null),
    [prompt, setPrompt] = useState(""),
    [selectedEntries, setSelectedEntries] = useState<string[]>([]),
    [editorVersion, setEditorVersion] = useState(0);
  const [studentTab, setStudentTab] = useState<"research" | "files" | "review">("research");
  const [referenceDraft, setReferenceDraft] = useState<Citation[]>([]);
  const [logoutResult, setLogoutResult] = useState<LogoutResult | null>(null);
  const [logoutPending, setLogoutPending] = useState(false);
  const [loadWaiting, setLoadWaiting] = useState(false);
  const [portfolioRefresh, setPortfolioRefresh] = useState(0);
  const [loadPending, setLoadPending] = useState(false);
  const loadRequest = useRef<AbortController | null>(null);
  const endedSession = useRef(expired);
  const identity = useRef<string | null>(null);
  const dirty = useRef(false),
    loadNumber = useRef({ value: 0 });
  const discard = useCallback(
    (expired: boolean) => {
      if (endedSession.current) return;
      endedSession.current = true;
      loadNumber.current.value++;
      loadRequest.current?.abort();
      reset(expired);
    },
    [reset],
  );
  const pending = useRef<{ digest: string; id: string } | null>(null),
    inFlight = useRef(false);
  const load = useCallback(
    async (requireFreshView = false) => {
      if (!enabled || endedSession.current) {
        setLoadPending(false);
        setLoadWaiting(false);
        if (requireFreshView) throw new Error("접속 상태를 다시 확인하세요.");
        return;
      }
      const attempt = ++loadNumber.current.value,
        q = new URLSearchParams({
          student: selection,
          archive: String(archive),
          perspective,
          page: String(page),
        });
      loadRequest.current?.abort();
      const controller = new AbortController();
      loadRequest.current = controller;
      setLoadWaiting(false);
      const waitingTimer = setTimeout(() => {
        if (attempt === loadNumber.current.value && !controller.signal.aborted)
          setLoadWaiting(true);
      }, 8000);
      setLoadPending(true);
      setError("");
      try {
        const data = await requestJson<View>(
          "/api/trace/school?" + q,
          { signal: controller.signal },
          { timeoutMs: 45000 },
        );
        if (
          attempt !== loadNumber.current.value ||
          controller.signal.aborted ||
          endedSession.current
        )
          return;
        const nextIdentity = JSON.stringify([data.viewer.id, data.viewer.role]);
        if (identity.current !== null && identity.current !== nextIdentity) return discard(false);
        identity.current = nextIdentity;
        setPriorEntry("");
        setPrompt("");
        setSelectedEntries([]);
        setView(data);
        // A successful reload may change published grades or questions outside this 30-row page.
        setPortfolioRefresh(attempt);
        setLogin(false);
      } catch (e) {
        if (
          attempt !== loadNumber.current.value ||
          controller.signal.aborted ||
          endedSession.current
        )
          return;
        const status = (e as { status?: number }).status;
        if (identity.current !== null && (status === 401 || status === 403 || status === 404))
          return discard(status === 401);
        if (status === 401) {
          setView(null);
          setLogin(true);
          setMessage("");
          setIssued(null);
          setPrompt("");
        } else setError((e as Error).message);
        if (requireFreshView) throw e;
      } finally {
        clearTimeout(waitingTimer);
        if (attempt === loadNumber.current.value) {
          loadRequest.current = null;
          setLoadWaiting(false);
          setLoadPending(false);
        }
      }
    },
    [enabled, selection, archive, perspective, page, discard],
  );
  useEffect(() => {
    const counter = loadNumber.current;
    let active = true;
    queueMicrotask(() => {
      if (active) void load();
    });
    return () => {
      active = false;
      counter.value++;
      loadRequest.current?.abort();
    };
  }, [load]);
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (dirty.current) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);
  useEffect(() => {
    const refresh = () => {
      void load();
    };
    window.addEventListener("trace-roster-saved", refresh);
    return () => window.removeEventListener("trace-roster-saved", refresh);
  }, [load]);
  async function run(work: () => Promise<unknown>) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setPriorEntry("");
    setError("");
    setMessage("");
    try {
      await work();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
      inFlight.current = false;
    }
  }
  async function save(action: string, input: unknown) {
    const digest = JSON.stringify({ action, input });
    if (pending.current?.digest !== digest) pending.current = { digest, id: crypto.randomUUID() };
    let r: Result;
    try {
      r = await post<Result>("/api/trace/school", {
        requestId: pending.current.id,
        ...(action === "saveEntry" ? { viewerId: view?.viewer.id } : {}),
        action,
        input,
      });
    } catch (error) {
      const { status, code } = error as { status?: number; code?: string };
      if (
        status === 401 ||
        status === 403 ||
        (action === "saveEntry" && status === 404 && code !== "CITATION_UNAVAILABLE")
      )
        discard(status === 401);
      throw error;
    }
    pending.current = null;
    if (r.issuedKey) {
      const member =
        action === "account" && input && typeof input === "object" && "id" in input
          ? view?.members.find((m) => m.id === input.id)
          : undefined;
      setIssued(
        member ? { ...r, name: member.name, email: member.email, studentId: member.studentId } : r,
      );
    } else if (action === "account") setIssued(null);
    setMessage("저장했습니다.");
    await load();
    return r;
  }
  async function endSession() {
    if (dirty.current && !window.confirm("저장하지 않은 기록을 버리고 로그아웃할까요?")) return;
    await run(async () => {
      // Hide records immediately, including while Google or the network is unavailable.
      // Outstanding reads must not restore the previous user's view afterward.
      endedSession.current = true;
      identity.current = null;
      loadNumber.current.value++;
      loadRequest.current?.abort();
      setLoadWaiting(false);
      setLoadPending(false);
      dirty.current = false;
      pending.current = null;
      setLogoutPending(true);
      setLogoutResult(null);
      setView(null);
      setLogin(true);
      setIssued(null);
      setPrompt("");
      setEdit(null);
      setSelection("");
      setStudentTab("research");
      setArchive(false);
      setPerspective("");
      setPage(0);
      setSearch("");
      setReferenceDraft([]);
      setSelectedEntries([]);
      setLogoutResult(await requestSchoolLogout());
      setLogoutPending(false);
    });
  }
  function select(id: string) {
    if (busy) return false;
    if (
      dirty.current &&
      !window.confirm("저장하지 않은 기록이 있습니다. 입력을 버리고 이동할까요?")
    )
      return false;
    dirty.current = false;
    loadNumber.current.value++;
    setReferenceDraft([]);
    setStudentTab("research");
    setSelection(id);
    setPage(0);
    setEdit(null);
    setPrompt("");
    setPriorEntry("");
    setMessage("");
    setSelectedEntries([]);
    setIssued(null);
    setView((v) => (v ? { ...v, student: undefined, document: undefined } : v));
    return true;
  }
  const admin = view?.viewer.role === "admin",
    student = view?.viewer.role === "student",
    preview = !!perspective || !!view?.readOnly,
    readonly = preview || view?.student?.status === "graduated" || view?.maintenance;
  const canViewFiles = !pilot && !student && perspective !== "student";
  function changeStudentTab(tab: "research" | "files" | "review") {
    if (busy) return;
    if (dirty.current && !window.confirm("저장하지 않은 입력을 버리고 이동할까요?")) return;
    dirty.current = false;
    setStudentTab(tab);
  }
  const allowed: EntryKind[] = student
    ? ["plan", "activity", "reflection", "question"]
    : admin
      ? ["counseling", "feedback", "grades", "analysis"]
      : ["counseling", "feedback"];
  return (
    <main className={"trace-shell" + (!view ? " trace-public" : "")}>
      <style>{styles}</style>
      <header className="trace-header">
        <div>
          <p className="trace-eyebrow">TRACE · 학생 연구 기록</p>
          <h1>{view?.schoolName || "TRACE"}</h1>
          <p>
            {view
              ? `${view.viewer.name} · ${admin ? "관리자" : student ? "학생" : "교사"}`
              : "학교의 배움과 성장을 연결하는 기록"}
          </p>
        </div>
        {view && (
          <Button disabled={busy} onClick={() => void endSession()}>
            로그아웃
          </Button>
        )}
      </header>
      {pilot && (
        <section className="trace-card trace-pilot-banner" aria-label="교사 시험판 안내">
          <h2>교사 시험판 · 0.1</h2>
          <p>
            가상 학생 자료로 성적·활동 확인 → 모의 평가 → 동료 교사와 비교·토론을 체험해 주세요.
            실제 학생 개인정보는 입력하지 마세요.
          </p>
          <p>
            이 시험판은 시트 양식(CSV)으로 자료를 등록합니다. PDF 전송과 Drive 자료 가져오기는 준비
            중입니다.
          </p>
          {view && !student && !preview && (
            <details>
              <summary>15분 체험 순서</summary>
              <ol>
                <li>가상 학생을 선택하고 ‘모의 서류평가’에서 성적·출결을 확인합니다.</li>
                <li>창체·세특을 학년과 활동 영역·교과군별로 살펴봅니다.</li>
                <li>근거를 선택해 내 평가 초안을 저장합니다.</li>
                <li>평가를 공유하고 담당 동료 교사의 관점과 비교합니다.</li>
                <li>토론 의견을 남기고 아래 ‘시험판 사용 의견’에 불편한 점을 적습니다.</li>
              </ol>
            </details>
          )}
        </section>
      )}
      {error && (
        <p className="trace-error" role="alert">
          {error}{" "}
          {view
            ? "입력 내용은 그대로 두었습니다. 다시 저장하거나 새로 불러와 확인하세요."
            : "입력한 내용을 확인한 뒤 다시 시도해 주세요."}
        </p>
      )}
      {priorEntry && (
        <p role="status" className="trace-status">
          {priorEntry}
        </p>
      )}
      {message && (
        <p role="status" className="trace-status">
          {message}
        </p>
      )}
      {issued && (
        <Issued value={issued} students={view?.students ?? []} onClose={() => setIssued(null)} />
      )}
      {logoutResult && (
        <section className="trace-card">
          <p role="status">{logoutMessage(logoutResult)}</p>
          {!logoutResult.cookiesCleared && (
            <Button disabled={busy} onClick={() => void endSession()}>
              로그아웃 다시 확인
            </Button>
          )}
        </section>
      )}
      {!enabled ? (
        <section className="trace-card">
          <h2>학교 사이트 연결 준비</h2>
          <p>Google 저장소와 로그인 주소를 설정하면 교사·학생이 이 화면에서 접속할 수 있습니다.</p>
          <p>운영 설정 안내: docs/SCHOOL_DEPLOYMENT.md</p>
        </section>
      ) : !view ? (
        logoutPending ? (
          <section className="trace-card" aria-busy="true">
            <p role="status">화면의 개인정보를 지웠습니다. 로그아웃을 처리하고 있습니다.</p>
          </section>
        ) : !login ? (
          <section className="trace-card" aria-busy={!error}>
            <p role="status">
              {error
                ? "접속 상태를 확인하지 못했습니다. 잠시 후 다시 시도해 주세요."
                : loadWaiting
                  ? "접속 상태 확인이 평소보다 오래 걸리고 있습니다. 잠시 기다려 주세요."
                  : loadPending
                    ? "접속 상태를 확인하고 있습니다."
                    : "접속 상태 확인을 준비하고 있습니다."}
            </p>
            {error && <Button onClick={() => void load()}>접속 상태 다시 확인</Button>}
          </section>
        ) : (
          <LoginPanel
            studentLogin={studentLogin}
            busy={busy}
            run={run}
            onIssued={setIssued}
            onLogin={async () => {
              endedSession.current = false;
              setLogoutResult(null);
              window.history.replaceState(null, "", "/school");
              await load();
            }}
          />
        )
      ) : (
        <>
          {view.maintenance && (
            <p className="trace-status">
              점검 중입니다. 자료 조회는 가능하며 작성 내용은 점검 종료 후 저장할 수 있습니다.
            </p>
          )}
          <nav className="trace-toolbar">
            <Button
              disabled={busy}
              onClick={() => {
                if (select("")) setPerspective("");
              }}
            >
              전체 목록
            </Button>
            {admin && (
              <>
                <label>
                  <input
                    type="checkbox"
                    disabled={busy}
                    checked={archive}
                    onChange={(e) => {
                      if (select("")) setArchive(e.target.checked);
                    }}
                  />{" "}
                  졸업·교체 보관 자료 포함
                </label>
                {
                  <label>
                    화면 검토{" "}
                    <select
                      disabled={busy}
                      value={perspective}
                      onChange={(e) => {
                        if (select(selection)) setPerspective(e.target.value);
                      }}
                    >
                      <option value="">관리자</option>
                      {view.students.some((s) => s.id === selection && isKeyIssued(s)) && (
                        <option value="student">학생 화면 · 읽기 전용</option>
                      )}
                      {view.members
                        .filter((m) => m.role === "teacher")
                        .map((m) => (
                          <option key={m.id} value={"teacher:" + m.id}>
                            {m.name} 교사 화면 · 읽기 전용
                          </option>
                        ))}
                    </select>
                  </label>
                }
              </>
            )}
            <Button disabled={busy} onClick={() => void load()}>
              새로 불러오기
            </Button>
          </nav>
          {admin && !preview && (
            <KeySlips
              students={view.students}
              members={view.members}
              disabled={busy || view.maintenance}
            />
          )}
          {!selection ? (
            <>
              <section className="trace-card">
                <h2>{student ? "나의 연구 공간" : "학생 목록"}</h2>
                {admin && !preview && !pilot && (
                  <p className="trace-status">
                    학생부 PDF 등록: 아래에서 학생을 선택한 뒤 상단의 ‘학생부 PDF’ 탭을 누르세요.
                    학생이 없으면 먼저 명부를 등록하세요.
                  </p>
                )}
                <Field label="이름·학번·학급 검색">
                  <input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="검색어를 입력하세요"
                  />
                </Field>
                <div className="trace-grid">
                  {view.students
                    .filter((s) => [s.name, s.number, s.className].some((x) => x.includes(search)))
                    .map((s) => (
                      <button className="trace-student" key={s.id} onClick={() => select(s.id)}>
                        <strong>{s.name}</strong>
                        <span>
                          {s.number} · {s.grade}학년 {s.className}
                        </span>
                        {s.status === "graduated" && (
                          <small>{s.replacement ? "교체 보관된 이전 명부" : "졸업 자료"}</small>
                        )}
                        {!isKeyIssued(s) && <small>인증키 미발급 · 로그인 불가</small>}
                      </button>
                    ))}
                </div>
                {view.students.length === 0 && (
                  <p>현재 배정된 학생이 없습니다. 관리자에게 배정을 요청하세요.</p>
                )}
              </section>
              {admin && !preview && !pilot && (
                <StudentDriveImport
                  students={view.students}
                  directoryRevision={view.directoryRevision}
                  disabled={busy || view.maintenance}
                  reload={load}
                />
              )}
              {admin && !preview && <AdminPanel view={view} busy={busy} save={save} run={run} />}
            </>
          ) : (
            view.student && (
              <>
                <section className="trace-card">
                  <h2>{view.student.name}의 연구 공간</h2>
                  {admin && !preview && view.student.status === "active" && (
                    <Button
                      disabled={busy || view.maintenance}
                      onClick={() => openKeySlips(view.student!.id)}
                    >
                      인증키 발급·재발급
                    </Button>
                  )}
                  {!isKeyIssued(view.student) && <p>인증키 미발급 · 로그인 불가</p>}
                  <p>
                    {view.student.grade}학년 · {view.student.number} · {view.student.className}
                  </p>
                  <p>
                    {view.student.grade === 1
                      ? "학생부 없이 시작해도 됩니다. 관심 주제 → 연구 계획 → 활동 → 성찰 순서로 기록하고 선생님의 피드백을 확인하세요."
                      : "학생부와 성적을 참고해 탐구를 계획하고, 활동 과정과 성찰을 이어서 기록하세요."}
                  </p>
                  {preview && (
                    <p className="trace-status">
                      선택한 역할에 허용된 내용만 확인하는 읽기 전용 화면입니다.
                    </p>
                  )}
                </section>
                {!student && (!preview || canViewFiles) && (
                  <nav className="trace-toolbar" aria-label="학생 작업 공간">
                    <Button
                      disabled={busy}
                      aria-pressed={studentTab === "research"}
                      onClick={() => changeStudentTab("research")}
                    >
                      연구 기록
                    </Button>
                    {canViewFiles && (
                      <Button
                        disabled={busy}
                        aria-pressed={studentTab === "files"}
                        onClick={() => changeStudentTab("files")}
                      >
                        학생부 PDF
                      </Button>
                    )}
                    {!preview && (
                      <Button
                        disabled={busy}
                        aria-pressed={studentTab === "review"}
                        onClick={() => changeStudentTab("review")}
                      >
                        모의 서류평가
                      </Button>
                    )}
                  </nav>
                )}
                {view.student && studentTab === "research" && (
                  <StudentGradePanel
                    studentId={view.student.id}
                    role={preview ? "student" : admin ? "admin" : student ? "student" : "teacher"}
                    refreshToken={String(portfolioRefresh)}
                  />
                )}
                {studentTab === "files" && canViewFiles ? (
                  <section className="trace-card" aria-labelledby="trace-student-files-title">
                    <h2 id="trace-student-files-title">학생부 PDF</h2>
                    <p>
                      선택한 학생의 학생부를 학년도별로 보관하고 확인합니다. 학생에게는 원문이
                      공개되지 않습니다.
                    </p>
                    {!preview && (
                      <Button disabled={busy} onClick={() => changeStudentTab("review")}>
                        검수한 성적 대시보드 열기
                      </Button>
                    )}
                    {admin && !readonly ? (
                      <>
                        <h3>PDF 등록</h3>
                        <p>
                          학년도를 확인하세요. PDF 한 개당 최대 20MiB(20,971,520바이트)까지 보관할
                          수 있습니다. 자동 추출은 글자층이 있는 {recordPdfSize(PDF_READ_LIMIT)}{" "}
                          이하의 PDF에서 시도할 수 있습니다. 40쪽 또는 60초를 넘기거나 원문을 확인할
                          수 없으면 중단합니다.
                        </p>
                        <Upload
                          key={view.student.id}
                          student={view.student}
                          busy={busy}
                          run={run}
                          reload={load}
                          onDirty={(v) => {
                            dirty.current = v;
                          }}
                        />
                      </>
                    ) : (
                      <p>
                        {readonly
                          ? "현재는 읽기 전용입니다. 등록된 PDF를 확인할 수 있습니다."
                          : "PDF 등록은 관리자에게 요청하세요."}
                      </p>
                    )}
                    {!readonly &&
                      (admin ? (
                        <p>
                          ‘성적·활동 추출’에서 ‘PDF 읽기’를 누르고 원문과 초안을 대조하세요. 자동
                          추출이 어려우면 모의 서류평가 → 관리자 · 시트 양식과 자료 가져오기에서
                          CSV를 확인하세요. 반영하면 선택한 종류의 기존 자료 전체가 교체됩니다.
                        </p>
                      ) : (
                        <p>성적·출결·활동 자료 반영은 관리자에게 요청하세요.</p>
                      ))}
                    <h3>등록된 PDF ({view.document?.files.length || 0})</h3>
                    <StudentFileActions
                      key={view.student!.id + ":" + String(preview)}
                      enabled={Boolean(admin && !preview && !pilot)}
                    >
                      {view.document?.files.length ? (
                        view.document.files.map((f) => (
                          <div key={f.id}>
                            <a
                              href={`/api/trace/files?student=${view.student!.id}&id=${f.id}`}
                              target="_blank"
                              rel="noreferrer"
                            >
                              {f.year}학년도 · {f.name} ({recordPdfSize(f.bytes)})
                            </a>

                            {admin &&
                              !preview &&
                              !pilot &&
                              !readonly &&
                              !view.maintenance &&
                              typeof view.revision === "number" && (
                                <RecordExtraction
                                  onAccessLost={discard}
                                  key={[
                                    view.viewer.id,
                                    view.student!.id,
                                    f.id,
                                    f.sha256,
                                    view.directoryRevision,
                                    view.revision,
                                  ].join(":")}
                                  student={view.student!}
                                  file={f}
                                  viewerId={view.viewer.id}
                                  directoryRevision={view.directoryRevision}
                                  studentRevision={view.revision}
                                  reload={load}
                                />
                              )}
                            {admin && !preview && !pilot && (
                              <StudentFileDetach
                                studentId={view.student!.id}
                                file={f}
                                disabled={busy || view.maintenance}
                                reload={async () => {
                                  // A revoked session can still be mounted until React commits the reset.
                                  const expected = loadNumber.current.value + 1;
                                  await load(true);
                                  if (endedSession.current || loadNumber.current.value !== expected)
                                    throw new Error("접속 상태를 다시 확인하세요.");
                                }}
                              />
                            )}
                          </div>
                        ))
                      ) : (
                        <p>아직 등록된 학생부 PDF가 없습니다.</p>
                      )}
                    </StudentFileActions>
                  </section>
                ) : studentTab === "review" && !student && !preview ? (
                  <>
                    {!pilot && (
                      <details className="trace-card">
                        <summary>학생부 원문 파일</summary>
                        <p>평가 근거의 출처 페이지를 원문과 대조하세요.</p>
                        {view.document?.files.length ? (
                          view.document.files.map((f) => (
                            <p key={f.id}>
                              <a
                                href={`/api/trace/files?student=${view.student!.id}&id=${f.id}`}
                                target="_blank"
                                rel="noreferrer"
                              >
                                {f.year} · {f.name}
                              </a>
                            </p>
                          ))
                        ) : (
                          <p>등록된 원문이 없습니다. 구조화 시트 자료부터 준비할 수 있습니다.</p>
                        )}
                        <Button disabled={busy} onClick={() => changeStudentTab("files")}>
                          {admin && !readonly ? "학생부 PDF 등록·확인" : "학생부 PDF 확인"}
                        </Button>
                      </details>
                    )}
                    <DocumentReview
                      onAccessLost={discard}
                      notes={studentNotes(view.student.accountId, view.document?.entries ?? [])}
                      key={view.student.id + "_" + view.viewer.id}
                      studentId={view.student.id}
                      viewerId={view.viewer.id}
                      archive={archive}
                      disabled={!!readonly || busy}
                      onDirty={(v) => {
                        dirty.current = v;
                      }}
                      DataManagement={ReviewSheetImport}
                    />
                  </>
                ) : (
                  <>
                    {!readonly && (
                      <EntryForm
                        key={view.student.id + "_" + (edit?.id || "new") + "_" + editorVersion}
                        entry={edit}
                        references={referenceDraft}
                        onRemoveReference={(id) => {
                          setReferenceDraft((v) => v.filter((c) => c.id !== id));
                          dirty.current = true;
                        }}
                        student={view.student}
                        allowed={allowed}
                        shareTargets={view.shareTargets || []}
                        busy={busy}
                        onDirty={() => {
                          dirty.current = true;
                        }}
                        onCancel={() => {
                          dirty.current = false;
                          setReferenceDraft([]);
                          setEdit(null);
                        }}
                        onSubmit={(v) =>
                          run(async () => {
                            await save("saveEntry", v);
                            dirty.current = false;
                            setReferenceDraft([]);
                            setEdit(null);
                            setEditorVersion((n) => n + 1);
                          })
                        }
                      />
                    )}
                    <section className="trace-card">
                      <h2>기록과 피드백</h2>
                      {view.document?.entries.map((e) => (
                        <article className="trace-entry" key={e.id}>
                          <div className="trace-toolbar">
                            <small>
                              {kinds[e.kind]} · {e.authorName} ·{" "}
                              {new Date(e.updatedAt).toLocaleDateString("ko-KR")}
                            </small>
                            {e.kind !== "counseling" && !preview && (
                              <label>
                                <input
                                  type="checkbox"
                                  checked={selectedEntries.includes(e.id)}
                                  onChange={(x) =>
                                    setSelectedEntries(
                                      x.target.checked
                                        ? [...selectedEntries, e.id]
                                        : selectedEntries.filter((id) => id !== e.id),
                                    )
                                  }
                                />{" "}
                                도움말에 포함
                              </label>
                            )}
                          </div>
                          <h3>{e.title}</h3>
                          <p className="trace-body">{e.body}</p>
                          {e.references?.map((c) => (
                            <p key={c.id + "_" + c.number}>
                              <CitationLink citation={c} perspective={perspective} />
                            </p>
                          ))}
                          {e.kind === "counseling" && (
                            <small>
                              {e.sharedWith.length
                                ? "지정한 담당 교사에게 읽기 공유"
                                : "작성자와 관리자만 열람"}
                            </small>
                          )}
                          <div className="trace-toolbar">
                            {!readonly && e.authorId === view.viewer.id && (
                              <Button
                                disabled={busy}
                                onClick={() => {
                                  if (
                                    dirty.current &&
                                    !window.confirm("저장하지 않은 기록을 버리고 수정할까요?")
                                  )
                                    return;
                                  dirty.current = false;
                                  setReferenceDraft(e.references || []);
                                  setEdit(e);
                                }}
                              >
                                수정
                              </Button>
                            )}
                            {!preview && e.revision > 1 && (
                              <Button
                                disabled={busy || loadPending}
                                onClick={() =>
                                  void run(async () => {
                                    if (loadRequest.current) return;
                                    const attempt = loadNumber.current.value;
                                    const old = await api<Entry>(
                                      `/api/trace/history?student=${view.student!.id}&entry=${e.id}&revision=${e.revision - 1}`,
                                    );
                                    if (attempt === loadNumber.current.value)
                                      setPriorEntry("직전 기록: " + old.title + "\n" + old.body);
                                  })
                                }
                              >
                                직전 버전 확인
                              </Button>
                            )}
                          </div>
                        </article>
                      ))}
                      {!view.document?.entries.length && <p>아직 작성된 기록이 없습니다.</p>}
                      <div className="trace-toolbar">
                        <Button disabled={!page} onClick={() => setPage(page - 1)}>
                          이전
                        </Button>
                        <span>{page + 1} 페이지</span>
                        <Button disabled={!view.hasNext} onClick={() => setPage(page + 1)}>
                          다음
                        </Button>
                      </div>
                    </section>
                    {student && view.student && (
                      <StudentPortfolioPanel
                        studentId={view.student.id}
                        refreshToken={String(portfolioRefresh)}
                      />
                    )}
                    {!preview && (
                      <section className="trace-card">
                        <h2>AI 도움말 · 선택 사항</h2>
                        <p>
                          유료 AI나 API가 없어도 모든 기록 기능을 사용할 수 있습니다. 기록을 선택해
                          질문 문구를 만들고, 개인정보를 확인한 뒤 원하는 AI에 직접 붙여 넣으세요.
                        </p>
                        <Button
                          disabled={busy || loadPending || !selectedEntries.length}
                          onClick={() =>
                            void run(async () => {
                              if (loadRequest.current) return;
                              const attempt = loadNumber.current.value;
                              const r = await post<{ prompt: string }>("/api/trace/prompt", {
                                studentId: selection,
                                entryIds: selectedEntries,
                              });
                              if (attempt === loadNumber.current.value) setPrompt(r.prompt);
                            })
                          }
                        >
                          선택 기록으로 질문 문구 만들기
                        </Button>
                        {prompt && (
                          <>
                            <Field label="보낼 내용을 직접 검토하고 수정하세요">
                              <textarea
                                rows={10}
                                value={prompt}
                                onChange={(e) => setPrompt(e.target.value)}
                              />
                            </Field>
                            <Button
                              onClick={() =>
                                void run(async () => {
                                  await navigator.clipboard.writeText(prompt);
                                  setMessage("질문 문구를 복사했습니다.");
                                })
                              }
                            >
                              복사
                            </Button>
                            <Button onClick={() => download("TRACE-연구-질문.txt", prompt)}>
                              문구 파일로 받기
                            </Button>
                            <OptionalAI prompt={prompt} run={run} busy={busy} />
                          </>
                        )}
                      </section>
                    )}
                  </>
                )}
                {admin && !preview && view.student.status === "active" && (
                  <StudentAdmin
                    key={view.student.id + view.directoryRevision}
                    view={view}
                    busy={busy}
                    run={run}
                    save={save}
                    onGraduate={() => select("")}
                    canReplace={() => {
                      if (!dirty.current) return true;
                      setError(
                        "저장하지 않은 입력이 있습니다. 먼저 저장하거나 취소한 뒤 명부 교체를 진행하세요.",
                      );
                      return false;
                    }}
                    onReplaced={(id) => {
                      select(id);
                      setMessage(
                        "이전 명부를 보관하고 새 명부를 만들었습니다. PDF 연결은 학생부 가져오기에서 별도로 진행하세요.",
                      );
                    }}
                  />
                )}
              </>
            )
          )}
          {!pilot && (
            <LibraryPanel
              key={perspective || "own"}
              viewer={view.viewer}
              perspective={perspective}
              readOnly={!!preview}
              maintenance={view.maintenance}
              onUse={
                view.student && !readonly
                  ? (m) => {
                      if (busy) return;
                      setReferenceDraft((v) =>
                        v.some((c) => c.id === m.id)
                          ? v.map((c) => (c.id === m.id ? { id: m.id, number: m.number } : c))
                          : [...v, { id: m.id, number: m.number }].slice(0, 10),
                      );
                      dirty.current = true;
                      setMessage(
                        "작성 중인 기록에 참고자료를 선택했습니다. 기록을 저장하면 함께 보관됩니다.",
                      );
                    }
                  : undefined
              }
            />
          )}
          {feedback && (!student || studentFeedback) && !preview && (
            <PilotFeedback key={view.viewer.id} admin={!!admin} pilot={pilot} student={!!student} />
          )}
          {view.references.length > 0 && (
            <section className="trace-card">
              <h2>기존에 등록한 입학 자료 링크</h2>
              <p>
                희망 진로의 전형과 평가 관점을 살펴보고 연구 주제를 구체화하세요. 자료의 적용 연도와
                확인 날짜를 함께 확인하세요.
              </p>
              {view.references.map((r) => (
                <article key={r.id}>
                  <a href={r.url} target="_blank" rel="noreferrer">
                    {r.title}
                  </a>
                  <p>
                    {r.admissionYear}학년도 · 확인 {r.checkedAt}
                  </p>
                  <p>{r.notes}</p>
                </article>
              ))}
              {!view.references.length && (
                <p>관리자가 공식 자료를 등록하면 여기에서 확인할 수 있습니다.</p>
              )}
            </section>
          )}
        </>
      )}
    </main>
  );
}

function StudentLoginCard({
  busy,
  run,
  onLogin,
}: {
  busy: boolean;
  run: (f: () => Promise<unknown>) => Promise<void>;
  onLogin: () => Promise<void>;
}) {
  const [loginId, setLoginId] = useState("");
  const [key, setKey] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [error, setError] = useState("");
  const normalized = normalizeLoginId(loginId);
  const placement = normalized ? parseStudentNumber(normalized.number) : null;
  return (
    <section className="trace-card trace-login" aria-labelledby="trace-student-login-title">
      <div className="trace-login-heading">
        <h2 id="trace-student-login-title">학생 아이디 로그인</h2>
      </div>
      <form
        aria-label="학생 아이디 로그인"
        onSubmit={(event) => {
          event.preventDefault();
          if (busy) return;
          setError("");
          void run(async () => {
            try {
              await post("/api/trace/auth/student-login", { loginId, key });
            } catch (failure) {
              setError(failure instanceof Error ? failure.message : "처리하지 못했습니다.");
              setKey("");
              setShowKey(false);
              return;
            }
            setKey("");
            setShowKey(false);
            await onLogin();
          });
        }}
      >
        <Field label="학생 아이디">
          <input
            name="loginId"
            inputMode="numeric"
            autoComplete="username"
            placeholder="2026-10101"
            required
            maxLength={40}
            disabled={busy}
            value={loginId}
            aria-describedby="trace-student-id-help trace-student-id-preview"
            onChange={(event) => setLoginId(event.target.value)}
          />
        </Field>
        <p className="trace-student-login-help" id="trace-student-id-help">
          숫자만 입력해도 됩니다
        </p>
        <p className="trace-login-preview" id="trace-student-id-preview" aria-live="polite">
          {normalized &&
            placement &&
            `${normalized.year}학년도 ${placement.grade}학년 ${placement.classNumber}반 ${placement.numberInClass}번`}
        </p>
        <div className="trace-login-key-row">
          <Field label="인증키">
            <input
              name="key"
              type={showKey ? "text" : "password"}
              autoComplete="off"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              required
              maxLength={256}
              disabled={busy}
              value={key}
              aria-describedby="trace-student-key-help"
              onChange={(event) => setKey(event.target.value)}
            />
          </Field>
          <Button
            type="button"
            disabled={busy}
            aria-pressed={showKey}
            onClick={() => setShowKey(!showKey)}
          >
            {showKey ? "키 숨기기" : "키 보기"}
          </Button>
        </div>
        <p className="trace-student-login-help" id="trace-student-key-help">
          영문 대소문자는 구분하지 않습니다. 인증키는 담임 선생님께 받은 쪽지를 확인하세요.
        </p>
        {error && (
          <p className="trace-error" role="alert">
            {error}
          </p>
        )}
        <Button className="trace-login-submit" type="submit" disabled={busy}>
          {busy ? "확인 중…" : "학생 로그인"}
        </Button>
      </form>
    </section>
  );
}

function LoginPanel({
  studentLogin,
  busy,
  run,
  onLogin,
  onIssued,
}: {
  studentLogin: boolean;
  busy: boolean;
  run: (f: () => Promise<unknown>) => Promise<void>;
  onLogin: () => Promise<void>;
  onIssued: (v: Result) => void;
}) {
  const [verifiedRole, setVerifiedRole] = useState<"teacher" | "student" | null>(null),
    [setup, setSetup] = useState(false),
    [loginError, setLoginError] = useState("");
  const staffCard = useRef<HTMLElement>(null);
  const keyInput = useRef<HTMLInputElement>(null);
  const loginAttempt = useRef(0);
  const loginRequest = useRef<AbortController | null>(null);
  const [loginWaiting, setLoginWaiting] = useState(false);
  const EntryLayout = studentLogin ? "div" : "section";
  useEffect(() => {
    if (verifiedRole) keyInput.current?.focus();
  }, [verifiedRole]);
  useEffect(
    () => () => {
      loginAttempt.current++;
      loginRequest.current?.abort();
    },
    [],
  );
  useEffect(() => {
    const query = new URLSearchParams(window.location.search),
      v = query.get("verify");
    const messages: Record<string, string> = {
      state:
        "Google 계정 확인이 만료되었거나 중단되었습니다. ‘1. Google 계정 확인’부터 다시 시작하세요.",
      exchange:
        "Google 로그인 연결을 완료하지 못했습니다. 다시 시도해도 계속되면 관리자에게 문의하세요.",
      identity: "Google 계정을 확인하지 못했습니다. ‘1. Google 계정 확인’부터 다시 시작하세요.",
      access:
        "이 계정으로 접속할 수 없습니다. 선택한 Google 계정과 관리자에게 등록한 정보를 확인하세요.",
      storage:
        "학교 저장소에 연결하지 못했습니다. 잠시 후 ‘1. Google 계정 확인’부터 다시 시도하세요.",
    };
    const reason = query.get("reason") || "";
    const displayReason = [
      "exchange_network",
      "exchange_invalid_client",
      "exchange_invalid_grant",
      "exchange_invalid_request",
      "exchange_response",
    ].includes(reason)
      ? "exchange"
      : reason;
    queueMicrotask(() => {
      if (query.get("login") === "failed")
        setLoginError(
          Object.hasOwn(messages, displayReason)
            ? messages[displayReason] +
                (studentLogin && displayReason === "access"
                  ? " 학생은 학생 아이디 로그인을 이용하세요."
                  : "")
            : "Google 계정 확인을 완료하지 못했습니다. ‘1. Google 계정 확인’부터 다시 시작하세요.",
        );
      else if (v === "student" || v === "teacher") setVerifiedRole(v);
    });
    if (studentLogin && (query.has("verify") || query.get("login") === "failed")) {
      staffCard.current?.scrollIntoView({ block: "start" });
      staffCard.current?.focus({ preventScroll: true });
    }
  }, [studentLogin]);
  const studentVerification = verifiedRole === "student";
  const adminTools = !studentVerification && (
    <details className="trace-entry-admin-tools">
      <summary>관리자 설정 · 계정 인계</summary>
      <p>
        최초 개설 또는 관리자 인계를 진행할 때만 이용합니다. 해당 관리자 Google 계정을 먼저 확인해
        주세요.
      </p>
      <AdminTransferAccept busy={busy} run={run} onLogin={onLogin} />
      <Button type="button" disabled={busy} aria-expanded={setup} onClick={() => setSetup(!setup)}>
        관리자 최초 설정
      </Button>
      {setup && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const form = e.currentTarget;
            void run(async () => {
              onIssued(
                await post<Result>(
                  "/api/trace/auth/bootstrap",
                  Object.fromEntries(new FormData(form)),
                ),
              );
              form.reset();
              setSetup(false);
            });
          }}
        >
          <p>서버 설정 시 보관한 초기 설정키를 입력하세요.</p>
          <Field label="초기 설정키">
            <input disabled={busy} type="password" name="setupKey" required autoComplete="off" />
          </Field>
          <Field label="학교 이름">
            <input disabled={busy} name="schoolName" required maxLength={100} />
          </Field>
          <Field label="관리자 이름">
            <input disabled={busy} name="name" required maxLength={80} />
          </Field>
          <Button disabled={busy}>학교 초기 설정</Button>
        </form>
      )}
      <details>
        <summary>관리자 개인 비밀번호 분실 복구</summary>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const f = e.currentTarget;
            void run(async () => {
              onIssued(
                await post<Result>("/api/trace/auth/recover", Object.fromEntries(new FormData(f))),
              );
              f.reset();
            });
          }}
        >
          <p>
            현재 관리자 Google 계정을 먼저 확인한 뒤, 서버 설정 시 별도 보관한 관리자 복구키를
            입력하세요.
          </p>
          <Field label="관리자 복구키">
            <input disabled={busy} type="password" name="recoveryKey" required autoComplete="off" />
          </Field>
          <Button disabled={busy}>개인 비밀번호 복구 · 기존 세션 회수</Button>
        </form>
      </details>
    </details>
  );
  return (
    <EntryLayout className="trace-entry-layout" aria-label="TRACE 공통 접속">
      <div className="trace-entry-intro">
        <p className="trace-entry-kicker">배움을 잇는 기록, TRACE</p>
        <h2>
          질문이 연구가 되고,
          <br />
          기록이 성장으로.
        </h2>
        <p className="trace-entry-description">
          학생은 탐구의 과정을 남기고,
          <br />
          선생님은 기록을 함께 읽으며 다음 질문을 찾습니다.
        </p>
        <div className="trace-entry-path" aria-label="질문에서 성찰로 이어지는 연구 과정">
          <span>질문</span>
          <i aria-hidden="true">→</i>
          <span>탐구</span>
          <i aria-hidden="true">→</i>
          <span>활동</span>
          <i aria-hidden="true">→</i>
          <span>성찰</span>
        </div>
        <section className="trace-entry-guide" aria-labelledby="trace-entry-guide-title">
          <div className="trace-entry-guide-heading">
            <span className="trace-entry-guide-mark" aria-hidden="true">
              i
            </span>
            <h3 id="trace-entry-guide-title">접속 전 확인하세요</h3>
          </div>
          <ol>
            {studentLogin ? (
              <>
                <li>
                  <strong>학생은 아이디와 인증키로</strong>
                  <p>
                    학년도와 학번을 붙인 아이디(예: 2026-10101)와 담임 선생님께 받은 인증키를
                    입력합니다.
                  </p>
                </li>
                <li>
                  <strong>교직원은 Google 계정 확인 뒤 인증키로</strong>
                  <p>관리자에게 미리 알려 준 Google 계정으로 확인한 뒤 인증키를 입력합니다.</p>
                </li>
              </>
            ) : (
              <>
                <li>
                  <strong>등록된 Google 계정으로 확인</strong>
                  <p>
                    관리자에게 등록한 Google 계정을 사용해 주세요. 별도 가입 없이 등록된 계정만
                    접속할 수 있습니다.
                  </p>
                </li>
                <li>
                  <strong>인증키로 로그인</strong>
                  <p>발급받은 인증키를 입력합니다.</p>
                </li>
              </>
            )}
            <li>
              <strong>나에게 맞는 공간으로 이동</strong>
              <p>로그인이 끝나면 등록된 권한에 따라 관리자·교사·학생 화면이 자동으로 열립니다.</p>
            </li>
          </ol>
        </section>
        <p className="trace-entry-footnote">
          학생은 자신의 연구 기록과 공개된 피드백을 확인합니다.
          <br />
          학생부 원문과 모의 서류평가는 권한이 있는 교사에게만 제공됩니다.
        </p>
      </div>
      <div className={"trace-entry-account" + (studentLogin ? " trace-login-cards" : "")}>
        {studentLogin && <StudentLoginCard busy={busy} run={run} onLogin={onLogin} />}
        <section
          className="trace-card trace-login"
          aria-labelledby="trace-login-title"
          ref={staffCard}
          tabIndex={studentLogin ? -1 : undefined}
        >
          <div className="trace-login-heading">
            <span className="trace-login-symbol" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none">
                <path
                  d="M6 4.5h12v15H6zM9 8h6M9 12h6M9 16h3"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </span>
            <p className="trace-entry-kicker">WELCOME TO TRACE</p>
            <h2 id="trace-login-title">
              {studentLogin ? "교직원 로그인(Google)" : "등록된 계정으로 접속"}
            </h2>
            <p>등록된 계정을 확인하고 인증키를 입력하세요.</p>
          </div>
          {loginError && (
            <p className="trace-error" role="alert">
              {loginError}
            </p>
          )}
          <div className="trace-login-step">
            <span aria-hidden="true">01</span>
            <strong>계정 확인</strong>
          </div>
          <a
            className="trace-button trace-google-button"
            href="/api/trace/auth/start?role=auto"
            aria-disabled={busy}
            aria-describedby={busy ? "trace-google-busy-help" : undefined}
            onClick={(event) => {
              if (busy) event.preventDefault();
            }}
          >
            <span className="trace-google-letter" aria-hidden="true">
              G
            </span>
            1. Google 계정 확인
          </a>
          {busy && (
            <p className="trace-login-guidance" id="trace-google-busy-help">
              로그인 확인 중에는 Google 계정 확인을 진행할 수 없습니다. 잠시만 기다려 주세요.
            </p>
          )}
          <p className="trace-login-account-note">
            {studentLogin
              ? "교사·관리자는 등록된 Google 계정으로 확인합니다."
              : "교사·학생 구분을 선택할 필요 없이 등록된 계정으로 확인합니다."}
          </p>
          <form
            aria-label="인증키 로그인"
            onSubmit={(e) => {
              e.preventDefault();
              if (busy || loginRequest.current) return;
              const form = e.currentTarget;
              void run(async () => {
                const attempt = ++loginAttempt.current;
                const controller = new AbortController();
                loginRequest.current = controller;
                setLoginWaiting(false);
                const waitingTimer = setTimeout(() => {
                  if (attempt === loginAttempt.current && !controller.signal.aborted)
                    setLoginWaiting(true);
                }, 8000);
                try {
                  if (!verifiedRole) throw new Error("‘1. Google 계정 확인’을 먼저 완료해 주세요.");
                  await requestJson(
                    "/api/trace/auth/finish",
                    {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify(Object.fromEntries(new FormData(form))),
                      signal: controller.signal,
                    },
                    { timeoutMs: 45000 },
                  );
                  if (attempt !== loginAttempt.current || controller.signal.aborted) return;
                  form.reset();
                  await onLogin();
                } catch (error) {
                  if (attempt !== loginAttempt.current || controller.signal.aborted) return;
                  if (
                    error instanceof Error &&
                    "code" in error &&
                    error.code === "LOGIN_GOOGLE_REQUIRED"
                  ) {
                    setVerifiedRole(null);
                    window.history.replaceState(null, "", "/school");
                  }
                  throw error;
                } finally {
                  clearTimeout(waitingTimer);
                  if (attempt === loginAttempt.current) {
                    loginRequest.current = null;
                    setLoginWaiting(false);
                  }
                }
              });
            }}
          >
            <div className="trace-login-step">
              <span aria-hidden="true">02</span>
              <strong>인증키 입력</strong>
            </div>
            {!verifiedRole && (
              <p className="trace-login-guidance" id="trace-login-verify-help" role="status">
                먼저 &apos;1. Google 계정 확인&apos;을 진행하세요. 확인 후 이 화면에서 인증키로
                로그인할 수 있습니다.
              </p>
            )}
            {studentVerification && (
              <fieldset disabled={busy} className="trace-login-student">
                <legend>학생 본인 확인</legend>
                <Field label="이름">
                  <input name="name" required maxLength={80} autoComplete="name" />
                </Field>
                <div className="trace-login-identity-grid">
                  <Field label="학번">
                    <input name="number" required maxLength={30} autoComplete="off" />
                  </Field>
                  <Field label="생년월일">
                    <input name="birthDate" type="date" required autoComplete="bday" />
                  </Field>
                </div>
              </fieldset>
            )}
            <Field label="인증키">
              <input
                ref={keyInput}
                readOnly={busy}
                type="password"
                name="key"
                required
                autoComplete="current-password"
                placeholder="인증키"
                aria-describedby={
                  verifiedRole
                    ? "trace-login-key-help"
                    : "trace-login-key-help trace-login-verify-help"
                }
              />
            </Field>
            <p className="trace-login-help" id="trace-login-key-help">
              인증키는 관리자에게 문의하세요.
            </p>
            <Button className="trace-login-submit" disabled={busy || !verifiedRole} type="submit">
              {busy ? "확인 중…" : "로그인"}
            </Button>
            {loginWaiting && (
              <p className="trace-login-guidance" role="status">
                로그인 확인이 평소보다 오래 걸리고 있습니다. 잠시 기다려 주세요.
              </p>
            )}
          </form>
          <p className="trace-login-private">
            학생 자료를 다루는 공간입니다.
            <br />
            공용 기기에서는 이용을 마친 뒤 로그아웃해 주세요.
          </p>
          {studentLogin && adminTools}
        </section>
        {!studentLogin && adminTools}
      </div>
    </EntryLayout>
  );
}
function EntryForm({
  entry,
  references,
  onRemoveReference,
  student,
  allowed,
  shareTargets,
  busy,
  onSubmit,
  onCancel,
  onDirty,
}: {
  references: Citation[];
  onRemoveReference: (id: string) => void;
  entry: Entry | null;
  student: Student;
  allowed: EntryKind[];
  shareTargets: { id: string; name: string }[];
  busy: boolean;
  onSubmit: (v: unknown) => Promise<void>;
  onCancel: () => void;
  onDirty: () => void;
}) {
  const [kind, setKind] = useState<EntryKind>(entry?.kind || allowed[0]),
    [shared, setShared] = useState(entry?.sharedWith || []);
  const [publication, setPublication] = useState<Entry["feedbackPublication"]>(
    entry?.feedbackPublication || (entry?.kind === "feedback" ? "published" : "draft"),
  );
  return (
    <form
      className="trace-card"
      onChange={onDirty}
      onSubmit={(e) => {
        e.preventDefault();
        const f = e.currentTarget;
        void onSubmit({
          references,
          id: entry?.id,
          studentId: student.id,
          revision: entry?.revision || 0,
          kind,
          ...(kind === "feedback" ? { feedbackPublication: publication } : {}),
          title: field(f, "title"),
          body: field(f, "body"),
          year: Number(field(f, "year")),
          sharedWith: kind === "counseling" ? shared : [],
        });
      }}
    >
      <fieldset disabled={busy}>
        <h2>{entry ? "기록 수정" : "새 기록 작성"}</h2>
        {references.map((c) => (
          <p key={c.id}>
            <CitationLink citation={c} />
            <Button type="button" onClick={() => onRemoveReference(c.id)}>
              참고자료 제외
            </Button>
          </p>
        ))}
        <div className="trace-grid">
          <Field label="기록 종류">
            <select
              value={kind}
              disabled={!!entry}
              onChange={(e) => setKind(e.target.value as EntryKind)}
            >
              {allowed.map((k) => (
                <option key={k} value={k}>
                  {kinds[k]}
                </option>
              ))}
            </select>
          </Field>
          <Field label="학년도">
            <input
              type="number"
              name="year"
              min={2000}
              max={2100}
              defaultValue={entry?.year || student.year}
              required
            />
          </Field>
        </div>
        <Field label="제목">
          <input
            disabled={busy}
            name="title"
            defaultValue={entry?.title || ""}
            required
            maxLength={180}
          />
        </Field>
        {kind === "feedback" && (
          <Field label="학생 공개 상태">
            <select
              value={publication}
              onChange={(e) => setPublication(e.target.value as Entry["feedbackPublication"])}
            >
              <option value="draft">초안 · 작성자와 관리자만 확인</option>
              <option value="published">학생에게 게시</option>
              <option value="withdrawn">게시 철회 · 학생에게 숨김</option>
            </select>
            <p>
              공개 상태를 선택한 뒤 저장하세요. 게시한 내용은 학생과 현재 담당 교사가 볼 수
              있습니다. 이미 출력한 파일은 철회되지 않습니다.
            </p>
          </Field>
        )}
        <Field
          label={
            kind === "reflection"
              ? "무엇을 알게 되었고, 다음에는 무엇을 바꾸고 싶나요?"
              : kind === "plan"
                ? "탐구 질문, 방법, 일정과 확인할 자료를 적어 주세요."
                : "내용"
          }
        >
          <textarea
            disabled={busy}
            name="body"
            rows={7}
            defaultValue={entry?.body || ""}
            required
            maxLength={20000}
          />
        </Field>
        {kind === "counseling" && (
          <>
            <p>기본은 작성자와 관리자만 열람합니다. 필요한 담당 교사만 선택하세요.</p>
            <Choices values={shareTargets} selected={shared} onChange={setShared} />
          </>
        )}
        <div className="trace-toolbar">
          <Button disabled={busy}>저장</Button>
          {entry && (
            <Button type="button" onClick={onCancel}>
              수정 취소
            </Button>
          )}
        </div>
      </fieldset>
    </form>
  );
}
type AdminProps = {
  view: View;
  busy: boolean;
  save: (action: string, input: unknown) => Promise<Result>;
  run: (f: () => Promise<unknown>) => Promise<void>;
};
function AdminPanel({ view, busy, save, run }: AdminProps) {
  const [role, setRole] = useState("student"),
    [teachers, setTeachers] = useState<string[]>([]),
    [students, setStudents] = useState<string[]>([]),
    [group, setGroup] = useState<Group | null>(null);
  const [groupEditorOpen, setGroupEditorOpen] = useState(false),
    [groupEditorVersion, setGroupEditorVersion] = useState(0),
    [groupMessage, setGroupMessage] = useState("");
  const groupNameInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!groupEditorOpen) return;
    groupNameInput.current?.focus({ preventScroll: true });
    groupNameInput.current?.scrollIntoView({ block: "center", behavior: "instant" });
  }, [groupEditorOpen, groupEditorVersion]);
  function openGroup(selected: Group | null) {
    if (busy || view.maintenance) return;
    setGroup(selected);
    setTeachers(selected ? [...selected.teachers] : []);
    setStudents(selected ? [...selected.students] : []);
    setGroupMessage("");
    setGroupEditorVersion((version) => version + 1);
    setGroupEditorOpen(true);
  }
  const year = new Date().getFullYear();
  const [studentNumber, setStudentNumber] = useState("");
  const placement = parseStudentNumber(studentNumber);
  function register(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = e.currentTarget;
    void run(async () => {
      const number = field(f, "number"),
        derived = parseStudentNumber(number);
      if (role === "student" && !derived)
        throw new Error("학번은 학년 1자리, 학급 2자리, 번호 2자리의 숫자 5개로 입력하세요.");
      await save("register", {
        email: field(f, "email"),
        name: field(f, "name"),
        role,
        allStudents: role === "teacher" && field(f, "allStudents") === "on",
        year: Number(field(f, "year") || year),
        ...(role === "student" && derived
          ? {
              number,
              birthDate: field(f, "birthDate"),
              grade: derived.grade,
              className: derived.className,
            }
          : {}),
      });
      f.reset();
      setStudentNumber("");
    });
  }
  return (
    <>
      <StudentRegisterPanel
        disabled={busy || view.maintenance}
        reload={async () => {
          window.dispatchEvent(new Event("trace-roster-saved"));
        }}
      />
      <RosterPanel
        disabled={busy || view.maintenance}
        reload={async () => {
          window.dispatchEvent(new Event("trace-roster-saved"));
        }}
      />
      <AdminTransferPanel disabled={busy || view.maintenance} />
      <section className="trace-card">
        <h2>계정 등록과 발급</h2>
        <form onSubmit={register} onReset={() => setStudentNumber("")}>
          <Field label="구분">
            <select
              disabled={busy}
              value={role}
              onChange={(e) => {
                setRole(e.target.value);
                setStudentNumber("");
              }}
            >
              <option value="student">학생</option>
              <option value="teacher">교사</option>
            </select>
          </Field>
          <div className="trace-grid">
            <Field label="사전 등록할 Google 이메일">
              <input disabled={busy} name="email" type="email" required autoComplete="off" />
            </Field>
            <Field label="이름">
              <input disabled={busy} name="name" required maxLength={80} />
            </Field>
          </div>
          {role === "student" ? (
            <>
              <p id="register-number-help">
                학번 5자리로 학년·학급·번호를 자동 입력합니다. 예: 10101 → 1학년 1반 1번, 11030 →
                1학년 10반 30번.
              </p>
              <div className="trace-grid">
                <Field label="학번">
                  <input
                    disabled={busy}
                    name="number"
                    required
                    maxLength={5}
                    inputMode="numeric"
                    pattern="[1-3][0-9]{4}"
                    value={studentNumber}
                    onChange={(e) => setStudentNumber(e.target.value)}
                    aria-describedby="register-number-help"
                    aria-invalid={!!studentNumber && !placement}
                    autoComplete="off"
                  />
                </Field>
                <Field label="생년월일">
                  <input disabled={busy} name="birthDate" type="date" required />
                </Field>
                <Field label="학년">
                  <input
                    name="grade"
                    readOnly
                    value={placement?.grade ?? ""}
                    placeholder="학번을 입력하세요"
                  />
                </Field>
                <Field label="학년도">
                  <input disabled={busy} name="year" type="number" defaultValue={year} required />
                </Field>
                <Field label="학급">
                  <input
                    name="className"
                    readOnly
                    value={placement?.className ?? ""}
                    placeholder="학번을 입력하세요"
                  />
                </Field>
                <Field label="번호">
                  <input
                    readOnly
                    value={placement ? `${placement.numberInClass}번` : ""}
                    placeholder="학번을 입력하세요"
                  />
                </Field>
              </div>
              {studentNumber && !placement && (
                <p role="alert">
                  학번을 확인하세요. 학년은 1~3, 학급과 번호는 각각 01~99로 입력하세요.
                </p>
              )}
              <p>교사와 학생의 그룹 배정은 아래에서 별도로 설정합니다.</p>
            </>
          ) : (
            <label>
              <input disabled={busy} type="checkbox" name="allStudents" /> 모든 재학생 조회 허용
            </label>
          )}
          <Button disabled={busy || view.maintenance || (role === "student" && !placement)}>
            등록하고 개인 키 발급
          </Button>
        </form>
        <details>
          <summary>등록 계정 관리 ({view.members.length})</summary>
          {view.members
            .filter((m) => m.role !== "admin")
            .map((m) => (
              <div className="trace-account" key={m.id}>
                <strong>{m.name}</strong>
                <span>
                  {accountLabel(m, view.students)} · {m.active ? "사용 중" : "정지"}
                </span>
                {m.role === "student" && m.email === null ? (
                  <Button
                    disabled={busy || view.maintenance}
                    onClick={() => openKeySlips(m.studentId ?? undefined)}
                  >
                    학급 발급 화면으로 이동
                  </Button>
                ) : (
                  <Button
                    disabled={busy || view.maintenance}
                    onClick={() =>
                      void run(async () => {
                        await save("account", { id: m.id, reissue: true });
                      })
                    }
                  >
                    키 재발급
                  </Button>
                )}
                {m.role === "teacher" && (
                  <TeacherPasswordPanel
                    disabled={busy || view.maintenance}
                    onSave={async (personalPassword) => {
                      let saved = false;
                      await run(async () => {
                        await save("account", { id: m.id, reissue: true, personalPassword });
                        saved = true;
                      });
                      return saved;
                    }}
                  />
                )}
                {!(m.role === "student" && m.email === null) && (
                  <Button
                    disabled={busy || view.maintenance}
                    onClick={() => {
                      if (
                        window.confirm(
                          m.name +
                            " 계정의 Google 연결을 해제하고 키를 재발급할까요? 기존 로그인은 회수됩니다.",
                        )
                      )
                        void run(async () => {
                          await save("account", { id: m.id, unlink: true, reissue: true });
                        });
                    }}
                  >
                    Google 연결 해제
                  </Button>
                )}
                <Button
                  disabled={busy || view.maintenance}
                  onClick={() =>
                    void run(async () => {
                      await save("account", { id: m.id, active: !m.active });
                    })
                  }
                >
                  {m.active ? "계정 정지" : "다시 활성화"}
                </Button>
                {m.role === "teacher" && (
                  <Button
                    disabled={busy || view.maintenance}
                    onClick={() =>
                      void run(async () => {
                        await save("account", { id: m.id, allStudents: !m.allStudents });
                      })
                    }
                  >
                    {m.allStudents ? "전교 조회 해제" : "전교 조회 허용"}
                  </Button>
                )}
                {m.role === "teacher" && m.active && (
                  <Button
                    disabled={busy || view.maintenance}
                    onClick={() => {
                      if (
                        window.confirm(
                          m.name +
                            " 교사에게 유일한 관리자 권한을 인계할까요? 두 계정 모두 다시 로그인해야 합니다.",
                        )
                      )
                        void run(async () => {
                          await save("transferAdmin", { id: m.id });
                        });
                    }}
                  >
                    관리자 인계
                  </Button>
                )}
              </div>
            ))}
        </details>
      </section>
      <section className="trace-card" aria-labelledby="trace-groups-title">
        <h2 id="trace-groups-title">그룹과 담당 교사 배정</h2>
        <p>
          여러 교사를 한 그룹에 배정할 수 있습니다. 학생과 교사 모두 여러 그룹에 속할 수 있습니다.
        </p>
        <div className="trace-toolbar">
          {view.groups.map((g) => (
            <Button
              type="button"
              disabled={busy || view.maintenance}
              key={g.id}
              onClick={() => openGroup(g)}
            >
              {groupKinds[g.kind]} · {g.name}
            </Button>
          ))}
          <Button
            type="button"
            disabled={busy || view.maintenance}
            aria-controls="trace-group-editor"
            onClick={() => openGroup(null)}
          >
            새 그룹
          </Button>
        </div>
        {groupMessage && (
          <p role="status" className="trace-status">
            {groupMessage}
          </p>
        )}
        {!groupEditorOpen && (
          <p>‘새 그룹’을 누르거나 기존 그룹을 선택하면 배정 내용을 작성할 수 있습니다.</p>
        )}
        {groupEditorOpen && (
          <form
            id="trace-group-editor"
            aria-label="그룹 작성"
            key={`${group?.id || "new-group"}-${groupEditorVersion}`}
            onSubmit={(e) => {
              e.preventDefault();
              const f = e.currentTarget;
              void run(async () => {
                await save("saveGroup", {
                  id: group?.id,
                  name: field(f, "name"),
                  kind: field(f, "kind"),
                  teachers,
                  students,
                  revision: view.directoryRevision,
                });
                setGroup(null);
                setTeachers([]);
                setStudents([]);
                setGroupEditorOpen(false);
                setGroupMessage("그룹을 저장했습니다.");
              });
            }}
          >
            <fieldset disabled={busy || view.maintenance}>
              <h3>{group ? "그룹 수정" : "새 그룹 만들기"}</h3>
              <p>
                그룹 이름과 구분을 입력하고 담당 교사와 학생을 선택한 뒤 ‘그룹 저장’을 눌러 주세요.
              </p>
              <Field label="그룹 이름">
                <input
                  ref={groupNameInput}
                  name="name"
                  required
                  maxLength={100}
                  defaultValue={group?.name || ""}
                />
              </Field>
              <Field label="그룹 구분">
                <select name="kind" defaultValue={group?.kind || "class"}>
                  {Object.entries(groupKinds).map(([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
                </select>
              </Field>
              <h3>담당 교사</h3>
              <Choices
                values={view.members.filter((m) => m.active && m.role !== "student")}
                selected={teachers}
                onChange={setTeachers}
              />
              <h3>학생</h3>
              <Choices
                values={view.students
                  .filter((s) => s.status === "active")
                  .map((s) => ({ id: s.id, name: `${s.number} ${s.name} (${s.className})` }))}
                selected={students}
                onChange={setStudents}
              />
              <div className="trace-toolbar">
                <Button type="submit">그룹 저장</Button>
                <Button
                  type="button"
                  onClick={() => {
                    setGroupEditorOpen(false);
                    setGroupMessage("");
                  }}
                >
                  취소
                </Button>
              </div>
            </fieldset>
          </form>
        )}
      </section>
      <section className="trace-card">
        <h2>점검과 백업</h2>
        <p>백업을 시작할 때 저장을 잠시 멈추고, 완료 후 점검을 해제합니다.</p>
        <Button
          disabled={busy}
          onClick={() =>
            void run(async () => {
              await save("maintenance", { enabled: !view.maintenance });
            })
          }
        >
          {view.maintenance ? "점검 종료 · 저장 재개" : "점검 시작 · 저장 일시 중지"}
        </Button>
        <BackupPanel
          key={view.backupId || "backup"}
          activeId={view.backupId || ""}
          busy={busy}
          run={run}
          maintenance={view.maintenance}
        />
        <RecoveryPanel maintenance={view.maintenance} />
      </section>
    </>
  );
}
function StudentAdmin({
  view,
  busy,
  run,
  save,
  onGraduate,
  onReplaced,
  canReplace,
}: AdminProps & {
  onGraduate: () => void;
  onReplaced: (id: string) => void;
  canReplace: () => boolean;
}) {
  const s = view.student!;
  const idStudent =
    !isKeyIssued(s) || view.members.find((m) => m.id === s.accountId)?.email === null;
  const [releaseTrusted, setReleaseTrusted] = useState(false);
  const [number, setNumber] = useState(s.number),
    [manualGrade, setManualGrade] = useState(String(s.grade)),
    [manualClass, setManualClass] = useState(s.className);
  const placement = parseStudentNumber(number),
    legacy = !idStudent && !parseStudentNumber(s.number) && number === s.number;
  return (
    <details className="trace-card">
      <summary>관리자 · 학적 관리</summary>
      <form
        onReset={() => {
          setNumber(s.number);
          setManualGrade(String(s.grade));
          setManualClass(s.className);
        }}
        onSubmit={(e) => {
          e.preventDefault();
          const f = e.currentTarget,
            derived = parseStudentNumber(number);
          if (!derived && !legacy) return;
          const v = {
            id: s.id,
            revision: view.directoryRevision,
            name: field(f, "name"),
            number,
            ...(!idStudent ? { birthDate: field(f, "birthDate") || undefined } : {}),
            grade: derived?.grade ?? Number(manualGrade),
            year: Number(field(f, "year")),
            className: derived?.className ?? manualClass,
            graduate: field(f, "graduate") === "on",
            reason: field(f, "reason"),
          };
          if (
            v.graduate &&
            !window.confirm(
              "졸업·전출 처리하면 해당 학생의 접속과 모든 교사의 열람 권한을 회수합니다. 처리할까요?",
            )
          )
            return;
          void run(async () => {
            await save("student", v);
            if (v.graduate) onGraduate();
          });
        }}
      >
        <p id="edit-number-help">
          5자리 학번을 입력하면 학년·학급·번호가 자동으로 바뀝니다. 예: 11030 → 1학년 10반 30번.
        </p>
        <div className="trace-grid">
          <Field label="이름">
            <input disabled={busy} name="name" defaultValue={s.name} required />
          </Field>
          <Field label="학번">
            <input
              disabled={busy}
              name="number"
              value={number}
              onChange={(e) => setNumber(e.target.value)}
              maxLength={30}
              required
              aria-describedby="edit-number-help"
              aria-invalid={!placement && !legacy}
              autoComplete="off"
            />
          </Field>
          {!idStudent && (
            <Field label="변경 시 생년월일 재확인">
              <input disabled={busy} name="birthDate" type="date" />
            </Field>
          )}
          <Field label="학년">
            <input
              disabled={busy}
              name="grade"
              type="number"
              min={1}
              max={3}
              value={placement?.grade ?? (legacy ? manualGrade : "")}
              readOnly={!legacy}
              onChange={(e) => setManualGrade(e.target.value)}
              required
            />
          </Field>
          <Field label="학년도">
            <input
              disabled={busy}
              name="year"
              type="number"
              readOnly={idStudent}
              defaultValue={s.year}
              required
            />
          </Field>
          <Field label="학급">
            <input
              disabled={busy}
              name="className"
              value={placement?.className ?? (legacy ? manualClass : "")}
              readOnly={!legacy}
              onChange={(e) => setManualClass(e.target.value)}
            />
          </Field>
          <Field label="번호">
            <input
              readOnly
              value={placement ? `${placement.numberInClass}번` : ""}
              placeholder={legacy ? "기존 학번 유지" : "학번을 입력하세요"}
            />
          </Field>
        </div>
        {!placement && !legacy && (
          <p role="alert">새 학번은 학년 1자리, 학급 2자리, 번호 2자리의 숫자 5개로 입력하세요.</p>
        )}
        {legacy && <p>기존 형식의 학번을 유지하는 동안은 학년과 학급을 직접 수정할 수 있습니다.</p>}
        <p>
          {idStudent
            ? "아이디 학생은 이름·학번을 바꿔도 인증키가 유지됩니다. 자동 학급 그룹은 새 반으로 이동합니다. 진급은 일괄 진급 기능으로 처리합니다."
            : "학번 변경은 그룹 배정을 바꾸지 않습니다. 이름·학번·생년월일을 변경하면 개인 키를 재발급하고 기존 로그인을 회수합니다."}
        </p>
        <label>
          <input disabled={busy} type="checkbox" name="graduate" /> 졸업·전출 처리
        </label>
        <Field label="졸업·전출 사유">
          <select name="reason" disabled={busy}>
            <option value="graduated">졸업</option>
            <option value="left">전출</option>
          </select>
        </Field>
        <Button disabled={busy || view.maintenance || (!placement && !legacy)}>학적 저장</Button>
      </form>
      <LegacyStudentReplacement
        student={s}
        member={view.members.find((m) => m.id === s.accountId)}
        directoryRevision={view.directoryRevision}
        visibleEntries={view.document?.entries.length ?? 0}
        visibleFiles={view.document?.files.length ?? 0}
        disabled={busy || view.maintenance}
        run={run}
        onReplaced={onReplaced}
        canReplace={canReplace}
      />
      {isKeyIssued(s) && s.status === "active" && (
        <div>
          <label>
            <input
              type="checkbox"
              checked={releaseTrusted}
              disabled={busy || view.maintenance}
              onChange={(e) => setReleaseTrusted(e.target.checked)}
            />{" "}
            신뢰 기기도 해제
          </label>
          <Button
            type="button"
            disabled={busy || view.maintenance}
            onClick={() => {
              if (
                !window.confirm(
                  releaseTrusted
                    ? "로그인 잠금을 풀고 모든 신뢰 기기도 해제할까요?"
                    : "로그인 잠금을 해제할까요?",
                )
              )
                return;
              void run(() => save("unlockStudentLogin", { studentId: s.id, releaseTrusted }));
            }}
          >
            로그인 잠금 해제
          </Button>
        </div>
      )}
    </details>
  );
}
function Upload({
  student,
  busy,
  run,
  reload,
  onDirty,
}: {
  student: Student;
  busy: boolean;
  run: (f: () => Promise<unknown>) => Promise<void>;
  reload: () => Promise<void>;
  onDirty: (dirty: boolean) => void;
}) {
  const request = useRef<{ file: File; year: number; id: string } | null>(null);
  const [saved, setSaved] = useState(false);
  return (
    <>
      <form
        aria-label="학생부 PDF 등록"
        aria-busy={busy}
        onChange={() => {
          setSaved(false);
          onDirty(true);
        }}
        onSubmit={(e) => {
          e.preventDefault();
          const f = e.currentTarget,
            data = new FormData(f),
            file = data.get("file") as File,
            year = Number(data.get("year"));
          void run(async () => {
            setSaved(false);
            if (!file?.size) throw new Error("PDF를 선택하세요.");
            if (file.size > 20 * 1024 * 1024)
              throw new Error(
                "보관 한도는 파일당 20MiB(20,971,520바이트)입니다. 파일 크기를 확인하세요.",
              );
            if (
              !request.current ||
              request.current.file.name !== file.name ||
              request.current.file.size !== file.size ||
              request.current.file.lastModified !== file.lastModified ||
              request.current.year !== year
            )
              request.current = { file, year, id: crypto.randomUUID() };
            await api(
              "/api/trace/files?" +
                new URLSearchParams({
                  student: student.id,
                  requestId: request.current.id,
                  year: String(year),
                  name: file.name,
                }),
              { method: "POST", headers: { "Content-Type": "application/pdf" }, body: file },
            );
            request.current = null;
            f.reset();
            onDirty(false);
            setSaved(true);
            await reload();
          });
        }}
      >
        <Field label="학년도">
          <input disabled={busy} name="year" type="number" defaultValue={student.year} required />
        </Field>
        <Field label="학생부 PDF">
          <input disabled={busy} name="file" type="file" accept="application/pdf,.pdf" required />
        </Field>
        <Button disabled={busy}>{busy ? "PDF 보관 중…" : "파일 보관"}</Button>
      </form>
      {saved && (
        <p role="status" className="trace-status">
          학생부 PDF를 보관했습니다.
        </p>
      )}
    </>
  );
}
function OptionalAI({
  prompt,
  busy,
  run,
}: {
  prompt: string;
  busy: boolean;
  run: (f: () => Promise<unknown>) => Promise<void>;
}) {
  const [answer, setAnswer] = useState("");
  return (
    <details>
      <summary>개인 API 키가 있는 경우 직접 요청</summary>
      <p>
        입력한 키는 저장하지 않습니다. 선택한 제공자에게 아래 질문 문구만 전송하며 제공자의 사용
        요금이 발생할 수 있습니다.
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const f = e.currentTarget,
            key = field(f, "key");
          const input = f.elements.namedItem("key") as HTMLInputElement;
          input.value = "";
          void run(async () => {
            const r = await post<{ answer: string }>("/api/trace/ai", {
              provider: field(f, "provider"),
              model: field(f, "model"),
              key,
              prompt,
              confirmed: field(f, "confirmed") === "on",
            });
            setAnswer(r.answer);
          });
        }}
      >
        <Field label="제공자">
          <select disabled={busy} name="provider">
            <option value="gemini">Google Gemini</option>
            <option value="openai">OpenAI</option>
          </select>
        </Field>
        <Field label="모델 이름">
          <input
            disabled={busy}
            name="model"
            required
            maxLength={100}
            placeholder="사용 가능한 모델 이름"
          />
        </Field>
        <Field label="개인 API 키">
          <input disabled={busy} name="key" type="password" required autoComplete="off" />
        </Field>
        <label>
          <input disabled={busy} name="confirmed" type="checkbox" required /> 내용을 검토했고 외부
          AI로 전송하는 데 동의합니다.
        </label>
        <Button disabled={busy}>검토한 문구 전송</Button>
      </form>
      {answer && (
        <>
          <h3>AI의 제안</h3>
          <p className="trace-body">{answer}</p>
          <p>사실을 확인하고 자신의 말로 기록하세요. 자동 저장되지 않습니다.</p>
        </>
      )}
    </details>
  );
}
type BackupState = {
  id: string;
  status: string;
  rehearsalStatus?: string;
  done: number;
  total: number;
  folderUrl?: string;
  rehearsalUrl?: string;
};
function BackupPanel({
  busy,
  run,
  maintenance,
  activeId,
}: {
  activeId: string;
  busy: boolean;
  run: (f: () => Promise<unknown>) => Promise<void>;
  maintenance: boolean;
}) {
  const [job, setJob] = useState<BackupState | null>(null),
    [jobId, setJobId] = useState(activeId),
    [exportToken, setExportToken] = useState("");
  const stop = useRef(false),
    startRequest = useRef("");
  async function call(action: string, id = job?.id || jobId) {
    if (id !== job?.id) setExportToken("");
    setJobId(id);
    const v = await post<BackupState>("/api/trace/backup", { action, id });
    setJob(v);
    setJobId(v.id);
    return v;
  }
  return (
    <div>
      <p>
        작업 번호를 보관하면 화면을 닫아도 이어서 진행할 수 있습니다. 원본 파일을 별도로 복사하고
        해시를 검증합니다.
      </p>
      <Button
        disabled={
          busy ||
          !maintenance ||
          Boolean(activeId && !job) ||
          Boolean(job && !["complete", "cancelled"].includes(job.status))
        }
        onClick={() =>
          void run(async () => {
            setExportToken("");
            startRequest.current ||= crypto.randomUUID();
            await call("start", startRequest.current);
            startRequest.current = "";
          })
        }
      >
        새 백업 시작
      </Button>
      <Field label="백업 작업 번호">
        <input disabled={busy} value={jobId} onChange={(e) => setJobId(e.target.value)} />
      </Field>
      <Button disabled={busy || !jobId} onClick={() => void run(() => call("status", jobId))}>
        작업 불러오기
      </Button>
      {job && (
        <>
          <p>
            {job.status} · {job.done}/{job.total} · {job.id}
            {job.rehearsalStatus ? " · 복구: " + job.rehearsalStatus : ""}
          </p>
          {!["complete", "cancelled"].includes(job.status) && (
            <Button disabled={busy || !maintenance} onClick={() => void run(() => call("step"))}>
              다음 묶음 백업 · 중단 지점부터 재개
            </Button>
          )}
          {!["complete", "cancelled"].includes(job.status) && (
            <Button disabled={busy} onClick={() => void run(() => call("cancel"))}>
              백업 취소 · 점검 잠금 해제
            </Button>
          )}
          {!["complete", "cancelled"].includes(job.status) && (
            <Button
              disabled={busy || !maintenance}
              onClick={() =>
                void run(async () => {
                  stop.current = false;
                  let result;
                  do {
                    result = await call("step");
                  } while (
                    !stop.current &&
                    result.status !== "complete" &&
                    result.status !== "cancelled"
                  );
                })
              }
            >
              남은 백업 계속 실행
            </Button>
          )}
          {busy && (
            <Button
              onClick={() => {
                stop.current = true;
              }}
            >
              현재 묶음 완료 후 중단
            </Button>
          )}
          {job.status === "complete" && (
            <>
              <Button
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    const r = await post<{ token: string }>("/api/trace/backup/export", {
                      action: "ticket",
                      id: job.id,
                    });
                    setExportToken(r.token);
                  })
                }
              >
                암호화 로컬 백업 연결키 발급
              </Button>
              {exportToken && (
                <div>
                  <p>
                    24시간 동안 이 백업만 내려받는 연결키입니다. 비공개 토큰 파일에 보관하고 로컬
                    백업 도구를 실행하세요.
                  </p>
                  <code>{exportToken}</code>
                  <Button onClick={() => setExportToken("")}>연결키 화면에서 지우기</Button>
                </div>
              )}
            </>
          )}
          {job.folderUrl && (
            <p>
              <a href={job.folderUrl} target="_blank" rel="noreferrer">
                백업 폴더 확인
              </a>
            </p>
          )}
          {job.status === "complete" && (
            <Button disabled={busy} onClick={() => void run(() => call("rehearse"))}>
              별도 공간에서 복구 검증 계속
            </Button>
          )}
          {job.status === "complete" && job.rehearsalStatus !== "complete" && (
            <Button
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  stop.current = false;
                  let result;
                  do {
                    result = await call("rehearse");
                  } while (!stop.current && result.rehearsalStatus !== "complete");
                })
              }
            >
              남은 복구 검증 계속 실행
            </Button>
          )}
          {job.rehearsalUrl && (
            <p>
              <a href={job.rehearsalUrl} target="_blank" rel="noreferrer">
                복구 검증 폴더 확인
              </a>
            </p>
          )}
        </>
      )}
    </div>
  );
}
const styles = `body:has(.trace-shell){background:#f3f8f6}.trace-shell{--ink:#153a3a;--accent:#15776e;max-width:1120px;margin:auto;padding:36px 22px 80px;color:var(--ink);font-family:Arial,"Apple SD Gothic Neo",sans-serif;line-height:1.7}.trace-header{display:flex;justify-content:space-between;gap:24px;align-items:center;padding:24px 0 34px;border-bottom:1px solid #d8e8e3;margin-bottom:24px}.trace-eyebrow{letter-spacing:.1em;font-size:12px;color:#527d74}.trace-shell fieldset{border:0;padding:0;margin:0;min-width:0}.trace-shell h1{font-size:clamp(24px,4vw,36px);font-weight:700}.trace-shell h2{font-size:22px;font-weight:700;margin-bottom:12px}.trace-shell h3{font-size:17px;font-weight:600;margin:12px 0}.trace-shell p{margin:8px 0}.trace-card{background:#fff;border:1px solid #d8e8e3;border-radius:18px;padding:26px;margin:20px 0}.trace-login{max-width:640px;margin:40px auto}.trace-field{display:flex;flex-direction:column;gap:6px;margin:12px 0}.trace-field span{font-size:14px;font-weight:600}.trace-shell input:not([type=checkbox]),.trace-shell textarea,.trace-shell select{border:1px solid #afc9c1;border-radius:8px;padding:10px 12px;background:#fcfefd;min-width:0;width:100%;color:#153a3a}.trace-shell input[type=checkbox]{accent-color:var(--accent);margin-right:8px}.trace-button{display:inline-flex;align-items:center;justify-content:center;border:1px solid #91b7ae;border-radius:9px;padding:8px 14px;background:#edf7f3;color:#11564e;font-size:14px;cursor:pointer;text-decoration:none;white-space:normal}.trace-button:disabled{opacity:.45;cursor:wait}.trace-button[aria-pressed=true]{background:#15776e;color:white}.trace-toolbar{display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin:14px 0}.trace-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px}.trace-student{display:flex;flex-direction:column;text-align:left;border:1px solid #d8e8e3;border-radius:12px;padding:18px;background:#f5faf7;cursor:pointer}.trace-student strong{font-size:19px}.trace-student span{font-size:14px;color:#52766d}.trace-entry{border-top:1px solid #e4ece8;padding:18px 0}.trace-body{white-space:pre-wrap;overflow-wrap:anywhere}.trace-choices{max-height:280px;overflow:auto;display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:8px;padding:12px;border:1px solid #e4ece8;border-radius:10px}.trace-account{display:flex;flex-wrap:wrap;align-items:center;gap:10px;padding:12px 0;border-bottom:1px solid #e4ece8}.trace-password-panel{flex-basis:100%;max-width:600px}.trace-error{background:#fff0ec;border:1px solid #e7b7a5;padding:16px;border-radius:10px;color:#8c3425;white-space:pre-wrap}.trace-status,.trace-issued{background:#edf7f3;padding:16px;border-radius:10px;white-space:pre-wrap}.trace-issued code{overflow-wrap:anywhere}.trace-shell details{margin:16px 0}.trace-shell summary{cursor:pointer;font-weight:600}.trace-shell a:not(.trace-button){color:#0a7269;text-decoration:underline}.trace-shell :focus-visible{outline:3px solid #60b9a8;outline-offset:3px}@media(max-width:600px){.trace-shell{padding:18px 14px}.trace-card{padding:18px}.trace-header{align-items:flex-start}.trace-grid{grid-template-columns:1fr}}`;
