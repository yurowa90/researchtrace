import { z } from "zod";
import { extractionIssueCodes, valueStates } from "./types";
const text = (max: number) => z.string().trim().max(max);
const rowId = z.string().regex(/^[A-Za-z0-9_-]{1,80}$/);
const grade = z.number().int().min(1).max(3);
const semester = z.number().int().min(1).max(2);
const credits = z.number().finite().min(0).max(30);
const count = z.number().int().min(0).max(400);
const unique = <T>(rows: T[], key: (row: T) => string) =>
  new Set(rows.map(key)).size === rows.length;
export const sha256Schema = z.string().regex(/^(?:[A-Za-z0-9_-]{43}|[a-f0-9]{64})$/);
const version = z.string().regex(/^[A-Za-z0-9_.-]{1,80}$/);
export const sourceRefSchema = z
  .object({
    attachmentId: z.string().regex(/^[A-Za-z0-9_-]{8,80}$/),
    sha256: sha256Schema,
    page: z.number().int().min(1).max(100),
    bbox: z
      .tuple([
        z.number().finite().min(0).max(1),
        z.number().finite().min(0).max(1),
        z.number().finite().positive().max(1),
        z.number().finite().positive().max(1),
      ])
      .refine(([x, y, w, h]) => x + w <= 1.000001 && y + h <= 1.000001, "원문 위치를 확인하세요."),
    method: z.literal("pdf-text"),
    extractorVersion: version,
    layoutVersion: version,
  })
  .strict();
export const extractionProvenanceSchema = sourceRefSchema.omit({ page: true, bbox: true });
export const extractionIssueSchema = z
  .object({
    code: z.enum(extractionIssueCodes),
    severity: z.enum(["warning", "blocking"]),
    path: z.string().regex(/^[A-Za-z0-9_./-]{1,200}$/),
    sources: z.array(sourceRefSchema).max(30),
  })
  .strict();
const list = (max: number) =>
  z
    .array(z.string().regex(/^[A-Za-z0-9_./-]{1,200}$/))
    .max(max)
    .refine((v) => unique(v, (x) => x));
export const extractionSaveSchema = extractionProvenanceSchema
  .omit({ method: true })
  .extend({
    directoryRevision: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
    studentRevision: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
    baseDataRevision: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
    candidateDigest: sha256Schema,
    issues: z.array(extractionIssueSchema).max(1000),
    review: z
      .object({
        identityConfirmed: z.literal(true),
        confirmedFields: list(15000),
        acknowledgedWarnings: list(1000),
        sampledRows: list(403),
        excludedRows: list(403),
        removedRows: list(403),
      })
      .strict(),
  })
  .strict();
const gradeSchema = z
  .object({
    id: rowId,
    grade,
    semester,
    subject: text(120).min(1),
    subjectGroup: text(120).min(1),
    credits,
    scale: z.enum(["rank9", "rank5", "achievement"]),
    rank: z.number().int().min(1).max(9).nullable(),
    achievement: z.enum(["", "A", "B", "C", "D", "E", "P"]),
    rawScore: z.number().min(0).max(100).nullable(),
    major: z.boolean(),
    recommended: z.boolean(),
    core: z.boolean(),
    sourcePage: text(80),
  })
  .strict()
  .refine(
    (v) =>
      v.scale === "achievement"
        ? v.rank === null
        : v.rank === null || v.rank <= (v.scale === "rank5" ? 5 : 9),
    "성적 체계를 확인하세요.",
  );
const attendanceSchema = z
  .object({
    grade,
    schoolDays: count.nullable(),
    illness: count,
    unexcused: count,
    other: count,
    late: count,
    early: count,
    missed: count,
    note: text(2000),
  })
  .strict()
  .refine(
    (v) => v.schoolDays === null || v.illness + v.unexcused + v.other <= v.schoolDays,
    "결석일수를 확인하세요.",
  );
