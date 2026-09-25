import { decrypt, mac } from "./crypto";
import { TraceError, type Account, type Versioned } from "./model";
import { z } from "zod";

const digest = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const id = z.string().regex(/^[A-Za-z0-9_-]{8,80}$/);
const accountSchema = z
  .object({
    id,
    email: z.string().email(),
    name: z.string().min(1).max(80),
    role: z.enum(["admin", "teacher", "student"]),
    active: z.boolean(),
    allStudents: z.boolean(),
    studentId: id.nullable(),
    subject: z.string().min(1).max(255).nullable(),
    credentialVersion: z
      .number()
      .int()
      .positive()
      .max(Number.MAX_SAFE_INTEGER - 1),
    credentialHash: digest,
    identityHash: z.union([digest, z.literal("")]),
  })
  .strict()
  .superRefine((a, ctx) => {
    if (
      a.email !== a.email.toLowerCase() ||
      (a.role === "student"
        ? !a.studentId || !a.identityHash || a.allStudents
        : a.studentId !== null || (a.role === "teacher" && !a.email.endsWith("@goedu.kr"))) ||
      (a.role === "admin" && a.allStudents)
    ) {
      ctx.addIssue({ code: "custom", message: "계정 유형에 맞는 인증 정보가 필요합니다." });
    }
  });
const securitySchema = z.object({ schoolKeyHash: digest }).strict();
const partSchema = z
  .object({
    format: z.literal("TRACE-auth-part-v1"),
    storageId: z.string().regex(/^[A-Za-z0-9_-]{20,100}$/),
    authSecret: z.string().min(43),
    directoryRevision: z.number().int().positive(),
    directoryDigest: digest,
    cursor: z.number().int().min(2),
    nextCursor: z.number().int().min(3).nullable(),
    rows: z
      .array(
        z
          .object({ key: z.string(), revision: z.number().int().positive(), value: z.unknown() })
          .strict(),
      )
      .max(100),
  })
  .strict();
export type RecoveryPart = z.infer<typeof partSchema>;

export async function validateRecovery(parts: Parameters<typeof decrypt>[1][], key: string) {
  if (!/^[A-Za-z0-9_-]{43,100}$/.test(key) || !parts.length || parts.length > 100)
    throw new TraceError("복구 파일과 별도 보관한 복구키가 필요합니다.");
  const decoded = await Promise.all(
    parts.map(async (p) => partSchema.parse(await decrypt(key, p))),
  );
  decoded.sort((a, b) => a.cursor - b.cursor);
  const first = decoded[0],
    rows: Versioned[] = [],
    seen = new Set<string>(),
    subjects = new Set<string>();
  let cursor = 2;
  for (const p of decoded) {
    if (
      p.storageId !== first.storageId ||
      p.authSecret !== first.authSecret ||
      p.directoryDigest !== first.directoryDigest ||
      p.directoryRevision !== first.directoryRevision ||
      p.cursor !== cursor ||
      (p.nextCursor !== null && p.nextCursor <= p.cursor)
    )
      throw new TraceError("같은 시점의 모든 복구 조각을 선택하세요.");
    cursor = p.nextCursor ?? -1;
    for (const row of p.rows) {
      if (seen.has(row.key) || !(row.key === "security" || row.key.startsWith("account/")))
        throw new TraceError("복구 자료 구성이 올바르지 않습니다.");
      seen.add(row.key);
      if (row.key === "security") row.value = securitySchema.parse(row.value);
      else {
        const account = accountSchema.parse(row.value);
        if (
          row.key !== "account/" + account.id ||
          account.id !== (await mac(first.authSecret, "account-id", account.email))
        )
          throw new TraceError("계정 복구 자료가 올바르지 않습니다.");
        if (account.subject) {
          if (subjects.has(account.subject)) throw new TraceError("Google 계정 연결이 중복됩니다.");
          subjects.add(account.subject);
        }
        account.credentialVersion++;
        row.value = account;
      }
      rows.push(row as Versioned);
    }
  }
  if (
    cursor !== -1 ||
    !seen.has("security") ||
    rows.filter(
      (r) =>
        r.key.startsWith("account/") &&
        (r.value as Account).role === "admin" &&
        (r.value as Account).active,
    ).length !== 1
  )
    throw new TraceError("전체 조각과 관리자 계정을 확인하세요.");
  return {
    storageId: first.storageId,
    authSecret: first.authSecret,
    directoryDigest: first.directoryDigest,
    rows,
  };
}
