import { z } from "zod";
import { extractionIssueCodes, extractionLossCodes } from "./types";
import type { ParseResult, TextPage } from "./parse";

export const extractionDiagnosticsSchema = z
  .object({
    format: z.literal("TRACE-extraction-diagnostics-v1"),
    pageCount: z.number().int().nonnegative(),
    textItemCount: z.number().int().nonnegative(),
    gradeRows: z.number().int().nonnegative(),
    attendanceRows: z.number().int().nonnegative(),
    activityRows: z.number().int().nonnegative(),
    issueCounts: z.array(
      z
        .object({
          code: z.enum(extractionIssueCodes),
          severity: z.enum(["warning", "blocking"]),
          count: z.number().int().positive(),
        })
        .strict(),
    ),
    lossCodes: z.array(z.enum(extractionLossCodes)),
  })
  .strict();

export function buildDiagnostics(pages: readonly TextPage[], result: ParseResult) {
  const counts = new Map<
    string,
    { code: (typeof extractionIssueCodes)[number]; severity: "warning" | "blocking"; count: number }
  >();
  for (const issue of result.issues) {
    if (
      !extractionIssueCodes.includes(issue.code) ||
      !["warning", "blocking"].includes(issue.severity)
    )
      continue;
    const key = `${issue.code}/${issue.severity}`;
    const entry = counts.get(key);
    if (entry) entry.count++;
    else counts.set(key, { code: issue.code, severity: issue.severity, count: 1 });
  }
  return extractionDiagnosticsSchema.parse({
    format: "TRACE-extraction-diagnostics-v1",
    pageCount: pages.length,
    textItemCount: pages.reduce((count, page) => count + page.items.length, 0),
    gradeRows: result.data.grades.length,
    attendanceRows: result.data.attendance.length,
    activityRows: result.data.activities.length,
    issueCounts: [...counts.values()].sort(
      (a, b) => a.code.localeCompare(b.code) || a.severity.localeCompare(b.severity),
    ),
    lossCodes: extractionLossCodes.filter((code) => result.lossCodes.includes(code)),
  });
}
