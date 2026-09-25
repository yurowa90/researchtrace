"use client";
import { useState } from "react";
import { randomKey } from "@/lib/trace/crypto";
import { validateRecovery } from "@/lib/trace/recovery";
import { download } from "./roster-panel";
export function RecoveryPanel({ maintenance }: { maintenance: boolean }) {
  const [key, setKey] = useState(""),
    [busy, setBusy] = useState(false),
    [status, setStatus] = useState(""),
    [backupId, setBackupId] = useState("");
  const [parts, setParts] = useState<Parameters<typeof validateRecovery>[0]>([]);
  async function restore() {
    setBusy(true);
    setStatus("");
    try {
      const validated = await validateRecovery(parts, key),
        pages = Math.ceil(validated.rows.length / 40);
      for (let page = 0; page < pages; page++) {
        const r = await fetch("/api/trace/recovery/restore", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: backupId, key, parts, page }),
        });
        if (!r.ok) throw new Error("복구 검증이 완료된 같은 학교의 백업 작업 번호인지 확인하세요.");
      }
      setStatus(
        "별도 복구 저장소에 인증 자료를 복원했습니다. 운영 연결은 바꾸지 않았고 기존 세션은 복원하지 않았습니다.",
      );
    } catch (e) {
      setStatus((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function backup() {
    setBusy(true);
    setStatus("");
    try {
      let cursor: number | null = 2,
        directoryRevision: number | undefined;
      const parts: unknown[] = [];
      while (cursor !== null) {
        const r = await fetch("/api/trace/recovery", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ key, cursor, directoryRevision }),
          }),
          v = (await r.json()) as {
            error?: string;
            envelope: unknown;
            nextCursor: number | null;
            directoryRevision: number;
          };
        if (!r.ok) throw new Error(v.error || "인증 복구 자료를 받지 못했습니다.");
        parts.push(v.envelope);
        cursor = v.nextCursor;
        directoryRevision = v.directoryRevision;
      }
      download("TRACE-암호화-인증복구.json", JSON.stringify(parts), "application/json");
      setStatus(
        "암호화 파일을 받았습니다. 별도 위치에 보관한 뒤 아래에서 파일과 복구키를 검증하세요.",
      );
    } catch (e) {
      setStatus((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <details>
      <summary>계정 분실 대비 · 별도 암호화 로컬 백업</summary>
      <p>
        학생 기록 백업에는 인증 정보가 포함되지 않습니다. 인증 복구 파일과 복구키를 서로 다른 안전한
        장소에 보관하세요. 이 파일에는 보호된 계정 검증값과 서버 인증 비밀이 들어 있습니다.
      </p>
      <button className="trace-button" disabled={busy} onClick={() => setKey(randomKey())}>
        새 복구키 생성
      </button>
      <label className="trace-field">
        별도로 보관할 복구키
        <input
          type="password"
          value={key}
          onChange={(e) => setKey(e.target.value)}
          autoComplete="off"
        />
      </label>
      <button className="trace-button" onClick={() => void navigator.clipboard.writeText(key)}>
        복구키 복사
      </button>
      <button
        className="trace-button"
        disabled={busy || !maintenance || !/^[A-Za-z0-9_-]{43,100}$/.test(key)}
        onClick={() => void backup()}
      >
        인증 복구 파일 받기
      </button>
      <label className="trace-field">
        내려받은 암호화 파일 검증
        <input
          type="file"
          accept=".json"
          disabled={busy}
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            if (file.size > 8000000) {
              setStatus("복구 파일 크기를 확인하세요.");
              return;
            }
            setBusy(true);
            void file
              .text()
              .then(async (text) => {
                const values = JSON.parse(text);
                const result = await validateRecovery(values, key);
                setParts(values);
                return result;
              })
              .then((v) =>
                setStatus(
                  `검증 완료: 계정 ${v.rows.filter((r) => r.key.startsWith("account/")).length}개. 복원 시 기존 세션은 재사용하지 않습니다.`,
                ),
              )
              .catch(() => setStatus("복구 파일 또는 복구키 검증에 실패했습니다."))
              .finally(() => setBusy(false));
          }}
        />
      </label>
      <p role="status">{status}</p>
      {parts.length > 0 && (
        <>
          <label className="trace-field">
            복구 검증 완료한 백업 작업 번호
            <input value={backupId} onChange={(e) => setBackupId(e.target.value)} />
          </label>
          <button
            className="trace-button"
            disabled={busy || !/^[A-Za-z0-9_-]{8,80}$/.test(backupId)}
            onClick={() => void restore()}
          >
            별도 복구 저장소에 계정 복원
          </button>
        </>
      )}
      <button
        className="trace-button"
        disabled={busy}
        onClick={() => {
          setKey("");
          setStatus("");
          setParts([]);
        }}
      >
        화면의 복구키 지우기
      </button>
    </details>
  );
}
