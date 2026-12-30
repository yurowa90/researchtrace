"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  catalog,
  patterns,
  patternById,
  rankActivities,
  researchOverlap,
  activityParts,
  proposeChain,
  noteLabels,
  type ResearchNote,
  type Activity,
} from "@/lib/trace/inquiry-links";
import type { MapLayerInput } from "@/lib/trace/record-map-model";
import type { ReviewActivity } from "@/lib/trace/review-model";
import "./inquiry-links.css";
import { conceptParts, sharedConcepts } from "@/lib/trace/inquiry-trail";
import { InquiryTimeline } from "./inquiry-timeline";
import { JudgmentEditor, JudgmentList } from "./inquiry-judgment";
import { InquiryTrail } from "./inquiry-trail";
import { relatedActivities, sourceEvidence } from "./inquiry-relations";

type Props = {
  rows: ReviewActivity[];
  notes: ResearchNote[];
  draft: MapLayerInput;
  locked: boolean;
  open: (revision: number, id: string) => void;
  update: (next: MapLayerInput) => void;
  add: (next: MapLayerInput) => void;
};
const tracks = Array.from(new Set(catalog.map((a) => a.track)));
const compact = (s: string) => s.toLowerCase().replace(/\s/g, "");
function Marked({ text, terms, activity }: { text: string; terms: string[]; activity?: Activity }) {
  return (
    <>
      {(activity ? activityParts(text, activity, terms) : conceptParts(text, terms)).map(
        (part, i) => (part.mark ? <mark key={i}>{part.text}</mark> : part.text),
      )}
    </>
  );
}

export function InquiryLinks(props: Props) {
  const subjects = props.rows.filter((row) => row.kind === "subject");
  const subjectSelect = useRef<HTMLSelectElement>(null);
  const [selection, setSelection] = useState<{ id: string; activity?: Activity; revision: number }>(
    {
      id: "",
      revision: 0,
    },
  );
  const [standalone, setStandalone] = useState("");
  const question = props.notes.find((n) => n.kind === "question" && n.id === standalone);
  const id = selection.id;
  function select(id: string, activity?: Activity) {
    if (id === row?.id && (!activity || activity === selection.activity)) return;
    setSelection((prev) => ({ id, activity, revision: prev.revision + 1 }));
  }
  const [showTrail, setShowTrail] = useState(false);
  const row = subjects.find((item) => item.id === id) ?? subjects[0];
  return (
    <section className="inquiry" aria-label="세특과 탐구 연결">
      <header>
        <div>
          <span>관찰에서 기록으로 · 교사용</span>
          <h4>세특과 탐구 연결</h4>
        </div>
        <strong>
          {subjects.length}건의 세특 · {catalog.length}개 활동 · {patterns.length}개 사고 패턴
        </strong>
      </header>
      {row ? (
        <>
          <button type="button" aria-expanded={showTrail} onClick={() => setShowTrail(!showTrail)}>
            학년·교과 흐름
          </button>
          {showTrail && (
            <InquiryTrail
              rows={props.rows}
              open={(id) => props.open(props.draft.dataRevision, id)}
              explore={(id) => {
                select(id);
                setShowTrail(false);
                subjectSelect.current?.focus();
              }}
            />
          )}
          <label>
            세특 선택
            <select
              ref={subjectSelect}
              aria-label="세특 선택"
              value={row.id}
              onChange={(e) => select(e.target.value)}
            >
              {subjects.map((r, i) => (
                <option key={r.id} value={r.id}>
                  {i + 1}. {r.grade}학년 {r.semester ? r.semester + "학기" : ""} {r.subject}{" "}
                  {r.sourcePage ? "· " + r.sourcePage + "쪽" : ""}
                </option>
              ))}
            </select>
          </label>
          <JudgmentList
            items={props.draft.judgments ?? []}
            rows={subjects}
            choose={(id, activity) => {
              select(id, activity);
              setShowTrail(false);
              subjectSelect.current?.focus();
            }}
          />
          <Explore
            key={JSON.stringify([row.id, selection.revision])}
            {...props}
            row={row}
            activity={selection.activity}
            choose={(activity) => setSelection((prev) => ({ ...prev, activity }))}
          />
        </>
      ) : (
        <>
          <p>현재 판본에 세특이 없습니다. 검수한 세특이 등록되면 탐구 연결을 살펴볼 수 있습니다.</p>
          <InquiryTimeline notes={props.notes} selected={standalone} onSelect={setStandalone} />
          {question && (
            <article>
              <h5>{question.title}</h5>
              <p>{question.body}</p>
            </article>
          )}
        </>
      )}
    </section>
  );
}