const activitySchema = z
  .object({
    id: rowId,
    kind: z.enum(["creative", "subject"]),
    grade,
    semester: semester.nullable(),
    area: text(120),
    subject: text(120),
    subjectGroup: text(120),
    credits: credits.nullable(),
    text: text(20000).min(1),
    sourcePage: text(80),
  })
  .strict()
  .refine(
    (v) =>
      v.kind === "creative" ? v.area.length > 0 : v.subject.length > 0 && v.subjectGroup.length > 0,
    "활동 영역 또는 과목을 확인하세요.",
  );
const reviewDataV1Schema = z
  .object({
    format: z.literal("TRACE-review-data-v1"),
    sourceLabel: text(200),
    sourceVersion: text(120),
    courseBasis: text(1000),
    grades: z.array(gradeSchema).max(200),
    attendance: z.array(attendanceSchema).max(3),
    activities: z.array(activitySchema).max(200),
  })
  .strict()
  .refine(
    (v) =>
      unique([...v.grades, ...v.activities], (r) => r.id) &&
      unique(v.grades, (r) => JSON.stringify([r.grade, r.semester, r.subject])) &&
      unique(v.attendance, (r) => String(r.grade)),
    "자료 번호, 같은 학기의 과목 또는 출결 학년이 중복되었습니다.",
  );

const sourceRef = z.array(sourceRefSchema).min(1).max(30).optional();
const values = (fields: readonly string[]) =>
  z
    .object(Object.fromEntries(fields.map((k) => [k, z.string().max(100).optional()])))
    .strict()
    .optional();
const states = (fields: readonly string[]) =>
  z
    .object(Object.fromEntries(fields.map((k) => [k, z.enum(valueStates).optional()])))
    .strict()
    .optional();
const gradeFields = [
  "credits",
  "rank",
  "achievement",
  "rawScore",
  "subjectMean",
  "stdDev",
  "enrollmentCount",
  "achievementDistribution",
] as const;
const attendanceFields = [
  "schoolDays",
  "illness",
  "unexcused",
  "other",
  "late",
  "early",
  "missed",
] as const;
const activityFields = ["hours", "credits", "semester"] as const;
const consistentValueStates = (
  row: { valueStates?: Record<string, string | undefined> } & Record<string, unknown>,
  context: z.RefinementCtx,
) => {
  for (const [field, state] of Object.entries(row.valueStates || {})) {
    if (state === undefined) continue;
    const value = row[field];
    const empty =
      value === null || value === undefined || (field === "achievement" && value === "");
    if ((state === "value" && empty) || (state !== "value" && !empty))
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["valueStates", field],
        message: "값과 미기재·미산출·해당 없음 상태가 일치하지 않습니다.",
      });
  }
};
const extendedGrade = gradeSchema
  .innerType()
  .extend({
    sourceRef,
    subjectMean: z.number().finite().min(0).max(100).nullable().optional(),
    stdDev: z.number().finite().min(0).max(100).nullable().optional(),
    enrollmentCount: z.number().int().min(1).max(10000).nullable().optional(),
    achievementDistribution: z
      .object({
        A: z.number().finite().min(0).max(100).optional(),
        B: z.number().finite().min(0).max(100).optional(),
        C: z.number().finite().min(0).max(100).optional(),
        D: z.number().finite().min(0).max(100).optional(),
        E: z.number().finite().min(0).max(100).optional(),
      })
      .strict()
      .refine((v) => Object.keys(v).length > 0)
      .optional(),
    creditUnit: z.enum(["unit", "credit"]).nullable().optional(),
    schoolYear: z.number().int().min(2000).max(2100).optional(),
    rawValues: z
      .object({
        ...Object.fromEntries(gradeFields.map((k) => [k, z.string().max(100).optional()])),
        remark: z
          .string()
          .min(1)
          .max(100)
          .regex(/\S/u)
          .refine(
            (v) => !/[\u0000-\u0009\u000b-\u001f\ud800-\udfff]/u.test(v),
            "비고 원문 표기를 확인하세요.",
          )
          .optional(),
      })
      .strict()
      .optional(),
    remarkState: z.literal("unresolved").optional(),
    valueStates: states(gradeFields),
  })
  .strict()
  .refine(
    (v) =>
      v.scale === "achievement"
        ? v.rank === null
        : v.rank === null || v.rank <= (v.scale === "rank5" ? 5 : 9),
    "성적 체계를 확인하세요.",
  )
  .superRefine(consistentValueStates)
  .superRefine((v, ctx) => {
    const raw = v.rawValues?.remark !== undefined;
    if (raw !== (v.remarkState === "unresolved") || (raw && !v.sourceRef?.length))
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["remarkState"],
        message: "비고 원문과 미확인 상태를 확인하세요.",
      });
  });
