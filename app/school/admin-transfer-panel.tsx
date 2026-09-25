"use client";

import { useRef, useState } from "react";

type Invitation = { email: string; name: string; expiresAt: number };
type Issued = Invitation & { issuedKey: string };
async function request<T>(url: string, body?: unknown): Promise<T> {
  const response = await fetch(url, {
    cache: "no-store",
    ...(body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : {}),
  });
  const value = (await response.json()) as T & { error?: string };
  if (!response.ok) throw new Error(value.error || "관리자 인계 요청을 완료하지 못했습니다.");
  return value;
}

export function AdminTransferPanel({ disabled }: { disabled: boolean }) {
  const [invitation, setInvitation] = useState<Invitation | null>(null),
    [issued, setIssued] = useState<Issued | null>(null);
  const [loaded, setLoaded] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const locked = useRef(false),
    pending = useRef<{ digest: string; id: string } | null>(null);
  async function run(fn: () => Promise<void>) {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }
  async function load() {
    const result = await request<{ pending: Invitation | null }>("/api/trace/admin-transfer");
    setInvitation(result.pending);
    setLoaded(true);
  }
  function body(action: string, fields: Record<string, string> = {}) {
    const digest = JSON.stringify({ action, ...fields });
    if (pending.current?.digest !== digest) pending.current = { digest, id: crypto.randomUUID() };
    return { action, ...fields, requestId: pending.current.id };
  }
  return (
    <details
      className="trace-card"
      onToggle={(e) => {
        if (e.currentTarget.open) void run(load);
      }}
    >
      <summary>관리자 계정 변경</summary>
      <p>
        새 관리자의 Google 계정과 발급키를 확인한 뒤 관리자 권한을 넘깁니다. 초대만 발급한 동안에는
        현재 관리자가 유지됩니다.
      </p>
      <p>
        관리자로 초대한 개인 Google 계정만 예외로 허용합니다. 일반 교사는 계속 @goedu.kr 계정을
        사용합니다.
      </p>
      {busy && <p role="status">관리자 인계 정보를 확인하고 있습니다.</p>}
      {error && (
        <p role="alert" className="trace-error">
          {error}
        </p>
      )}
      {invitation && (
        <div>
          <p>
            수락 대기: {invitation.name} · {invitation.email}
          </p>
          <p>만료: {new Date(invitation.expiresAt).toLocaleString("ko-KR")}</p>
          <button
            type="button"
            className="trace-button"
            disabled={disabled || busy}
            onClick={() =>
              void run(async () => {
                await request("/api/trace/admin-transfer", body("cancel"));
                pending.current = null;
                setIssued(null);
                await load();
              })
            }
          >
            관리자 초대 취소
          </button>
        </div>
      )}
      {issued && (
        <section className="trace-issued" role="status">
          <h3>새 관리자 발급정보</h3>
          <p>
            {issued.name} · {issued.email}
          </p>
          <p>
            인계 발급키: <code>{issued.issuedKey}</code>
          </p>
          <p>
            이 키는 인계 수락 후 새 관리자의 개인 비밀번호로 계속 사용합니다. 안전한 곳에 보관하고
            당사자에게만 전달하세요.
          </p>
          <button type="button" className="trace-button" onClick={() => setIssued(null)}>
            보관 완료 · 발급정보 숨기기
          </button>
        </section>
      )}
      {loaded && !invitation && (
        <form
          aria-label="새 관리자 초대"
          onSubmit={(e) => {
            e.preventDefault();
            const fields = new FormData(e.currentTarget);
            const email = String(fields.get("email") || "")
                .trim()
                .toLowerCase(),
              name = String(fields.get("name") || "").trim();
            if (
              disabled ||
              busy ||
              !window.confirm(
                email +
                  " 계정에 관리자 인계용 발급키를 발급할까요? 새 계정이 수락할 때까지 현재 관리자 권한은 유지됩니다.",
              )
            )
              return;
            void run(async () => {
              const result = await request<Issued>(
                "/api/trace/admin-transfer",
                body("create", { email, name }),
              );
              pending.current = null;
              setIssued(result);
              setInvitation(result);
            });
          }}
        >
          <label className="trace-field">
            새 관리자 Google 이메일
            <input
              name="email"
              type="email"
              maxLength={200}
              required
              disabled={disabled || busy}
              autoComplete="off"
            />
          </label>
          <label className="trace-field">
            새 관리자 이름
            <input name="name" maxLength={80} required disabled={disabled || busy} />
          </label>
          <button className="trace-button" disabled={disabled || busy}>
            새 관리자 초대 발급
          </button>
        </form>
      )}
      <button type="button" className="trace-button" disabled={busy} onClick={() => void run(load)}>
        인계 상태 다시 확인
      </button>
    </details>
  );
}

