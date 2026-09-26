"use client";

import { useRef, useState, type FormEvent } from "react";
import type { PilotFeedbackInput, PilotFeedbackItem } from "@/lib/trace/pilot-feedback";

const tasks = {
  overview: "종합현황·성적·출결 확인",
  activity: "창체·세특 근거 찾기",
  evaluation: "평가 작성·공유",
  discussion: "교사 관점 비교·토론",
};
// Stored task codes are shared by students and teachers; list labels cover both.
const listTasks = { ...tasks, overview: "화면·자료 확인", activity: "활동·기록" };
const studentTasks = { overview: "연구 공간·공개 피드백 확인", activity: "계획·활동·성찰 기록" };
const outcomes = { done: "혼자 완료", help: "도움을 받아 완료", blocked: "막혀서 완료 못함" };
const initial: PilotFeedbackInput = {
  task: "overview",
  outcome: "done",
  message: "",
  expected: "",
  nextFix: "",
  usefulness: null,
};

export function PilotFeedback({
  admin,
  pilot,
  student = false,
}: {
  admin: boolean;
  pilot: boolean;
  student?: boolean;
}) {
  const [input, setInput] = useState(initial),
    [message, setMessage] = useState(""),
    [error, setError] = useState("");
  const [busy, setBusy] = useState(false),
    [items, setItems] = useState<PilotFeedbackItem[] | null>(null);
  const flight = useRef(false),
    pending = useRef<{ id: string; body: string } | null>(null);
  const change = (patch: Partial<PilotFeedbackInput>) => {
    setInput((v) => ({ ...v, ...patch }));
    setMessage("");
    setError("");
  };
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (flight.current) return;
    flight.current = true;
    setBusy(true);
    setError("");
    setMessage("");
    const body = JSON.stringify(input);
    if (pending.current?.body !== body) pending.current = { id: crypto.randomUUID(), body };
    try {
      const response = await fetch("/api/trace/pilot-feedback", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ requestId: pending.current.id, input }),
      });
      const result = (await response.json()) as { error?: string; saved?: boolean };
      if (!response.ok)
        throw new Error(
          result.error || "의견을 저장하지 못했습니다. 입력을 보존했으니 다시 시도하세요.",
        );
      if (result.saved !== true)
        throw new Error("저장 결과를 확인하지 못했습니다. 같은 입력으로 다시 시도하세요.");
      pending.current = null;
      setInput(initial);
      setMessage("의견을 저장했습니다. 관리자만 확인할 수 있습니다.");
      setItems(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "연결을 확인하고 다시 시도하세요.");
    } finally {
      flight.current = false;
      setBusy(false);
    }
  }
  async function load() {
    if (flight.current) return;
    flight.current = true;
    setBusy(true);
    setError("");
    setItems(null);
    try {
      const response = await fetch("/api/trace/pilot-feedback", {
        credentials: "same-origin",
        cache: "no-store",
      });
      const result = (await response.json()) as { error?: string; items?: PilotFeedbackItem[] };
      if (!response.ok || !Array.isArray(result.items))
        throw new Error(result.error || "의견 목록을 불러오지 못했습니다.");
      setItems(result.items);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "연결을 확인하고 다시 시도하세요.");
    } finally {
      flight.current = false;
      setBusy(false);
    }
  }
  return (
    <details className="trace-card">
      <summary>{pilot ? "시험판 사용 의견 보내기" : "테스터 의견 보내기"}</summary>
      <p>
        {student
          ? "이 의견은 관리자만 봅니다. 이름·학번·다른 학생 정보는 쓰지 마세요. 비밀번호나 인증키도 쓰지 마세요."
          : "어디서 막혔고 어떤 화면을 기대했는지 알려주세요. 학생 이름·학번·학생부 내용·비밀번호 등 개인정보는 쓰지 마세요. 의견은 관리자만 확인합니다."}
      </p>
      <form onSubmit={(event) => void submit(event)} aria-busy={busy}>
        <fieldset disabled={busy} style={{ border: 0, padding: 0 }}>
          <label className="trace-field">
            <span>해본 작업</span>
            <select
              value={input.task}
              onChange={(e) => change({ task: e.target.value as PilotFeedbackInput["task"] })}
            >
              {Object.entries(student ? studentTasks : tasks).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className="trace-field">
            <span>진행 결과</span>
            <select
              value={input.outcome}
              onChange={(e) => change({ outcome: e.target.value as PilotFeedbackInput["outcome"] })}
            >
              {Object.entries(outcomes).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className="trace-field">
            <span>어려웠거나 도움이 된 부분</span>
            <textarea
              maxLength={1000}
              rows={3}
              value={input.message}
              onChange={(e) => change({ message: e.target.value })}
            />
          </label>
          <label className="trace-field">
            <span>기대했던 화면이나 동작</span>
            <textarea
              maxLength={1000}
              rows={2}
              value={input.expected}
              onChange={(e) => change({ expected: e.target.value })}
            />
          </label>
          <label className="trace-field">
            <span>다음 사용 전 꼭 개선할 점</span>
            <textarea
              maxLength={1000}
              rows={2}
              value={input.nextFix}
              onChange={(e) => change({ nextFix: e.target.value })}
            />
          </label>
          <label className="trace-field">
            <span>{student ? "앱 사용에 도움이 된 정도" : "업무에 도움이 된 정도"}</span>
            <select
              value={input.usefulness ?? ""}
              onChange={(e) =>
                change({ usefulness: e.target.value ? Number(e.target.value) : null })
              }
            >
              <option value="">선택 안 함</option>
              {[1, 2, 3, 4, 5].map((score) => (
                <option key={score} value={score}>
                  {score}점{score === 1 ? " · 낮음" : score === 5 ? " · 높음" : ""}
                </option>
              ))}
            </select>
          </label>
          <button className="trace-button" type="submit">
            {busy ? "처리 중…" : "사용 의견 저장"}
          </button>
        </fieldset>
      </form>
      {message && <p role="status">{message}</p>}
      {error && (
        <p role="alert" className="trace-error">
          {error}
        </p>
      )}
      {admin && (
        <>
          <button
            className="trace-button"
            type="button"
            onClick={() => void load()}
            disabled={busy}
          >
            관리자: 수집한 의견 보기
          </button>
          {items && (
            <section aria-label={pilot ? "수집한 시험판 의견" : "수집한 테스터 의견"}>
              <h3>수집한 의견 {items.length}건</h3>
              {items.length === 0 && <p>아직 제출된 의견이 없습니다.</p>}
              {items.map((item) => (
                <article key={item.authorId + item.id} className="trace-card">
                  <h4>
                    {listTasks[item.task]} · {outcomes[item.outcome]}
                  </h4>
                  <p>
                    {item.authorName} · {new Date(item.createdAt).toLocaleString("ko-KR")} ·{" "}
                    {item.version} · 도움 정도 {item.usefulness ?? "미선택"}
                  </p>
                  <dl>
                    <dt>사용 경험</dt>
                    <dd style={{ whiteSpace: "pre-wrap" }}>{item.message || "미작성"}</dd>
                    <dt>기대한 동작</dt>
                    <dd style={{ whiteSpace: "pre-wrap" }}>{item.expected || "미작성"}</dd>
                    <dt>우선 개선할 점</dt>
                    <dd style={{ whiteSpace: "pre-wrap" }}>{item.nextFix || "미작성"}</dd>
                  </dl>
                </article>
              ))}
            </section>
          )}
        </>
      )}
    </details>
  );
}
