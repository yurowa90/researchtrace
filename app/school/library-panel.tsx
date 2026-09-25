"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Citation, LibraryPage, Material } from "@/lib/trace/library";
import type { Member } from "@/lib/trace/model";

type Scan = { id: string; status: string; stage: string; done: number };
async function request<T>(url: string, body?: unknown): Promise<T> {
  const r = await fetch(
    url,
    body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
          cache: "no-store",
        }
      : { cache: "no-store" },
  );
  const data = (await r.json()) as T & { error?: string };
  if (!r.ok) throw new Error(data.error || "자료실 요청을 완료하지 못했습니다.");
  return data;
}
const value = (f: HTMLFormElement, name: string) => String(new FormData(f).get(name) || "");

export function LibraryPanel({
  viewer,
  readOnly,
  perspective,
  maintenance,
  onUse,
}: {
  viewer: Member;
  readOnly: boolean;
  perspective: string;
  maintenance: boolean;
  onUse?: (m: Material) => void;
}) {
  const admin = viewer.role === "admin" && !readOnly && !perspective;
  const [data, setData] = useState<LibraryPage | null>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [loading, setLoading] = useState(false);
  const [query, setQuery] = useState(""),
    [year, setYear] = useState(""),
    [pendingOnly, setPendingOnly] = useState(false),
    [cursor, setCursor] = useState<number | string>(2);
  const [filters, setFilters] = useState({ query: "", year: "" });
  const [edit, setEdit] = useState<Material | null>(null),
    [scan, setScan] = useState<Scan | null>(null),
    [scanId, setScanId] = useState("");
  const locked = useRef(false),
    stop = useRef(false),
    sequence = useRef({ value: 0 }),
    pending = useRef<{ digest: string; id: string } | null>(null),
    startId = useRef("");
  const load = useCallback(async () => {
    const serial = ++sequence.current.value,
      q = new URLSearchParams({
        q: filters.query,
        year: filters.year,
        cursor: String(cursor),
        perspective,
        state: pendingOnly ? "pending" : "",
      });
    setLoading(true);
    try {
      const result = await request<LibraryPage>("/api/trace/library?" + q);
      if (serial === sequence.current.value) {
        setData(result);
        setError("");
      }
    } catch (e) {
      if (serial === sequence.current.value) {
        setData(null);
        setError((e as Error).message);
      }
    } finally {
      if (serial === sequence.current.value) setLoading(false);
    }
  }, [filters, cursor, perspective, pendingOnly]);
  useEffect(() => {
    const serial = sequence.current;
    let active = true;
    queueMicrotask(() => {
      if (active) void load();
    });
    return () => {
      active = false;
      serial.value++;
    };
  }, [load]);
  async function run(fn: () => Promise<unknown>) {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
      locked.current = false;
    }
  }
  async function write(body: Record<string, unknown>) {
    const digest = JSON.stringify(body);
    if (pending.current?.digest !== digest) pending.current = { digest, id: crypto.randomUUID() };
    await request("/api/trace/library", { ...body, requestId: pending.current.id });
    pending.current = null;
    setEdit(null);
    await load();
  }
  async function step(action: string, id = scan?.id || scanId) {
    const result = await request<Scan>("/api/trace/library", { action, id });
    setScan(result);
    setScanId(result.id);
    await load();
    return result;
  }
  return (
    <section className="trace-card" aria-busy={loading}>
      <h2>대입 자료실</h2>
      <p>
        대학의 모집요강·전형 안내·평가 자료를 찾아보세요. 적용 입학연도와 확인 날짜를 함께
        확인하세요.
      </p>
      {loading && <p role="status">자료를 불러오는 중입니다.</p>}
      {error && (
        <p className="trace-error" role="alert">
          {error}
        </p>
      )}
      <form
        aria-label="자료실 검색"
        onSubmit={(e) => {
          e.preventDefault();
          if (busy || loading) return;
          setCursor(2);
          setFilters({ query: query.trim(), year });
        }}
      >
        <div className="trace-grid">
          <label className="trace-field">
            자료·대학 검색
            <input value={query} onChange={(e) => setQuery(e.target.value)} maxLength={200} />
          </label>
          <label className="trace-field">
            적용 입학연도
            <input
              type="number"
              min={2000}
              max={2100}
              step={1}
              value={year}
              onChange={(e) => setYear(e.target.value)}
              placeholder="전체 연도"
            />
          </label>
        </div>
        <button className="trace-button" type="submit" disabled={busy || loading}>
          자료 검색
        </button>
      </form>
      {admin && (
        <details>
          <summary>관리자 · Drive 자료 가져오기와 게시</summary>
          <p>
            TRACE의 ‘02 공용 평가 자료’와 하위 폴더를 확인합니다. PDF·HWP·HWPX·DOCX·PPTX·XLSX 파일을
            한 개당 20MB까지 게시할 수 있습니다. 큰 파일은 나누어 준비하세요.
          </p>
          <p>
            파일을 가져온 뒤 자료별 출처·입학연도·공개 범위를 확인해 게시합니다. 원본 이동·삭제는
            이미 게시한 사본을 자동으로 지우지 않습니다.
          </p>
          <button
            className="trace-button"
            disabled={busy || maintenance || data?.scan?.status === "running"}
            onClick={() =>
              void run(async () => {
                startId.current ||= crypto.randomUUID();
                const v = await step("scan-start", startId.current);
                startId.current = "";
                setScan(v);
              })
            }
          >
            Drive에서 새 자료 확인
          </button>
          <label className="trace-field">
            가져오기 작업 번호
            <input
              disabled={busy}
              value={scanId || data?.scan?.id || ""}
              onChange={(e) => setScanId(e.target.value)}
            />
          </label>
          <button
            className="trace-button"
            disabled={busy || maintenance || !(scanId || data?.scan?.id)}
            onClick={() => void run(() => step("scan-status", scanId || data!.scan!.id))}
          >
            진행 상태 불러오기
          </button>
          {scan && (
            <>
              <p role="status">
                가져오기: {scan.status} · 확인한 파일 {scan.done}개 · {scan.id}
              </p>
              {scan.status === "running" && (
                <>
                  <button
                    className="trace-button"
                    disabled={busy || maintenance}
                    onClick={() =>
                      void run(async () => {
                        stop.current = false;
                        let v;
                        do {
                          v = await step("scan-step");
                        } while (!stop.current && v.status === "running");
                      })
                    }
                  >
                    남은 자료 계속 가져오기
                  </button>
                  <button
                    className="trace-button"
                    disabled={busy || maintenance}
                    onClick={() => void run(() => step("scan-cancel"))}
                  >
                    가져오기 취소
                  </button>
                </>
              )}
              {busy && (
                <button
                  className="trace-button"
                  onClick={() => {
                    stop.current = true;
                  }}
                >
                  현재 묶음 후 중단
                </button>
              )}
            </>
          )}
          {data?.scan?.completedAt && (
            <p>최근 확인: {new Date(data.scan.completedAt).toLocaleString("ko-KR")}</p>
          )}
          <label>
            <input
              type="checkbox"
              checked={pendingOnly}
              onChange={(e) => {
                setPendingOnly(e.target.checked);
                setCursor(2);
              }}
            />{" "}
            확인이 필요한 자료만
          </label>
        </details>
      )}
      {data?.items.map((m) => (
        <article className="trace-entry" key={m.id}>
          <h3>{m.title}</h3>
          <p>
            {m.university} · {m.category} · {m.admissionYear || "입학연도 미입력"}학년도{" "}
            {m.number ? "· " + m.number + "판" : ""}
          </p>
          {admin && (
            <p>
              {m.published ? "게시 중" : "미게시"} ·{" "}
              {m.audience === "teachers" ? "교사 전용" : "학생·교사"}
              {m.changed ? " · 원본 변경됨" : ""}
              {m.present === false ? " · 원본을 찾을 수 없음" : ""}
              {m.supported === false ? " · 지원 형식·크기 확인 필요" : ""}
            </p>
          )}
          <p>{m.notes}</p>
          {m.checkedAt && <p>확인일: {m.checkedAt}</p>}
          <div className="trace-toolbar">
            {m.number > 0 && (
              <>
                <a
                  href={
                    "/api/trace/library?" +
                    new URLSearchParams({
                      action: "file",
                      id: m.id,
                      number: String(m.number),
                      perspective,
                    })
                  }
                >
                  보관된 {m.number}판 받기
                </a>
                <a href={m.sourceUrl} target="_blank" rel="noreferrer">
                  공식 출처 확인
                </a>
              </>
            )}
            {onUse && m.published && m.number > 0 && (
              <button type="button" className="trace-button" onClick={() => onUse(m)}>
                작성 중인 기록의 참고자료로 선택
              </button>
            )}
            {admin && (
              <>
                <button
                  className="trace-button"
                  disabled={busy || maintenance || m.present === false || m.supported === false}
                  onClick={() => setEdit(m)}
                >
                  검토하고 게시
                </button>
                {m.published && (
                  <button
                    className="trace-button"
                    disabled={busy || maintenance}
                    onClick={() =>
                      void run(() => write({ action: "withdraw", id: m.id, revision: m.revision }))
                    }
                  >
                    게시 철회
                  </button>
                )}
              </>
            )}
          </div>
        </article>
      ))}
      {!loading && data?.items.length === 0 && (
        <p>
          이 페이지에 표시할 자료가 없습니다.{data.nextCursor ? " 다음 페이지도 확인하세요." : ""}
        </p>
      )}
      <div className="trace-toolbar">
        <button
          className="trace-button"
          disabled={busy || cursor === 2}
          onClick={() => setCursor(2)}
        >
          처음으로
        </button>
        <button
          className="trace-button"
          disabled={busy || !data?.nextCursor}
          onClick={() => setCursor(data!.nextCursor!)}
        >
          다음 자료
        </button>
        <button className="trace-button" disabled={busy || loading} onClick={() => void load()}>
          자료 새로 불러오기
        </button>
      </div>
      {admin && edit && (
        <form
          className="trace-card"
          key={edit.id + "_" + edit.revision}
          onSubmit={(e) => {
            e.preventDefault();
            const f = e.currentTarget,
              body = {
                action: "publish",
                id: edit.id,
                revision: edit.revision,
                fingerprint: edit.fingerprint,
                title: value(f, "title"),
                university: value(f, "university"),
                category: value(f, "category"),
                admissionYear: Number(value(f, "admissionYear")),
                sourceUrl: value(f, "sourceUrl"),
                checkedAt: value(f, "checkedAt"),
                notes: value(f, "notes"),
                audience: value(f, "audience"),
              };
            void run(() => write(body));
          }}
        >
          <fieldset disabled={busy || maintenance}>
            <legend>게시 전 검토: {edit.source?.name}</legend>
            <label className="trace-field">
              자료 제목
              <input name="title" defaultValue={edit.title} maxLength={200} required />
            </label>
            <div className="trace-grid">
              <label className="trace-field">
                대학·발행기관
                <input name="university" defaultValue={edit.university} maxLength={120} required />
              </label>
              <label className="trace-field">
                자료 종류
                <input
                  name="category"
                  defaultValue={edit.category || "모집요강"}
                  maxLength={50}
                  required
                />
              </label>
              <label className="trace-field">
                입학 적용 연도
                <input
                  type="number"
                  name="admissionYear"
                  defaultValue={edit.admissionYear || new Date().getFullYear() + 1}
                  min={2000}
                  max={2100}
                  required
                />
              </label>
            </div>
            <label className="trace-field">
              원본의 공식 출처 URL
              <input type="url" name="sourceUrl" defaultValue={edit.sourceUrl} required />
            </label>
            <label className="trace-field">
              내용 확인 날짜
              <input
                type="date"
                name="checkedAt"
                defaultValue={edit.checkedAt || new Date().toISOString().slice(0, 10)}
                required
              />
            </label>
            <label className="trace-field">
              자료 설명
              <textarea name="notes" defaultValue={edit.notes} maxLength={4000} />
            </label>
            <label className="trace-field">
              공개 범위
              <select name="audience" defaultValue={edit.audience}>
                <option value="school">학생·교사</option>
                <option value="teachers">교사 전용</option>
              </select>
            </label>
            <p>
              파일명으로 공식성이나 최신 여부를 판단하지 않습니다. 내용을 확인한 뒤 게시하세요. 게시
              시 독립 사본을 보관합니다.
            </p>
            <button className="trace-button">확인한 자료 게시</button>
            <button type="button" className="trace-button" onClick={() => setEdit(null)}>
              닫기
            </button>
          </fieldset>
        </form>
      )}
    </section>
  );
}
export function CitationLink({
  citation,
  perspective = "",
}: {
  citation: Citation;
  perspective?: string;
}) {
  const current = citation.id + "/" + citation.number + "/" + perspective;
  const [state, setData] = useState<{ key: string; value: Material } | null>(null),
    data = state?.key === current ? state.value : null;
  useEffect(() => {
    let active = true;
    request<Material>(
      "/api/trace/library?" +
        new URLSearchParams({
          action: "detail",
          id: citation.id,
          number: String(citation.number),
          perspective,
        }),
    )
      .then((v) => {
        if (active)
          setData({ key: citation.id + "/" + citation.number + "/" + perspective, value: v });
      })
      .catch(() => {
        if (active) setData(null);
      });
    return () => {
      active = false;
    };
  }, [citation.id, citation.number, perspective]);
  return data ? (
    <a
      href={
        "/api/trace/library?" +
        new URLSearchParams({
          action: "file",
          id: citation.id,
          number: String(citation.number),
          perspective,
        })
      }
    >
      {data.title} · {data.admissionYear}학년도 · {data.number}판
    </a>
  ) : (
    <span>현재 열람할 수 없는 참조 자료</span>
  );
}
