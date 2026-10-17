import type { GradeRow, GradeScope } from "./review-model";
import { TraceError } from "./model";

export type GradePoint = {
  numerator: number | null;
  denominator: number | null;
  exactNumerator: string | null;
  exactDenominator: string | null;
  average: number | null;
  display: string;
  totalCredits: number | null;
  held: boolean;
  excludedCount: number;
};
const invalid = () => new TraceError("성적 계산 입력을 확인하세요.", 400);
function ratio(n: bigint, d: bigint): string {
  if (!d) return "자료 없음";
  const rounded = (n * BigInt(200) + d) / (d * BigInt(2));
  return `${rounded / BigInt(100)}.${String(rounded % BigInt(100)).padStart(2, "0")}`;
}
export function formatGradeAverage(numerator: number, denominator: number): string {
  if (![numerator, denominator].every((v) => Number.isSafeInteger(v) && v >= 0)) throw invalid();
  return ratio(BigInt(numerator), BigInt(denominator));
}
function decimal(value: number): { n: bigint; places: number } {
  if (!Number.isFinite(value) || value < 0 || value > 30) throw invalid();
  const [mantissa, exponent = "0"] = String(value).toLowerCase().split("e");
  const [whole, fraction = ""] = mantissa.split(".");
  const places = fraction.length - Number(exponent);
  const n = BigInt(whole + fraction);
  return places < 0 ? { n: n * BigInt(10) ** BigInt(-places), places: 0 } : { n, places };
}
export function summarizeGrades(rows: GradeRow[], scope: GradeScope = "all") {
  if (!["all", "major", "recommended", "core"].includes(scope)) throw invalid();
  const selected = rows.filter((r) => scope === "all" || r[scope]);
  const prepared = selected.map((r) => {
    if (
      !Number.isInteger(r.grade) ||
      r.grade < 1 ||
      r.grade > 3 ||
      ![1, 2].includes(r.semester) ||
      !["rank5", "rank9", "achievement"].includes(r.scale)
    )
      throw invalid();
    const credits = decimal(r.credits);
    if (
      r.rank !== null &&
      (!Number.isInteger(r.rank) || r.rank < 1 || r.rank > (r.scale === "rank5" ? 5 : 9))
    )
      throw invalid();
    const knownCredits =
      r.credits > 0 &&
      r.creditUnit !== null &&
      (r.valueStates?.credits === undefined || r.valueStates.credits === "value");
    const included =
      knownCredits &&
      r.scale !== "achievement" &&
      r.achievement !== "P" &&
      r.rank !== null &&
      (r.valueStates?.rank === undefined || r.valueStates.rank === "value");
    return { row: r, credits, knownCredits, included };
  });
  const scales = new Set(
    prepared.filter((p) => p.row.scale !== "achievement").map((p) => p.row.scale),
  );
  if (scales.size > 1) throw new TraceError("5등급과 9등급 성적은 혼합 계산할 수 없습니다.", 400);
  const scale = (scales.values().next().value ?? null) as "rank5" | "rank9" | null;
  const point = (items: typeof prepared): GradePoint => {
    const places = Math.max(0, ...items.map((p) => p.credits.places));
    let n = BigInt(0),
      d = BigInt(0),
      total = BigInt(0),
      excludedCount = 0;
    for (const p of items) {
      const c = p.credits.n * BigInt(10) ** BigInt(places - p.credits.places);
      if (p.knownCredits) total += c;
      if (p.included) {
        n += c * BigInt(p.row.rank!);
        d += c;
      } else excludedCount++;
    }
    const held = items.some((p) => p.row.remarkState === "unresolved");
    return {
      held,
      numerator: Number(`${n}e-${places}`),
      denominator: Number(`${d}e-${places}`),
      exactNumerator: String(n),
      exactDenominator: String(d),
      average: d ? Number(`${n}e-${places}`) / Number(`${d}e-${places}`) : null,
      display: ratio(n, d),
      totalCredits: Number(`${total}e-${places}`),
      excludedCount,
      ...(held
        ? {
            numerator: null,
            denominator: null,
            exactNumerator: null,
            exactDenominator: null,
            average: null,
            totalCredits: null,
            display: "보류",
          }
        : {}),
    };
  };
  return {
    scale,
    heldCount: selected.filter((row) => row.remarkState === "unresolved").length,
    rows: selected,
    semesters: Array.from({ length: 6 }, (_, index) => {
      const grade = Math.floor(index / 2) + 1,
        semester = (index % 2) + 1;
      return {
        grade,
        semester,
        ...point(prepared.filter((p) => p.row.grade === grade && p.row.semester === semester)),
      };
    }),
    cumulative: point(prepared),
  };
}