const reason = z
  .object({ illness: count.nullable(), unexcused: count.nullable(), other: count.nullable() })
  .strict();
const extendedAttendance = attendanceSchema
  .innerType()
  .extend({
    illness: count.nullable(),
    unexcused: count.nullable(),
    other: count.nullable(),
    late: count.nullable(),
    early: count.nullable(),
    missed: count.nullable(),
    note: z.literal(""),
    sourceRef,
    byReason: z
      .object({ absence: reason, late: reason, early: reason, missed: reason })
      .strict()
      .optional(),
    rawValues: values(attendanceFields),
    valueStates: states(attendanceFields),
  })
  .strict()
  .refine(
    (v) =>
      v.schoolDays === null ||
      (v.illness ?? 0) + (v.unexcused ?? 0) + (v.other ?? 0) <= v.schoolDays,
    "결석일수를 확인하세요.",
  )
  .refine((v) => {
    if (!v.byReason) return true;
    const sum = (r: z.infer<typeof reason>) =>
      Object.values(r).some((n) => n === null) ? null : r.illness! + r.unexcused! + r.other!;
    const absence = v.byReason.absence;
    return (
      v.illness === absence.illness &&
      v.unexcused === absence.unexcused &&
      v.other === absence.other &&
      v.late === sum(v.byReason.late) &&
      v.early === sum(v.byReason.early) &&
      v.missed === sum(v.byReason.missed)
    );
  }, "사유별 출결과 합계가 일치하지 않습니다.")
  .superRefine(consistentValueStates);
const extendedActivity = activitySchema
  .innerType()
  .extend({
    text: z
      .string()
      .max(20000)
      .refine((v) => v.trim().length > 0),
    kind: z.enum(["creative", "subject", "individual", "behavior"]),
    sourceRef,
    originalArea: text(120).optional(),
    hours: z.number().finite().min(0).max(2000).nullable().optional(),
    rawValues: values(activityFields),
    valueStates: states(activityFields),
  })
  .strict()
  .refine(
    (v) =>
      v.kind === "creative"
        ? !!v.area
        : v.kind === "subject"
          ? !!v.subject && !!v.subjectGroup
          : !v.subject && !v.subjectGroup && v.semester === null,
    "활동 영역 또는 과목을 확인하세요.",
  )
  .superRefine(consistentValueStates);
const reviewDataV2Schema = reviewDataV1Schema
  .innerType()
  .extend({
    format: z.literal("TRACE-review-data-v2"),
    grades: z.array(extendedGrade).max(200),
    attendance: z.array(extendedAttendance).max(3),
    activities: z.array(extendedActivity).max(200),
    extractionProvenance: extractionProvenanceSchema.optional(),
  })
  .strict()
  .refine(
    (v) =>
      unique([...v.grades, ...v.activities], (r) => r.id) &&
      unique(v.grades, (r) => JSON.stringify([r.grade, r.semester, r.subject])) &&
      unique(v.attendance, (r) => String(r.grade)),
    "자료 번호, 같은 학기의 과목 또는 출결 학년이 중복되었습니다.",
  );
export const reviewDataSchema = z.union([reviewDataV1Schema, reviewDataV2Schema]);
