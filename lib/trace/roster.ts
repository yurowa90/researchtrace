import { parseStudentNumber } from "./student-number";

export type RosterRow = {
  role: "teacher" | "student";
  email: string;
  name: string;
  number: string;
  birthDate: string;
  grade: number;
  year: number;
  className: string;
  allStudents: boolean;
};
export const rosterByteLimit = 2_000_000;
const headers = ["구분", "이메일", "이름", "학번", "생년월일", "학년도", "전교조회"];
const legacyHeaders = [
  "구분",
  "이메일",
  "이름",
  "학번",
  "생년월일",
  "학년",
  "학년도",
  "학급",
  "전교조회",
];
export const rosterTemplate =
  headers.join(",") +
  "\n학생,student@example.test,가상학생,10101,2010-01-02,2026,아니오\n교사,teacher@goedu.kr,가상교사,,,2026,아니오\n";

/** Accept a CSV export or a header-inclusive table copied from a spreadsheet. */
export function parseRosterCSV(text: string): RosterRow[] {
  if (new TextEncoder().encode(text).length > rosterByteLimit)
    throw new Error("명부는 2MB 이하로 준비하세요.");
  text = text.replace(/^\uFEFF/, "");
  const firstLine = text.split(/[\r\n]/, 1)[0];
  const separator = firstLine.includes("\t") ? "\t" : ",";
  const rows: { fields: string[]; line: number }[] = [];
  let row: string[] = [],
    field = "",
    quoted = false,
    closedQuote = false,
    line = 1,
    rowLine = 1;
  function finishField() {
    row.push(field.trim());
    field = "";
    closedQuote = false;
  }
  function finishRow() {
    finishField();
    if (row.some(Boolean)) rows.push({ fields: row, line: rowLine });
    row = [];
  }
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          quoted = false;
          closedQuote = true;
        }
      } else {
        field += c;
        if (c === "\n" || (c === "\r" && text[i + 1] !== "\n")) line++;
      }
    } else if (c === separator) finishField();
    else if (c === "\n" || c === "\r") {
      finishRow();
      if (c === "\r" && text[i + 1] === "\n") i++;
      line++;
      rowLine = line;
    } else if (c === '"') {
      if (closedQuote || field.trim()) throw new Error(`${line}행의 따옴표를 확인하세요.`);
      field = "";
      quoted = true;
    } else if (closedQuote) {
      if (c !== " " && c !== "\t") throw new Error(`${line}행의 따옴표 뒤 내용을 확인하세요.`);
    } else field += c;
  }
  if (quoted) throw new Error("명부의 닫히지 않은 따옴표를 확인하세요.");
  finishRow();
  const heading = rows.shift()?.fields;
  const legacy = heading?.join("\t") === legacyHeaders.join("\t");
  if (!legacy && heading?.join("\t") !== headers.join("\t"))
    throw new Error("예시와 같은 열 제목을 포함해 CSV로 내보내거나 표 전체를 복사하세요.");
  if (!rows.length || rows.length > 1500) throw new Error("명부는 1~1,500명씩 등록하세요.");
  const emails = new Set<string>(),
    numbers = new Set<string>();
  return rows.map(({ fields: r, line }) => {
    const bad = () => new Error(`${line}행의 구분·이메일·이름·학적 정보를 확인하세요.`);
    const yearIndex = legacy ? 6 : 5,
      accessIndex = legacy ? 8 : 6;
    if (
      r.length !== (legacy ? 9 : 7) ||
      !["학생", "교사"].includes(r[0]) ||
      !r[2] ||
      r[2].length > 80 ||
      r[1].length > 200 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(r[1]) ||
      !["예", "아니오"].includes(r[accessIndex])
    )
      throw bad();
    const email = r[1].toLowerCase(),
      year = Number(r[yearIndex]);
    if (emails.has(email)) throw new Error(`${line}행 이메일이 중복됩니다.`);
    emails.add(email);
    if (
      !Number.isInteger(year) ||
      year < 2000 ||
      year > 2100 ||
      r[3].length > 30 ||
      r[4].length > 10 ||
      (legacy && r[7].length > 80)
    )
      throw bad();
    if (r[0] === "교사" && !email.endsWith("@goedu.kr")) throw bad();
    let grade = 1,
      className = "";
    if (r[0] === "학생") {
      const parsed = parseStudentNumber(r[3]);
      if (!parsed)
        throw new Error(
          `${line}행 학번은 학년 1~3, 학급·번호 각각 01~99의 5자리 숫자로 입력하세요. 예: 11030`,
        );
      grade = parsed.grade;
      className = parsed.className;
      const suppliedClass = legacy && r[7] ? /^(\d{1,2})\s*반?$/.exec(r[7]) : null;
      if (
        legacy &&
        ((r[5] && Number(r[5]) !== grade) ||
          (r[7] && (!suppliedClass || Number(suppliedClass[1]) !== parsed.classNumber)))
      )
        throw new Error(
          `${line}행 학년·학급이 학번과 다릅니다. 학번을 확인하거나 학년·학급 칸을 비워 자동으로 입력하세요.`,
        );
      if (
        !/^\d{4}-\d{2}-\d{2}$/.test(r[4]) ||
        Number.isNaN(Date.parse(r[4])) ||
        new Date(r[4]).toISOString().slice(0, 10) !== r[4] ||
        r[4] >= new Date().toISOString().slice(0, 10)
      )
        throw bad();
      const numberKey = `${year}/${r[3]}`;
      if (numbers.has(numberKey)) throw new Error(`${line}행 학번이 중복됩니다.`);
      numbers.add(numberKey);
    }
    return {
      role: r[0] === "학생" ? "student" : "teacher",
      email,
      name: r[2],
      number: r[3],
      birthDate: r[4],
      grade,
      year,
      className,
      allStudents: r[0] === "교사" && r[accessIndex] === "예",
    };
  });
}
