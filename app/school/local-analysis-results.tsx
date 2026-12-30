"use client";
import type { LocalBlock } from "@/lib/trace/record-extract/local-candidate";
import { localDisplayText } from "@/lib/trace/record-extract/local-candidate";
import type { LocalJointAnalysisResult } from "@/lib/trace/record-extract/local-joint-analysis-store";
import type { SemanticField } from "@/lib/trace/record-extract/local-semantic";
import {
  describeLocalField,
  resolveLocalAnalysisTarget,
  type LocalAnalysisAddress,
} from "@/lib/trace/record-extract/local-analysis-view";

type Props = {
  results: LocalJointAnalysisResult;
  blocks: readonly LocalBlock[];
  navigationDisabled: boolean;
  onNavigate: (address: LocalAnalysisAddress) => void;
};
type Navigation = Omit<Props, "results">;
const textStyle = { whiteSpace: "pre-wrap", overflowWrap: "anywhere" } as const;
const cellStyle = {
  border: "1px solid currentColor",
  padding: "0.5rem",
  verticalAlign: "top",
} as const;
const labels: Record<string, string> = {
  grade: "학년",
  semester: "학기",
  subject: "과목",
  subjectGroup: "교과",
  credits: "학점·단위 수",
  creditUnit: "학점·단위 구분",
  scale: "등급 체계",
  rank: "석차등급",
  achievement: "성취도",
  rawScore: "원점수",
  subjectMean: "과목평균",
  stdDev: "표준편차",
  enrollmentCount: "수강자 수",
  achievementDistribution: "성취도 분포",
  schoolDays: "수업일수",
};
const label = (key: string) =>
  localDisplayText(Object.hasOwn(labels, key) ? labels[key] + " (" + key + ")" : key);

