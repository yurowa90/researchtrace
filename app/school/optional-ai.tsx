"use client";

import { useEffect, useRef, useState } from "react";
import { aiModels, type PersonalAIInput } from "@/lib/trace/ai-models";

type Props = {
  prompt: string;
  scope: string;
  busy: boolean;
  run: (work: () => Promise<unknown>) => Promise<void>;
  send: (input: PersonalAIInput) => Promise<{ answer: string }>;
};

export function OptionalAI(props: Props) {
  // Changing the reviewed text or student clears consent, credentials and results.
  return <AIForm key={JSON.stringify([props.scope, props.prompt])} {...props} />;
}

function AIForm({ prompt, busy, run, send }: Props) {
  const [provider, setProvider] = useState<PersonalAIInput["provider"]>("gemini");
  const [choice, setChoice] = useState<string>(aiModels[0].model);
  const [customModel, setCustomModel] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [answer, setAnswer] = useState("");
  const [sending, setSending] = useState(false);
  const keyInput = useRef<HTMLInputElement>(null);
  const inFlight = useRef(false);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const custom = provider === "gemini" || choice === "custom";
  const model = custom ? customModel : choice;
  const disabled = busy || sending;
  function changed() {
    setConfirmed(false);
    setAnswer("");
    if (keyInput.current) keyInput.current.value = "";
  }
  return (
    <details>
      <summary>개인 API 키가 있는 경우 직접 요청</summary>
      <p>
        입력한 키는 저장하지 않습니다. 검토한 질문 문구가 선택한 제공자에게 전송되며 API 사용 요금이
        발생할 수 있습니다. AI 없이 질문 문구를 복사해 사용할 수도 있습니다.
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (disabled || inFlight.current || !confirmed || !keyInput.current?.value) return;
          const input: PersonalAIInput = {
            provider,
            model,
            key: keyInput.current.value,
            prompt,
            confirmed: true,
          };
          keyInput.current.value = "";
          inFlight.current = true;
          setSending(true);
          setAnswer("");
          setConfirmed(false);
          void run(async () => {
            try {
              const result = await send(input);
              if (mounted.current) setAnswer(result.answer);
            } catch (error) {
              if (mounted.current) throw error;
            }
          }).finally(() => {
            inFlight.current = false;
            if (mounted.current) setSending(false);
          });
        }}
      >
        <label className="trace-field">
          <span>제공자</span>
          <select
            aria-label="제공자"
            disabled={disabled}
            value={provider}
            onChange={(e) => {
              changed();
              setProvider(e.target.value as PersonalAIInput["provider"]);
              setCustomModel("");
              setChoice(aiModels[0].model);
            }}
          >
            <option value="gemini">Google Gemini</option>
            <option value="openai">OpenAI</option>
          </select>
        </label>
        {provider === "openai" && (
          <>
            <label className="trace-field">
              <span>피드백 모델</span>
              <select
                aria-label="피드백 모델"
                disabled={disabled}
                value={choice}
                onChange={(e) => {
                  changed();
                  setChoice(e.target.value);
                  setCustomModel("");
                }}
              >
                {aiModels.map((item) => (
                  <option key={item.model} value={item.model}>
                    {item.label}
                  </option>
                ))}
                <option value="custom">모델 이름 직접 입력</option>
              </select>
            </label>
            <p>
              기본 피드백은 비용을 우선하며 심화 모델은 비용이 더 높습니다. 실제 품질·속도 비교는
              아직 진행하지 않았습니다. 선택한 모델의 사용 권한과 요금은 본인 계정에서 확인하세요.
            </p>
            <p>
              TRACE는 응답 저장을 요청하지 않지만, OpenAI의 기본 악용 모니터링 로그는 최대 30일
              보관될 수 있습니다. 개인정보를 지운 뒤 전송하세요.{" "}
              <a
                href="https://developers.openai.com/api/docs/guides/your-data"
                target="_blank"
                rel="noreferrer"
              >
                OpenAI 데이터 보관 안내
              </a>
            </p>
          </>
        )}
        {custom && (
          <label className="trace-field">
            <span>모델 이름</span>
            <input
              disabled={disabled}
              value={customModel}
              onChange={(e) => {
                changed();
                setCustomModel(e.target.value);
              }}
              required
              maxLength={100}
              placeholder="사용 가능한 모델 이름"
            />
          </label>
        )}
        <label className="trace-field">
          <span>개인 API 키</span>
          <input
            ref={keyInput}
            disabled={disabled}
            name="key"
            type="password"
            required
            autoComplete="off"
          />
        </label>
        <label>
          <input
            disabled={disabled}
            type="checkbox"
            required
            checked={confirmed}
            onChange={(e) => setConfirmed(e.target.checked)}
          />{" "}
          내용을 검토했고 외부 AI로 전송하는 데 동의합니다.
        </label>
        <button className="trace-button" disabled={disabled || !confirmed}>
          {sending ? "AI 응답 기다리는 중…" : "검토한 문구 전송"}
        </button>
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