export function AdminTransferAccept({
  busy,
  run,
  onLogin,
}: {
  busy: boolean;
  run: (fn: () => Promise<unknown>) => Promise<void>;
  onLogin: () => Promise<void>;
}) {
  const [confirming, setConfirming] = useState(false),
    [submitting, setSubmitting] = useState(false);
  const [accepted, setAccepted] = useState(false),
    [error, setError] = useState("");
  const submittingRef = useRef(false);
  return (
    <details>
      <summary>새 관리자 초대 수락</summary>
      <p>
        초대받은 Google 계정으로 ‘1. Google 계정 확인’을 먼저 완료하세요. 계정의 역할은 자동으로
        확인합니다.
      </p>
      <p>
        수락이 완료되면 이 계정이 유일한 관리자가 됩니다. 이전 관리자 계정이 교사용 계정이면 일반
        교사로 바뀌고 다시 로그인해야 합니다. 이전 관리자가 개인 Google 계정이면 접속이 중지됩니다.
      </p>
      <form
        aria-label="관리자 초대 수락"
        aria-busy={submitting}
        onSubmit={(e) => {
          e.preventDefault();
          const form = e.currentTarget,
            key = String(new FormData(form).get("key") || "");
          if (busy || submittingRef.current || accepted) return;
          setError("");
          if (!key.trim()) {
            setError("보관한 발급키 값만 입력하세요. 이름이나 이메일은 넣지 마세요.");
            return;
          }
          if (!confirming) {
            setConfirming(true);
            return;
          }
          void run(async () => {
            submittingRef.current = true;
            setSubmitting(true);
            try {
              await request("/api/trace/auth/transfer", { key: key.trim() });
              setAccepted(true);
              setConfirming(false);
              form.reset();
              await onLogin();
            } catch (e) {
              setError(e instanceof Error ? e.message : "관리자 인계 요청을 완료하지 못했습니다.");
              setConfirming(false);
            } finally {
              submittingRef.current = false;
              setSubmitting(false);
            }
          });
        }}
      >
        {!accepted && (
          <>
            <label className="trace-field">
              관리자 인계 발급키
              <input
                type="password"
                name="key"
                required
                autoComplete="off"
                disabled={busy || submitting}
                readOnly={confirming}
                onChange={() => {
                  setConfirming(false);
                  setError("");
                }}
              />
            </label>
            <p>보관한 키 값만 입력하세요. 이름·이메일·‘인계 발급키:’ 문구는 제외합니다.</p>
            {confirming ? (
              <div role="group" aria-label="관리자 인계 최종 확인" className="trace-issued">
                <p>
                  확정하면 초대받은 Google 계정이 유일한 관리자가 됩니다. 이전 관리자 세션은
                  종료되며, 교사용 계정은 일반 교사로 전환됩니다.
                </p>
                <button type="submit" className="trace-button" disabled={busy || submitting}>
                  관리자 인계 확정
                </button>{" "}
                <button
                  type="button"
                  className="trace-button"
                  disabled={busy || submitting}
                  onClick={() => setConfirming(false)}
                >
                  입력으로 돌아가기
                </button>
              </div>
            ) : (
              <button type="submit" className="trace-button" disabled={busy || submitting}>
                확인하고 관리자 인계 수락
              </button>
            )}
          </>
        )}
        {submitting && <p role="status">관리자 권한을 인계하고 있습니다. 잠시 기다려 주세요.</p>}
        {error && (
          <p role="alert" className="trace-error">
            {error}{" "}
            {accepted
              ? "인계 저장은 완료됐습니다. 아래 버튼으로 화면을 다시 불러오세요."
              : "입력한 키는 유지했습니다. Google 확인이 만료됐다면 계정을 다시 확인하세요."}
          </p>
        )}
        {accepted && (
          <div role="status">
            <p>관리자 인계가 완료되었습니다. 관리자 화면이 나타나지 않으면 다시 불러오세요.</p>
            <button
              type="button"
              className="trace-button"
              disabled={busy || submitting}
              onClick={() => void run(onLogin)}
            >
              관리자 화면 다시 불러오기
            </button>
          </div>
        )}
      </form>
      <p>
        응답을 받지 못했다면 같은 Google 계정을 다시 확인한 뒤, 위의 일반 로그인에 이 발급키를 개인
        비밀번호로 입력하세요. 인계가 완료된 경우 새 관리자 화면으로 접속됩니다.
      </p>
    </details>
  );
}
