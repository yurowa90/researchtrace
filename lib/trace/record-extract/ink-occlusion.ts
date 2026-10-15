// API scaffold for independent RED tests; no geometry is approved here.
declare const budgetTag: unique symbol;
export type InkGeometryBudget = { readonly [budgetTag]: true };
export type InkGeometryLimits = {
  memberships: number;
  visits: number;
  comparisons: number;
};
export type InkOcclusionRow = { order: number; bbox: readonly number[] };
export type InkOcclusionIndex = {
  intersectsAny(box: readonly number[], afterOrder?: number): boolean;
};
export function createInkGeometryBudget(
  limits?: Partial<InkGeometryLimits>,
): InkGeometryBudget {
  void limits;
  throw new Error("PDF_INK_GEOMETRY_NOT_VERIFIED");
}
export function createInkOcclusionIndex(
  rows: readonly InkOcclusionRow[],
  budget: InkGeometryBudget,
): InkOcclusionIndex {
  void rows;
  void budget;
  throw new Error("PDF_INK_GEOMETRY_NOT_VERIFIED");
}
