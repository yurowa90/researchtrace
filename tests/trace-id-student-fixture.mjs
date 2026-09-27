// 3-A 테스트 도우미: 이메일 없이 학번·이름·학년도로 등록된 가상 학생을 한 커밋으로 넣는다.
// key가 없으면 키 미발급 학생(accountId null)만 넣고, 있으면 내부 번호에서 유도한 계정과 멤버를 함께 넣는다.
// 등록·발급 기능(3-A3·3-A4)이 생기기 전에도 저장 형식·권한·백업을 검증하려는 것이다. 모든 값은 가상이다.
import { hash, mac, randomKey } from "../lib/trace/crypto.ts";
import { studentAccountId } from "../lib/trace/account-id.ts";
import { canonicalStudentKey } from "../lib/trace/key-policy.ts";
import { parseStudentNumber } from "../lib/trace/student-number.ts";

export const enrollment = (year, number, status, at = "2026-03-02T00:00:00.000Z") => ({
  year,
  number,
  grade: Number(number[0]),
  className: Number(number.slice(1, 3)) + "반",
  status,
  at,
});

export async function seedIdStudent(
  f,
  { year = 2026, number, name = "가상 학생", key, enrollments, credentialVersion = 1 } = {},
) {
  const parsed = parseStudentNumber(number);
  if (!parsed) throw new Error("synthetic student number must be standard");
  const row = await f.store.get("directory");
  const directory = structuredClone(row.value);
  const id = crypto.randomUUID();
  const student = {
    id,
    name,
    number,
    grade: parsed.grade,
    year,
    className: parsed.className,
    accountId: null,
    status: "active",
    ...(enrollments ? { enrollments } : {}),
  };
  const changes = [];
  let account = null;
  if (key !== undefined) {
    const accountId = await studentAccountId(f.secret, id);
    account = {
      id: accountId,
      email: null,
      name,
      role: "student",
      active: true,
      allStudents: false,
      studentId: id,
      subject: null,
      credentialVersion,
      credentialHash: await mac(f.secret, "credential/" + accountId, canonicalStudentKey(key)),
      identityHash: "",
    };
    student.accountId = accountId;
    directory.members.push({
      id: accountId,
      email: null,
      name,
      role: "student",
      active: true,
      allStudents: false,
      studentId: id,
    });
    changes.push({ key: "account/" + accountId, revision: 0, value: account });
  }
  directory.students.push(student);
  changes.push({ key: "directory", revision: row.revision, value: directory });
  await f.store.commit({ id: "seed-id-student_" + id, changes });
  return { student, account, key };
}

// 로그인 경로(3-A5) 없이 학생 계정의 일반 세션 행을 만든다. 기존 세션 형식과 같다.
export async function seedSession(f, account, hours = 8) {
  const token = randomKey();
  await f.store.commit({
    id: "seed-session_" + crypto.randomUUID(),
    changes: [
      {
        key: "session/" + (await hash(token)),
        revision: 0,
        value: {
          accountId: account.id,
          version: account.credentialVersion,
          expires: Date.now() + hours * 3600000,
          revoked: false,
        },
      },
    ],
  });
  return token;
}

// tests/directory-invariant-cases.json의 사례 하나를 저장소 명부에 직접 넣는다(교직원 멤버는 빼고 픽스처의 관리자를 쓴다).
// 재학생에게는 빈 학생 문서를, 보관 학생에게는 보관 문서와 archive-index 항목을 함께 만든다.
export async function injectDirectoryCase(f, c) {
  const empty = () => ({ entries: [], files: [] });
  const [row, archive] = await Promise.all([
    f.store.get("directory"),
    f.store.get("archive-index"),
  ]);
  const directory = structuredClone(row.value);
  directory.students.push(...structuredClone(c.directory.students));
  directory.members.push(
    ...structuredClone(c.directory.members.filter((m) => m.role === "student")),
  );
  const changes = [{ key: "directory", revision: row.revision, value: directory }];
  for (const s of c.directory.students)
    changes.push({ key: "student/" + s.id, revision: 0, value: empty() });
  if (c.archiveIndex.length) {
    changes.push({
      key: "archive-index",
      revision: archive.revision,
      value: [...(archive.value || []), ...structuredClone(c.archiveIndex)],
    });
    for (const s of c.archiveIndex)
      changes.push({ key: "archive/" + s.id, revision: 0, value: empty() });
  }
  await f.store.commit({ id: "inject-directory-case_" + crypto.randomUUID(), changes });
}

export const LINK_VIOLATION_CASES = [
  "half link on the student side",
  "one account linked to two students",
  "empty-string accountId",
  "missing accountId property",
  "enrollments out of year order",
];
export const ALIAS_REUSE_CASE =
  "retired year and number reused by a current student (service-only rule)";
