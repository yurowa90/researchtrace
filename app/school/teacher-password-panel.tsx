"use client";

import { useRef, useState, type FormEvent } from "react";

export function TeacherPasswordPanel({
  disabled,
  onSave,
}: {
  disabled: boolean;
  onSave: (password: string) => Promise<boolean>;
}) {
  const [password, setPassword] = useState(""),
    [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState(""),
    [saved, setSaved] = useState(false),
    [submitting, setSubmitting] = useState(false);
  const inFlight = useRef(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (disabled || inFlight.current) return;
    setError("");
    setSaved(false);
    if (password !== confirmation) {
      setError("두 인증키가 일치하지 않습니다. 다시 확인해 주세요.");
      return;
    }
    if (password.trim().length < 6 || password.trim().length > 128) {
      setError("인증키는 앞뒤 공백을 제외하고 6~128자로 입력하세요.");
      return;
    }
    inFlight.current = true;
    setSubmitting(true);
    try {
      if (await onSave(password)) {
        setPassword("");
        setConfirmation("");
        setSaved(true);
      } else
        setError(
          "변경 결과를 확인하지 못했습니다. 입력을 유지했으니 안내를 확인하고 다시 시도하세요.",
        );
    } catch {
      setError("변경 결과를 확인하지 못했습니다. 입력을 유지했으니 다시 시도하세요.");
    } finally {
      inFlight.current = false;
      setSubmitting(false);
    }
  }

  return (
    <details className="trace-password-panel">
      <summary>교사 인증키 지정</summary>
      <form onSubmit={(event) => void submit(event)} aria-busy={submitting}>
        <p>
          해당 교사의 새 인증키를 지정합니다. 변경 즉시 교사의 기존 로그인이 종료되며, 재접속 시
          Google 계정 확인과 새 인증키가 필요합니다.
        </p>
        <label className="trace-field">
          <span>새 인증키</span>
          <input
            type="password"
            name="personalPassword"
            autoComplete="new-password"
            required
            minLength={6}
            maxLength={128}
            disabled={disabled || submitting}
            value={password}
            onChange={(event) => {
              setPassword(event.target.value);
              setSaved(false);
              setError("");
            }}
          />
        </label>
        <label className="trace-field">
          <span>새 인증키 확인</span>
          <input
            type="password"
            name="personalPasswordConfirmation"
            autoComplete="new-password"
            required
            minLength={6}
            maxLength={128}
            disabled={disabled || submitting}
            value={confirmation}
            onChange={(event) => {
              setConfirmation(event.target.value);
              setSaved(false);
              setError("");
            }}
          />
        </label>
        {error && (
          <p role="alert" className="trace-error">
            {error}
          </p>
        )}
        {saved && <p role="status">교사 인증키를 변경했습니다. 새 인증키로 다시 로그인하세요.</p>}
        <button className="trace-button" type="submit" disabled={disabled || submitting}>
          {submitting ? "변경 중…" : "교사 인증키 변경"}
        </button>
      </form>
    </details>
  );
}
