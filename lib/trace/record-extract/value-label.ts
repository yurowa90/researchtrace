const stateLabels: Record<string, string> = {
  missing: "미기재",
  invalid: "판독 불가",
  "not-calculated": "미산출",
  "not-applicable": "해당 없음",
};

/** Preserve legacy fallbacks while displaying the explicit v2 empty-value state. */
export function emptyValueLabel(
  row: { valueStates?: Partial<Record<string, string>> },
  field: string,
  fallback = "미기재",
) {
  return stateLabels[row.valueStates?.[field] || ""] || fallback;
}
