import type { ExtractionIssue, SourceRef } from "@/lib/trace/record-extract/types";
import { warningGroup } from "@/lib/trace/record-extract/warnings";

export type WarningTarget = { key: string; source?: SourceRef };
type GroupProgress = { total: number; remaining: number; next?: WarningTarget };

export function warningProgress(
  issues: ExtractionIssue[],
  originalKinds: readonly string[],
  currentRemarkKeys: readonly string[],
  acknowledged: readonly string[],
) {
  const groups = new Map<ReturnType<typeof warningGroup>, GroupProgress>();
  const checked = new Set(acknowledged);
  const remarks = new Map(
    currentRemarkKeys.map((key) => [`grades/${key.split("/")[1]}/remark`, key]),
  );
  const controls: WarningTarget[] = [];
  let remaining = 0;
  let first: WarningTarget | undefined;
  issues.forEach((issue, index) => {
    if (issue.severity !== "warning") return;
    const id = warningGroup(issue, originalKinds);
    const group: GroupProgress = groups.get(id) ?? { total: 0, remaining: 0 };
    groups.set(id, group);
    group.total++;
    const key =
      issue.code === "REMARK_UNRESOLVED"
        ? remarks.get(issue.path)
        : `${index}/${issue.code}/${issue.path}`;
    // A remark awaiting a fresh row binding still counts, but has no checkbox yet.
    if (!key || !checked.has(key)) {
      group.remaining++;
      remaining++;
    }
    if (!key) return;
    const target = { key, source: issue.sources[0] };
    controls.push(target);
    if (!checked.has(key)) {
      group.next ??= target;
      first ??= target;
    }
  });

  // Wrap once in issue order without sending the user back to the same control.
  const after = new Map<string, WarningTarget>();
  let next = first;
  for (let i = controls.length - 1; i >= 0; i--) {
    const target = controls[i];
    if (next && target.key !== next.key) after.set(target.key, next);
    if (!checked.has(target.key)) next = target;
  }
  return { groups, remaining, first, after };
}
