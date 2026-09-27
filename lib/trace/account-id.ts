// 이메일 계정과 학생 내부 번호 계정의 식별자를 서로 다른 목적으로 유도한다.
import { mac } from "./crypto";

export const emailAccountId = (secret: string, email: string) => mac(secret, "account-id", email);
export const studentAccountId = (secret: string, studentId: string) =>
  mac(secret, "student-account-id", studentId);

// 스키마가 확인한 계정 형태에 맞춰 복구 시에도 같은 식별자를 유도한다.
export function recoveryAccountId(
  secret: string,
  account: { email: string | null; studentId: string | null },
) {
  if (account.email !== null) return emailAccountId(secret, account.email);
  if (account.studentId === null) throw new Error("학생 연결이 필요합니다.");
  return studentAccountId(secret, account.studentId);
}
export function validRecoveryIdentity(account: {
  email: string | null;
  role: string;
  studentId: string | null;
  identityHash: string;
  allStudents: boolean;
}) {
  if (account.email !== null && account.email !== account.email.toLowerCase()) return false;
  if (account.role === "student")
    return (
      !!account.studentId &&
      !account.allStudents &&
      (account.email === null ? account.identityHash === "" : !!account.identityHash)
    );
  return (
    account.email !== null &&
    account.studentId === null &&
    (account.role !== "teacher" || account.email.endsWith("@goedu.kr")) &&
    (account.role !== "admin" || !account.allStudents)
  );
}
