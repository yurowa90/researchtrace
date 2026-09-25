"use client";
import { useRef, useState } from "react";
import {
  parseRosterCSV,
  rosterByteLimit,
  rosterTemplate,
  type RosterRow,
} from "@/lib/trace/roster";
export function download(name: string, text: string, type = "text/plain;charset=utf-8") {
  const url = URL.createObjectURL(new Blob([text], { type })),
    a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export function RosterPanel({
  disabled,
  reload,
}: {
  disabled: boolean;
  reload: () => Promise<void>;
}) {
  const [rows, setRows] = useState<RosterRow[]>([]),
    [job, setJob] = useState(""),
    [error, setError] = useState(""),
    [done, setDone] = useState(0),
    [busy, setBusy] = useState(false);
  const [pasted, setPasted] = useState(""),
    [reading, setReading] = useState(false),
    [downloaded, setDownloaded] = useState(false);
  const results = useRef<{ name: string; email: string; issuedKey: string }[]>([]),
    stopped = useRef(false),
    running = useRef(false),
    readingFile = useRef(false);
  const locked = disabled || busy || reading || done > 0;
  function inspect(text: string) {
    if (running.current || results.current.length) return;
    try {
      setRows(parseRosterCSV(text));
      setError("");
      if (!job) setJob(crypto.randomUUID());
    } catch (cause) {
      setError((cause as Error).message);
      setRows([]);
    }
  }
  async function loadFile(file: File) {
    if (disabled || running.current || readingFile.current || results.current.length) return;
    readingFile.current = true;
    setReading(true);
    setError("");
    setRows([]);
    try {
      if (!/\.(csv|tsv|txt)$/i.test(file.name))
        throw new Error(
          "CSV·TSV 파일을 선택하세요. Numbers·Excel 파일은 CSV로 내보내거나 아래에 표를 복사해 붙여넣으세요.",
        );
      if (file.size > rosterByteLimit) throw new Error("명부 파일은 2MB 이하로 준비하세요.");
      let text: string;
      try {
        text = await file.text();
      } catch {
        throw new Error(
          "파일을 읽지 못했습니다. iCloud 파일이면 먼저 Mac에 다운로드하거나 표를 복사해 붙여넣으세요.",
        );
      }
      inspect(text);
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      readingFile.current = false;
      setReading(false);
    }
  }
  async function start() {
    if (
      disabled ||
      readingFile.current ||
      running.current ||
      !rows.length ||
      !/^[A-Za-z0-9_-]{8,65}$/.test(job)
    )
      return;
    running.current = true;
    stopped.current = false;
    setBusy(true);
    setError("");
    try {
      for (let i = done; i < rows.length && !stopped.current; i++) {
        const response = await fetch("/api/trace/school", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ requestId: job + "_" + i, action: "register", input: rows[i] }),
        });
        const value = (await response.json()) as { issuedKey?: string; error?: string };
        if (!response.ok) throw new Error(`${i + 2}행: ${value.error || "저장 실패"}`);
        if (!value.issuedKey)
          throw new Error("발급 결과를 확인하지 못했습니다. 같은 작업 번호로 다시 진행하세요.");
        results.current[i] = {
          name: rows[i].name,
          email: rows[i].email,
          issuedKey: value.issuedKey,
        };
        setDone(i + 1);
        setDownloaded(false);
      }
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      running.current = false;
      setBusy(false);
      try {
        await reload();
      } catch {
        setError(
          (previous) =>
            previous || "등록 후 화면을 새로 읽지 못했습니다. 발급정보를 먼저 보관하세요.",
        );
      }
    }
  }
  function reset() {
    if (running.current || readingFile.current || !downloaded) return;
    results.current = [];
    setRows([]);
    setDone(0);
    setJob("");
    setPasted("");
    setError("");
    setDownloaded(false);
  }
  return (
    <details className="trace-card">
      <summary>명부 파일·붙여넣기로 여러 명 등록</summary>
      <p>
        파일을 선택하거나 표를 붙여넣으면 먼저 검사합니다. 확인 후 ‘등록 시작’을 눌러야 계정이
        만들어집니다. 학생 학년·학급은 5자리 학번에서 자동으로 입력됩니다.
      </p>
      <p>
        Numbers·Excel에서는 CSV로 내보내거나, 열 제목을 포함한 표를 복사해 아래에 붙여넣으세요.
        파일이 회색으로 보이면 원본 형식이 지원되지 않거나 iCloud 다운로드가 필요할 수 있습니다.
      </p>
      <button
        className="trace-button"
        onClick={() =>
          download("TRACE-명부-예시.csv", "\uFEFF" + rosterTemplate, "text/csv;charset=utf-8")
        }
      >
        명부 예시 받기
      </button>
      <label className="trace-field">
        명부 파일 · CSV 또는 TSV
        <input
          type="file"
          accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values,text/plain"
          disabled={locked}
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            if (file) void loadFile(file);
          }}
        />
      </label>
      <label className="trace-field">
        명부 표 붙여넣기
        <textarea
          rows={5}
          disabled={locked}
          value={pasted}
          onChange={(event) => {
            setPasted(event.target.value);
            setRows([]);
            setError("");
          }}
          placeholder="구분, 이메일, 이름, 학번, 생년월일, 학년도, 전교조회 열 제목부터 복사하세요."
        />
      </label>
      <button
        className="trace-button"
        disabled={locked || !pasted.trim()}
        onClick={() => inspect(pasted)}
      >
        붙여넣은 명부 검사
      </button>
      {reading && <p role="status">파일을 읽고 검사하는 중입니다.</p>}
      <label className="trace-field">
        작업 번호 · 시작 전 별도로 보관
        <input
          value={job}
          disabled={locked}
          onChange={(event) => setJob(event.target.value)}
          pattern="[A-Za-z0-9_-]{8,65}"
        />
      </label>
      {rows.length > 0 && (
        <>
          <p role="status">
            검사 완료: {rows.length}명 · 등록 완료 {done}명
          </p>
          <ul>
            {rows.slice(0, 5).map((row, i) => (
              <li key={i}>
                {row.name} ·{" "}
                {row.role === "student"
                  ? `${row.number} · ${row.grade}학년 ${row.className}`
                  : "교사"}
              </li>
            ))}
          </ul>
          {rows.length > 5 && <p>외 {rows.length - 5}명</p>}
          <button
            className="trace-button"
            disabled={
              busy ||
              reading ||
              disabled ||
              done === rows.length ||
              !/^[A-Za-z0-9_-]{8,65}$/.test(job)
            }
            onClick={() => void start()}
          >
            등록 시작 · 중단 지점부터 재개
          </button>
          <button
            className="trace-button"
            disabled={!busy}
            onClick={() => {
              stopped.current = true;
            }}
          >
            현재 계정 완료 후 중단
          </button>
          <p>
            중단되면 같은 작업 번호와 원본 명부로 재개하세요. 생년월일 원문은 서버에 저장하지
            않습니다.
          </p>
        </>
      )}
      {error && (
        <p role="alert" className="trace-error">
          {error}
        </p>
      )}
      {done > 0 && (
        <>
          <button
            className="trace-button"
            onClick={() => {
              download(
                "TRACE-개인별-발급정보.json",
                JSON.stringify({ job, accounts: results.current }, null, 2),
                "application/json",
              );
              setDownloaded(true);
            }}
          >
            발급정보 내려받기 · 비공개 보관
          </button>
          <p>
            발급정보에는 인증키가 포함됩니다. 개별 당사자에게만 전달하고 안전하게 보관하세요.
            발급정보를 보관한 뒤 ‘새 명부 준비’를 눌러 다른 명부를 검사할 수 있습니다.
          </p>
          <button
            className="trace-button"
            disabled={busy || reading || !downloaded}
            onClick={reset}
          >
            새 명부 준비
          </button>
        </>
      )}
    </details>
  );
}