function Explore({
  row,
  notes,
  draft,
  open,
  locked,
  add,
  update,
  activity,
  choose,
}: Props & { row: ReviewActivity; activity?: Activity; choose: (activity?: Activity) => void }) {
  const [track, setTrack] = useState(""),
    [pattern, setPattern] = useState(""),
    [q, search] = useState("");
  const [noteId, compare] = useState(""),
    [reason, explain] = useState("");
  const [focus, inspect] = useState("pattern");
  const matches = useMemo(() => rankActivities(row), [row]);
  const note = notes.find((n) => n.id === noteId);
  const filtered = catalog.filter(
    (a) =>
      (!track || track === a.track) &&
      (!pattern || pattern === a.pattern) &&
      compact(
        [
          a.id,
          a.title,
          a.concepts,
          a.standard,
          a.subject,
          a.pattern,
          patternById.get(a.pattern)?.name,
        ].join(" "),
      ).includes(compact(q)),
  );
  const wikiTitle = useRef<HTMLHeadingElement>(null);
  const pendingFocus = useRef<string | null>(null);
  useEffect(() => {
    if (activity?.id === pendingFocus.current) wikiTitle.current?.focus();
    pendingFocus.current = null;
  }, [activity]);
  const overlaps = useMemo(
    () => new Map(notes.map((n) => [n.id, activity ? researchOverlap(row, n, activity) : []])),
    [notes, row, activity],
  );
  const shared = overlaps.get(noteId) ?? [];
  const evidence = useMemo(
    () => activity && sourceEvidence(row.text, activity),
    [activity, row.text],
  );
  const terms = evidence?.terms ?? [];
  const direct = useMemo(() => (note ? sharedConcepts(row.text, note.body) : []), [row.text, note]);
  const p = activity && patternById.get(activity.pattern);
  function select(a?: Activity) {
    if (a !== activity) {
      choose(a);
      explain("");
      inspect("pattern");
    }
  }
  function reset(next?: Activity) {
    search("");
    setTrack("");
    setPattern("");
    select(next);
  }
  const duplicate =
    activity &&
    draft.nodes.some(
      (n) =>
        n.label === "참고 활동 " + activity.id + " · " + activity.title &&
        n.evidenceIds.includes(row.id),
    );
  const block =
    locked || draft.status !== "draft"
      ? "내 비공개 초안에서만 추가할 수 있습니다."
      : duplicate
        ? "이미 추가한 연결입니다."
        : draft.nodes.length > 77 || draft.edges.length > 118
          ? "항목 3개와 연결 2개를 추가할 공간이 필요합니다."
          : "";
  return (
    <>
      <InquiryTimeline
        notes={notes}
        selected={note?.id ?? ""}
        onSelect={(id) => {
          compare(id);
          inspect("note");
        }}
      />
      {note && (
        <small>
          {direct.length
            ? "두 기록의 공통 개념 · " + direct.join(" / ")
            : "두 기록에서 같은 교과 개념을 찾지 못했습니다."}{" "}
          {activity
            ? "강조는 선택한 사례의 단어를 기준으로 합니다."
            : "같은 개념이 실제로 이어지는지는 원문을 확인하세요."}
        </small>
      )}
      <div className="inq-source">
        <article>
          <h5>
            {row.subject} · 학생부 v{draft.dataRevision}
          </h5>
          <p>
            <Marked activity={activity} text={row.text} terms={activity ? terms : direct} />
          </p>
          <button type="button" onClick={() => open(draft.dataRevision, row.id)}>
            세특 원문 열기
          </button>
        </article>
        <article>
          <label>
            학생 탐구 기록
            <select
              aria-label="학생 탐구 기록"
              value={note?.id ?? ""}
              onChange={(e) => {
                compare(e.target.value);
                inspect(e.target.value ? "note" : "pattern");
              }}
            >
              <option value="">비교할 기록 선택</option>
              {notes.map((n) => (
                <option key={n.id} value={n.id}>
                  {n.year} · {noteLabels[n.kind]} · {n.title}
                  {overlaps.get(n.id)?.length ? " · 공통어 있음" : ""}
                </option>
              ))}
            </select>
          </label>
          {note ? (
            <>
              <h5>
                {note.title} · {noteLabels[note.kind]} v{note.revision}
              </h5>
              <p>
                <Marked activity={activity} text={note.body} terms={activity ? shared : direct} />
              </p>
            </>
          ) : (
            <p>
              {notes.length
                ? "같은 학생이 쓴 기록과 나란히 읽어 보세요."
                : "이 페이지에는 학생이 작성한 탐구 기록이 없습니다."}
            </p>
          )}
          <small>
            연구 공간의 현재 페이지에서만 가져옵니다. 학생의 설명과 계획은 비교용이며 지도에
            복사되지 않습니다.
          </small>
        </article>
      </div>
      <h5>세특에서 찾은 단서</h5>
      <div className="inq-chips">
        {matches.length ? (
          matches.slice(0, 5).map(({ activity: a, terms }) => (
            <button
              key={a.id}
              type="button"
              aria-pressed={activity === a}
              onClick={() => {
                reset(a);
              }}
            >
              {a.title} · {terms.join(" / ")}
            </button>
          ))
        ) : (
          <small>일치하는 단어가 부족합니다. 아래에서 직접 활동을 찾을 수 있습니다.</small>
        )}
      </div>
      <small>
        단어가 겹치는 연수 사례를 최대 5개까지 표시합니다. 실제 수행 여부는 원문에서 확인하세요.
      </small>
      <div className="inq-filters">
        <label>
          활동 검색
          <input
            type="search"
            placeholder="제목, 과목, 개념, 활동 번호"
            value={q}
            onChange={(e) => {
              search(e.target.value);
              select();
            }}
          />
        </label>
        <label>
          계열
          <select
            aria-label="계열"
            value={track}
            onChange={(e) => {
              setTrack(e.target.value);
              select();
            }}
          >
            <option value="">모든 계열</option>
            {tracks.map((g) => (
              <option key={g}>{g}</option>
            ))}
          </select>
        </label>
        <label>
          사고 패턴
          <select
            aria-label="사고 패턴"
            value={pattern}
            onChange={(e) => {
              setPattern(e.target.value);
              select();
            }}
          >
            <option value="">모든 패턴</option>
            {patterns.map((item) => (
              <option value={item.id} key={item.id}>
                {item.id} {item.name}
              </option>
            ))}
          </select>
        </label>
        <button type="button" onClick={() => reset()}>
          검색 초기화
        </button>
      </div>
      <div className="inq-layout">
        <div>
          <h5>활동 찾기 · {filtered.length}개</h5>
          <div className="inq-list">
            {filtered.map((a) => (
              <button
                type="button"
                aria-pressed={activity === a}
                key={a.id}
                onClick={() => select(a)}
              >
                {a.id} {a.title}
                <small>
                  {a.subject} · {a.pattern}
                </small>
              </button>
            ))}
            {!filtered.length && <p>일치하는 활동이 없습니다.</p>}
          </div>
        </div>
        {activity && p && evidence ? (
          <div>
            <h5>탐구 지식 그래프</h5>
            <div
              className={note ? "inq-network inq-pair" : "inq-network"}
              role="group"
              aria-label="탐구 지식 그래프"
            >
              <button
                type="button"
                aria-pressed={focus === "source"}
                onClick={() => inspect("source")}
              >
                세특 · {row.subject}
              </button>
              {note && (
                <button
                  type="button"
                  aria-pressed={focus === "note"}
                  onClick={() => inspect("note")}
                >
                  비교용 · {noteLabels[note.kind]} · {note.title}
                </button>
              )}
              <span>
                {note && (
                  <small>
                    {shared.length
                      ? "세특과 학생 기록의 공통어 · " + shared.join(" / ")
                      : "학생 기록과 겹치는 사례 단어 없음"}
                  </small>
                )}
                {terms.length
                  ? "세특과 사례의 공통어 · " + terms.join(" / ")
                  : "교사가 선택한 비교 대상"}
              </span>
              <button
                type="button"
                aria-pressed={focus === "activity"}
                onClick={() => inspect("activity")}
              >
                {activity.title}
              </button>
              <span>다루는 개념과 검토할 사고 패턴</span>
              <button
                type="button"
                aria-pressed={focus === "concept"}
                onClick={() => inspect("concept")}
              >
                {activity.concepts}
              </button>
              <button
                type="button"
                aria-pressed={focus === "pattern"}
                onClick={() => inspect("pattern")}
              >
                {p.id} {p.name}
              </button>
            </div>
            <article className="inq-wiki" aria-label="탐구 근거 위키">
              <h5 ref={wikiTitle} tabIndex={-1}>
                근거 위키 · {activity.id} {activity.title}
              </h5>
              <small>
                연수 사례의 개념과 사고 패턴은 검토 기준입니다. 학생이 실제로 한 일은 원문에서
                확인하세요.
              </small>
              {focus === "source" ? (
                <p>세특과 사례의 공통어 · {terms.join(" / ") || "확인된 단어 없음"}</p>
              ) : focus === "note" && note ? (
                <p>
                  학생 작성 · {noteLabels[note.kind]} · {note.title} — 계획과 실제로 한 일을
                  구분하세요.
                </p>
              ) : focus === "concept" ? (
                <p>
                  사례의 개념 · {activity.concepts} · {activity.subject} {activity.standard}
                </p>
              ) : focus === "activity" ? (
                <p>활동 선택을 보류할 때 · {activity.exclusion}</p>
              ) : (
                <p>
                  {p.id} {p.name} · {p.steps}
                </p>
              )}
              <dl>
                <dt>세특 위치</dt>
                <dd>
                  {row.grade}학년 {row.semester ? row.semester + "학기" : ""} {row.subject} · 학생부
                  v{draft.dataRevision} ·{" "}
                  {row.sourcePage ? "근거 쪽 " + row.sourcePage : "쪽 미기재"}{" "}
                  <button type="button" onClick={() => open(draft.dataRevision, row.id)}>
                    원문 대조
                  </button>
                </dd>
                <dt>개념 대조</dt>
                <dd>
                  세특에서 찾은 사례 개념 · {evidence.observed.join(" / ") || "없음"}
                  {evidence.absent.length > 0 && (
                    <small>같은 표현을 찾지 못한 개념 · {evidence.absent.join(" / ")}</small>
                  )}
                </dd>
                <dt>사례 기준</dt>
                <dd>
                  {activity.subject} {activity.standard} · {activity.criterion}
                </dd>
                <dt>필요한 근거</dt>
                <dd>{p.need}</dd>
                <dt>보류 조건</dt>
                <dd>
                  {activity.exclusion} {p.hold}
                </dd>
                <dt>되묻기</dt>
                <dd>{p.question}</dd>
              </dl>
              <button
                type="button"
                onClick={() => {
                  setTrack("");
                  search("");
                  setPattern(p.id);
                }}
              >
                같은 패턴의 활동 모아보기
              </button>
              <RelatedComparison
                key={activity.id}
                activity={activity}
                hasReason={!!reason.trim()}
                navigate={(other) => {
                  pendingFocus.current = other.id;
                  reset(other);
                }}
              />
            </article>
            <JudgmentEditor
              items={draft.judgments ?? []}
              evidenceId={row.id}
              activity={activity}
              rank={matches.findIndex((m) => m.activity.id === activity.id) + 1}
              locked={locked || draft.status !== "draft"}
              update={(judgments) => update({ ...draft, judgments })}
            />
            <label>
              연결을 검토하는 이유
              <textarea
                maxLength={600}
                value={reason}
                disabled={!!block}
                placeholder="관찰한 행동과 아직 확인할 점을 구별해 적어 주세요."
                onChange={(e) => explain(e.target.value)}
              />
            </label>
            <small>
              {block ||
                "세특 → 참고 활동 → 사고 패턴 후보를 추가합니다. 비공개 초안 저장을 눌러 보관하세요."}
            </small>
            <button
              className="inq-add"
              type="button"
              disabled={!!block || !reason.trim()}
              onClick={() => {
                const next = proposeChain(draft, row, activity, reason);
                if (next && !block) add(next);
              }}
            >
              미검토 연결을 초안에 추가
            </button>
          </div>
        ) : (
          <div className="inq-empty">
            참고할 활동을 고르면 관련 개념, 사고 패턴, 근거와 보류 조건이 여기에 표시됩니다.
          </div>
        )}
      </div>
    </>
  );
}