function Source({
  input,
  blocks,
  navigationDisabled,
  onNavigate,
}: Navigation & { input: LocalAnalysisAddress }) {
  const target = resolveLocalAnalysisTarget(blocks, input);
  return (
    <div>
      <small>추출 블록 참조 주소 (PDF 원본 위치 아님)</small>{" "}
      {target ? (
        <button
          type="button"
          className="trace-button"
          data-local-source={input.blockId}
          disabled={navigationDisabled}
          onClick={() => {
            if (!navigationDisabled) onNavigate(input);
          }}
        >
          추출 근거 대조 · {localDisplayText(input.blockId)}
          {input.row !== undefined
            ? " · " + (input.row + 1) + "행 · " + (input.col! + 1) + "열"
            : ""}
          {input.start !== undefined ? " · [" + input.start + ", " + input.end + ")" : ""}
        </button>
      ) : (
        <span>이동 불가 (참조 주소 미확인)</span>
      )}
    </div>
  );
}
function Sources({
  inputs,
  ...navigation
}: Navigation & { inputs: readonly LocalAnalysisAddress[] }) {
  return inputs.map((input, i) => <Source key={i} input={input} {...navigation} />);
}
function Field({ field, ...navigation }: Navigation & { field: SemanticField }) {
  const shown = describeLocalField(field);
  return (
    <>
      <div data-local-field-state>{localDisplayText(shown.state)}</div>
      <div data-local-field-value style={textStyle}>
        {localDisplayText(shown.value)}
      </div>
      <div>
        추출 원시값:{" "}
        <span data-local-field-raw style={textStyle}>
          {localDisplayText(shown.raw)}
        </span>
      </div>
      <small>판정 규칙: {localDisplayText(field.rule)}</small>
      <Sources inputs={field.inputs} {...navigation} />
    </>
  );
}
function Evidence(data: {
  coverage?: unknown;
  accounting?: unknown;
  ledger?: unknown;
  issues?: unknown;
}) {
  return (
    <>
      {Object.entries(data).map(([key, value]) =>
        value === undefined ? null : (
          <div key={key}>
            <strong>{key}</strong>
            <pre style={textStyle}>{localDisplayText(JSON.stringify(value, null, 2))}</pre>
          </div>
        ),
      )}
    </>
  );
}
function Rows({
  rows,
  ...navigation
}: Navigation & {
  rows: { row: number; fields: Record<string, SemanticField> }[];
}) {
  const columns = [...new Set(rows.flatMap((row) => Object.keys(row.fields)))];
  return (
    <div style={{ overflowX: "auto" }}>
      <table style={{ borderCollapse: "collapse", width: "100%" }}>
        <thead>
          <tr>
            <th scope="col" style={cellStyle}>
              추출 행
            </th>
            {columns.map((name) => (
              <th key={name} scope="col" style={cellStyle}>
                {label(name)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.row} data-local-result-row={row.row}>
              <th scope="row" style={cellStyle}>
                {row.row + 1}
              </th>
              {columns.map((name) => (
                <td key={name} data-local-field={name} style={cellStyle}>
                  {Object.hasOwn(row.fields, name) ? (
                    <Field field={row.fields[name]} {...navigation} />
                  ) : (
                    "필드 없음"
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
function Partial({ state }: { state?: string }) {
  return state === "partial" ? <p role="status">일부 항목은 분석되지 않았습니다.</p> : null;
}

export function LocalAnalysisResults({ results, ...navigation }: Props) {
  const { grade, attendance, narrative } = results;
  return (
    <section data-local-result-view>
      <h3>추출 후보 대조 (미검증)</h3>
      <p>신원·원본 위치는 미검증입니다. 추출 블록 참조 주소는 PDF 원본 위치가 아닙니다.</p>
      <section aria-label="성적 추출 후보">
        <h4>성적</h4>
        {grade ? (
          <>
            <Partial state={grade.coverage.state} />
            <Evidence coverage={grade.coverage} issues={grade.issues} />
            {grade.gradeTables.map((table) => (
              <section key={table.blockId} data-local-grade-table={table.blockId}>
                <h5>
                  {localDisplayText(table.blockId)} · {localDisplayText(table.profile)}
                </h5>
                <p>학점·단위 원표 표제: {localDisplayText(table.creditUnitCaption)}</p>
                <p>원표 열 제목: {table.rawCaptions.map(localDisplayText).join(" · ")}</p>
                <Rows rows={table.rows} {...navigation} />
                {table.summary && (
                  <div>
                    합계 · 학점·단위 수
                    <div data-local-field="summary.credits">
                      <Field field={table.summary.credits} {...navigation} />
                    </div>
                  </div>
                )}
                <Evidence accounting={table.accounting} ledger={table.ledger} />
              </section>
            ))}
          </>
        ) : (
          <p>성적 분석 문맥이 없습니다.</p>
        )}
      </section>
      <section aria-label="출결 추출 후보">
        <h4>출결</h4>
        {attendance ? (
          <>
            <Partial state={attendance.coverage.state} />
            <Evidence coverage={attendance.coverage} issues={attendance.issues} />
            {attendance.attendanceTables.map((table) => (
              <section key={table.blockId} data-local-attendance-table={table.blockId}>
                <h5>
                  {localDisplayText(table.blockId)} · {localDisplayText(table.profile)}
                </h5>
                <Rows rows={table.rows} {...navigation} />
                <Evidence accounting={table.accounting} ledger={table.ledger} />
              </section>
            ))}
          </>
        ) : (
          <p>출결 분석 문맥이 없습니다.</p>
        )}
      </section>
      <section data-local-kind="narrative">
        <h4>기본 세특 본문</h4>
        {narrative ? (
          <>
            <Partial state={narrative.coverage.state} />
            {narrative.narratives.map((entry, i) => (
              <article key={i} data-local-narrative-index={i}>
                <h5>
                  {i + 1} · {localDisplayText(entry.kind)}
                </h5>
                <p>
                  연결 규칙: {localDisplayText(entry.association.rule)} ·{" "}
                  {localDisplayText(entry.association.verification)} (미검증)
                </p>
                <p>본문 상태: {localDisplayText(entry.bodyState)}</p>
                {entry.segments.map((segment, j) => (
                  <div key={j} data-local-narrative-segment={j}>
                    <pre style={textStyle}>{localDisplayText(segment.text)}</pre>
                    <Source input={segment.input} {...navigation} />
                  </div>
                ))}
                <dl>
                  {(["grade", "semester", "subject"] as const).map((name) => {
                    const field = entry[name];
                    const shown = describeLocalField({ ...field, raw: "" });
                    return (
                      <div key={name}>
                        <dt>{label(name)}</dt>
                        <dd>
                          {localDisplayText(shown.state)} · {localDisplayText(shown.value)}
                          <Sources inputs={field.inputs} {...navigation} />
                        </dd>
                      </div>
                    );
                  })}
                </dl>
              </article>
            ))}
            <Evidence
              coverage={narrative.coverage}
              ledger={narrative.ledger}
              issues={narrative.issues}
            />
          </>
        ) : (
          <p>기본 세특 분석 문맥이 없습니다.</p>
        )}
      </section>
      {(["narrativeJoint", "narrativeLinks"] as const).map((kind) => (
        <section key={kind} data-local-kind={kind}>
          <h4>{kind === "narrativeJoint" ? "복합 과목" : "연속 항목"}</h4>
          <p>복합 과목·연속 항목은 상세 데이터에서 대조하세요. 상세 JSON 참조.</p>
          {results[kind] ? (
            <Evidence coverage={results[kind].coverage} issues={results[kind].issues} />
          ) : (
            <p>분석 문맥이 없습니다.</p>
          )}
        </section>
      ))}
      <section aria-label="추출 원문 표기">
        {results.sourceRecordMarkers.map((marker, i) => (
          <div key={i}>
            <p>추출 텍스트 내 &apos;해당 사항 없음&apos; 표기 (미검증)</p>
            <Source input={marker.input} {...navigation} />
          </div>
        ))}
      </section>
    </section>
  );
}
