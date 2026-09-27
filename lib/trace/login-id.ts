// 학생 로그인 아이디의 입력을 정규화하고 표시형을 만든다.
import { parseStudentNumber } from "./student-number";

export function normalizeLoginId(raw: unknown): { year: number; number: string } | null {
  if (typeof raw !== "string" || raw.length > 40) return null;
  const value = raw.normalize("NFKC").replace(/[\s\-\u2010-\u2015\u2212\uFE63\uFF0D]/g, "");
  if (!/^[0-9]{9}$/.test(value)) return null;
  const year = Number(value.slice(0, 4));
  const number = value.slice(4);
  return year >= 2000 && year <= 2100 && parseStudentNumber(number) ? { year, number } : null;
}

export const formatLoginId = (year: number, number: string) => `${year}-${number}`;

export function loginIdOf(student: { year: number; number: string }): string | null {
  if (!Number.isInteger(student.year) || !parseStudentNumber(student.number)) return null;
  const id = normalizeLoginId(formatLoginId(student.year, student.number));
  return id ? formatLoginId(id.year, id.number) : null;
}
