"use client";
import { useRef, useState } from "react";
import type { ReviewView } from "@/lib/trace/review-model";
import type { RetractionReason } from "@/lib/trace/record-extract/types";
export function ReviewRestore({ view, reload }: { view: ReviewView; reload: () => Promise<void> }) {
  const [revision, setRevision] = useState("");
  const [reason, setReason] = useState<RetractionReason>("EXTRACTION_ERROR");
  const [approval, setApproval] = useState<{
    currentDataRevision: number;
    fromRevision: number;
    reason: RetractionReason;
  } | null>(null);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const running = useRef(false),
    receipt = useRef<{ digest: string; id: string } | null>(null);
  if (view.viewer.role !== "admin" || view.readOnly) return null;
  const history =
    view.adminHistory?.filter((row) => row.revision < view.dataRevision && !row.retracted) || [];
  const selected = history.find((row) => String(row.revision) === revision);
  const confirmed =
    !!selected &&
    approval?.currentDataRevision === view.dataRevision &&
    approval.fromRevision === selected.revision &&
    approval.reason === reason;
  async function restore() {
    if (!selected || !confirmed || busy || running.current || view.maintenance) return;
    running.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    const payload = {
      studentId: view.student.id,
      action: "restoreData",
      input: { revision: view.dataRevision, fromRevision: selected.revision, reasonCode: reason },
    };
    const digest = JSON.stringify(payload);
    if (receipt.current?.digest !== digest) receipt.current = { digest, id: crypto.randomUUID() };
    try {
      const response = await fetch("/api/trace/review", {
        method: "POST",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...payload, requestId: receipt.current.id }),
      });
      const result = (await response.json()) as { saved?: boolean; error?: string };
      if (!response.ok || result.saved !== true) {
        if ([401, 403, 404, 409].includes(response.status)) setApproval(null);
        throw new Error(
          result.error || "복원 결과를 확인하지 못했습니다. 같은 요청으로 다시 시도할 수 있습니다.",
        );
      }
      receipt.current = null;
      setApproval(null);
      setRevision("");
      setNotice(
        "이전 자료를 새 판본으로 복원했습니다. 기존 평가·토론은 작성 당시 근거를 유지합니다.",
      );
      await reload();
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "자료를 복원하지 못했습니다.");
    } finally {
      running.current = false;
      setBusy(false);
    }
  }
  return (
    <details className="trace-card review-import">
      <summary>관리자 · 이전 자료 복원</summary>
      <p>
        현재 자료 v{view.dataRevision}를 철회하고 선택한 이전 자료를 새 판본으로 저장합니다.
        평가·토론·기록 지도는 당시 근거 판본을 유지하며 재검토 안내를 표시합니다.
      </p>
      <label className="trace-field">
        복원할 자료 판본
        <select
          aria-label="복원할 자료 판본"
          value={revision}
          disabled={busy || view.maintenance}
          onChange={(e) => {
            setRevision(e.target.value);
            setApproval(null);
            receipt.current = null;
          }}
        >
          <option value="">이전 판본 선택</option>
          {history.map((row) => (
            <option key={row.revision} value={row.revision}>
              v{row.revision} · {row.sourceLabel} · {row.sourceVersion}
            </option>
          ))}
        </select>
      </label>
      {!history.length && <p>복원할 수 있는 이전 판본이 없습니다.</p>}
      <label className="trace-field">
        복원 사유
        <select
          aria-label="복원 사유"
          value={reason}
          disabled={busy || view.maintenance}
          onChange={(e) => {
            setReason(e.target.value as RetractionReason);
            setApproval(null);
            receipt.current = null;
          }}
        >
          <option value="EXTRACTION_ERROR">추출 오류</option>
          <option value="WRONG_SOURCE">잘못 연결한 원문</option>
          <option value="ADMIN_CORRECTION">관리자 정정</option>
        </select>
      </label>
      <label>
        <input
          type="checkbox"
          checked={confirmed}
          disabled={busy || !selected || view.maintenance}
          onChange={(e) =>
            setApproval(
              e.target.checked && selected
                ? {
                    currentDataRevision: view.dataRevision,
                    fromRevision: selected.revision,
                    reason,
                  }
                : null,
            )
          }
        />{" "}
        현재 판본 철회와 이전 자료 복원을 확인했습니다.
      </label>
      <p>
        <button
          type="button"
          className="trace-button"
          disabled={busy || !selected || !confirmed || view.maintenance}
          onClick={() => void restore()}
        >
          이전 자료 복원
        </button>
      </p>
      {error && (
        <p role="alert" className="trace-error">
          {error}
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
      {!!view.retractions?.length && (
        <ul>
          {view.retractions.map((row) => (
            <li key={row.revision}>
              철회 v{row.revision} → 복원 v{row.replacementRevision} · 원래 판본 v
              {row.restoredFromRevision} · {row.reasonCode}
            </li>
          ))}
        </ul>
      )}
    </details>
  );
}