function RelatedComparison({
  activity,
  hasReason,
  navigate,
}: {
  activity: Activity;
  hasReason: boolean;
  navigate: (other: Activity) => void;
}) {
  const links = useMemo(() => relatedActivities(activity), [activity]);
  const [id, setId] = useState("");
  if (!links.length)
    return <small>같은 성취기준, 개념 또는 사고 패턴을 공유하는 다른 연수 사례가 없습니다.</small>;
  const selected = links.find((link) => link.activity.id === id);
  const other = selected?.activity;
  const pattern = other && patternById.get(other.pattern);
  function common(link: (typeof links)[number]) {
    return [link.standard && "성취기준", ...link.concepts, link.pattern && "사고 패턴"]
      .filter(Boolean)
      .join(" · ");
  }
  return (
    <div role="group" aria-label="연수 사례 대조">
      <label>
        관련 활동 비교
        <select aria-label="관련 활동 비교" value={id} onChange={(e) => setId(e.target.value)}>
          <option value="">공통점으로 다른 사례 선택 · {links.length}개</option>
          {links.map((link) => (
            <option key={link.activity.id} value={link.activity.id}>
              {link.activity.id} {link.activity.title} · {common(link)}
            </option>
          ))}
        </select>
      </label>
      {selected && other && pattern && (
        <>
          <h5>
            비교 사례 · {other.id} {other.title}
          </h5>
          <dl>
            <dt>공통점</dt>
            <dd>{common(selected)}</dd>
            <dt>과목과 개념</dt>
            <dd>
              {other.subject} {other.standard} · {other.concepts}
            </dd>
            <dt>사고 패턴</dt>
            <dd>
              {pattern.id} {pattern.name} · {selected.pattern ? "같은 패턴" : "다른 패턴"}
            </dd>
            <dt>사례 기준</dt>
            <dd>{other.criterion}</dd>
            <dt>필요한 근거</dt>
            <dd>{pattern.need}</dd>
            <dt>보류 조건</dt>
            <dd>
              {other.exclusion} {pattern.hold}
            </dd>
            <dt>되묻기</dt>
            <dd>{pattern.question}</dd>
          </dl>
          <small>
            {hasReason
              ? "현재 활동의 검토 이유를 초안에 추가하거나 입력을 지운 뒤 이동하세요."
              : "아래 추천 검토와 초안 추가는 현재 활동 " + activity.id + "에 적용됩니다."}
          </small>
          <button type="button" disabled={hasReason} onClick={() => navigate(other)}>
            비교한 활동으로 이동
          </button>
        </>
      )}
    </div>
  );
}
