// 이메일 계정과 학생 내부 번호 계정의 식별자를 서로 다른 목적으로 유도한다.
import { mac } from "./crypto";

export const emailAccountId = (secret: string, email: string) => mac(secret, "account-id", email);
export const studentAccountId = (secret: string, studentId: string) =>
  mac(secret, "student-account-id", studentId);
