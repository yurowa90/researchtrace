import type { ValueState } from "./types";

export type NumericRule = {
  integer: boolean;
  min: number;
  max: number;
  dotMeansNotCalculated: boolean;
};
export function parseNumericCell(
  raw: string,
  rule: NumericRule,
): {
  state: ValueState;
  value: number | null;
} {
  const token = raw.normalize("NFC").trim();
  if (!token) return { state: "missing", value: null };
  if (rule.dotMeansNotCalculated && /^[･·]$/u.test(token))
    return { state: "not-calculated", value: null };
  const syntax = rule.integer ? /^\d+$/u : /^\d+(?:\.\d+)?$/u;
  const value = Number(token);
  if (
    !syntax.test(token) ||
    !Number.isFinite(value) ||
    value < rule.min ||
    value > rule.max ||
    (rule.integer && !Number.isSafeInteger(value))
  )
    return { state: "invalid", value: null };
  return { state: "value", value };
}

export type RowScaleInput = {
  curriculum: 2015 | 2022 | null;
  table: "main" | "career" | "sports" | "liberal";
  subjectGroup: string;
  subject: string;
  remarkCodes: readonly string[];
  hasStdDev: boolean;
  rankToken: string;
};
export function resolveRowScale(row: RowScaleInput): {
  state: "resolved" | "blocked";
  scale: "rank5" | "rank9" | "achievement" | null;
  warning: boolean;
} {
  const blocked = { state: "blocked", scale: null, warning: true } as const;
  if (row.curriculum !== 2015 && row.curriculum !== 2022) return blocked;
  const token = row.rankToken.normalize("NFC").trim();
  const group = row.subjectGroup.normalize("NFC").replace(/\s/gu, "");
  if (row.table !== "main") {
    if (row.hasStdDev || (token && token !== "P" && !/^[･·]$/u.test(token))) return blocked;
    return { state: "resolved", scale: "achievement", warning: false };
  }
  if (group === "교양") {
    if (token !== "P" || row.hasStdDev) return blocked;
    return { state: "resolved", scale: "achievement", warning: true };
  }
  if (
    row.curriculum === 2015 &&
    row.subject.normalize("NFC").replace(/\s/gu, "") === "과학탐구실험"
  ) {
    if (token && !/^[･·]$/u.test(token)) return blocked;
    return { state: "resolved", scale: "achievement", warning: true };
  }
  const returned = row.remarkCodes.includes("RETURNED");
  if (row.curriculum === 2022 && row.hasStdDev !== returned) return blocked;
  const scale = row.curriculum === 2015 || returned ? "rank9" : "rank5";
  const rank = parseNumericCell(token, {
    integer: true,
    min: 1,
    max: scale === "rank9" ? 9 : 5,
    dotMeansNotCalculated: true,
  });
  if (rank.state === "invalid" || rank.state === "missing") return blocked;
  return { state: "resolved", scale, warning: returned };
}
