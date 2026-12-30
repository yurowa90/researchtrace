/** Sources use normalized top-left PDF coordinates; no identifying PDF metadata. */
export type SourceRef = {
  attachmentId: string;
  sha256: string;
  page: number;
  bbox: [number, number, number, number];
  method: "pdf-text";
  extractorVersion: string;
  layoutVersion: string;
};
export const extractionIssueCodes = [
  "MISSING_VALUE",
  "INVALID_NUMBER",
  "UNKNOWN_LAYOUT",
  "AMBIGUOUS_ROW",
  "INCONSISTENT_TOTAL",
  "SCALE_CONFLICT",
  "IDENTITY_MISMATCH",
  "UNSUPPORTED_CONTENT",
  "BROKEN_TEXT",
  "MULTIPLE_STUDENTS",
  "SOURCE_MISSING",
  "SECTION_NOT_FOUND",
  "TABLE_UNRECOGNIZED",
  "SCALE_AMBIGUOUS",
  "SUBJECT_AMBIGUOUS",
  "CONTINUATION_AMBIGUOUS",
  "MULTI_STUDENT",
  "TEXT_CORRUPT",
  "IMAGE_ONLY",
  "IDENTITY_UNKNOWN",
  "NUMERIC_INVALID",
  "ATTENDANCE_INCOMPLETE",
  "ROW_SCALE_EXCEPTION",
  "REMARK_UNRESOLVED",
  "TEXT_LENGTH_EXCEEDED",
] as const;
export const extractionLossCodes = ["EXCLUDED_SECTION", "MIISU_CREDITS_MISSING"] as const;
export type ExtractionIssueCode = (typeof extractionIssueCodes)[number];
export type ExtractionIssue = {
  code: ExtractionIssueCode;
  severity: "warning" | "blocking";
  path: string;
  sources: SourceRef[];
};
export const valueStates = [
  "value",
  "missing",
  "not-calculated",
  "not-applicable",
  "invalid",
] as const;
export type ValueState = (typeof valueStates)[number];
export type ExtractionProvenance = {
  attachmentId: string;
  sha256: string;
  extractorVersion: string;
  layoutVersion: string;
  method: "pdf-text";
};
export type ReviewConfirmation = {
  identityConfirmed: true;
  confirmedFields: string[];
  acknowledgedWarnings: string[];
  sampledRows: string[];
  excludedRows: string[];
  removedRows: string[];
};
export type ExtractionSaveInput = Omit<ExtractionProvenance, "method"> & {
  directoryRevision: number;
  studentRevision: number;
  baseDataRevision: number;
  candidateDigest: string;
  issues: ExtractionIssue[];
  review: ReviewConfirmation;
};
export type RetractionReason = "EXTRACTION_ERROR" | "WRONG_SOURCE" | "ADMIN_CORRECTION";
export type ReviewRetraction = {
  /** Server-computed: a private-only restore preserves the approved student grade projection. */
  gradeProjectionUnchanged?: boolean;
  retracted: true;
  /** Server event time. Optional only for markers saved before audit timing. */
  at?: string;
  revision: number;
  restoredFromRevision: number;
  replacementRevision: number;
  reasonCode: RetractionReason;
};
