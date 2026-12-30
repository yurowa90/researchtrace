// This joins source/layout identifiers only. It grants no authority to accept
// a marker, hide an occlusion, or reinterpret an occupied cell as empty.
type HeaderBox = readonly number[];
type HeaderBinding = {
  cell: { x0: number; y0: number; x1: number; y1: number; items: readonly { text: string }[] };
  index: number;
  rows: readonly { order: number; visible: boolean; bbox: HeaderBox }[];
  owners: ReadonlyMap<
    number,
    { owner: number | undefined; ambiguous: boolean; boxes: readonly HeaderBox[] }
  >;
  layout: readonly { operatorOrder: number; text: string }[];
  glyphs: readonly {
    operatorOrder: number;
    glyphOrdinal: number;
    unicode: string;
    paints: readonly { kind: string; callOrdinal: number; bbox: HeaderBox | null }[];
  }[];
  keys: ReadonlyMap<
    string,
    {
      paintId: number;
      disturbedAt: number | null;
      clipLoss: number;
      boundaryContact: boolean;
      occludedSameColor: number;
    }
  >;
  uniqueOwner: (box: HeaderBox) => number | undefined;
};
export function resolveHeaderGlyphs(s: HeaderBinding, visit: () => void): number[] | undefined {
  visit();
  const { cell: c, index } = s;
  if (
    !Number.isSafeInteger(index) ||
    index < 0 ||
    c.items.length !== 2 ||
    c.items[0].text !== "구분" ||
    c.items[1].text !== "학년" ||
    ![c.x0, c.y0, c.x1, c.y1].every(Number.isFinite) ||
    c.x0 < 0 ||
    c.y0 < 0 ||
    c.x1 > 1 ||
    c.y1 > 1 ||
    c.x0 >= c.x1 ||
    c.y0 >= c.y1
  )
    return;
  const valid = (b: HeaderBox) =>
    b.length === 4 && b.every(Number.isFinite) && b[2] > 0 && b[3] > 0;
  const ids: number[] = [];
  let n = 0,
    last = -1;
  for (const row of s.rows) {
    visit();
    const b = row.bbox,
      order = row.order;
    if (!valid(b)) return;
    const owner = s.owners.get(order);
    const overlaps = b[0] < c.x1 && b[0] + b[2] > c.x0 && b[1] < c.y1 && b[1] + b[3] > c.y0;
    if (!overlaps && owner?.owner !== index) continue;
    if (
      !overlaps ||
      !Number.isSafeInteger(order) ||
      order <= last ||
      !row.visible ||
      n >= 2 ||
      owner?.ambiguous !== false ||
      owner.owner !== index ||
      owner.boxes.length !== 1 ||
      !valid(owner.boxes[0]) ||
      s.uniqueOwner(owner.boxes[0]) !== index
    )
      return;
    const label = c.items[n++].text;
    last = order;
    let matched = 0,
      ordinal = 0;
    for (const item of s.layout) {
      visit();
      if (item.operatorOrder === order && (item.text !== label || ++matched !== 1)) return;
    }
    if (matched !== 1) return;
    for (const g of s.glyphs) {
      visit();
      if (g.operatorOrder !== order) continue;
      if (
        ordinal >= 2 ||
        g.glyphOrdinal !== ordinal ||
        g.unicode !== label[ordinal] ||
        g.paints.length !== 1
      )
        return;
      const paint = g.paints[0];
      if (
        paint.kind !== "fill" ||
        paint.callOrdinal !== ordinal ||
        !paint.bbox ||
        !valid(paint.bbox) ||
        s.uniqueOwner(paint.bbox) !== index
      )
        return;
      const evidence = s.keys.get(order + "/" + ordinal + "/" + paint.callOrdinal + "/text-fill");
      if (
        !evidence ||
        !Number.isSafeInteger(evidence.paintId) ||
        evidence.paintId < 0 ||
        evidence.paintId <= (ids.at(-1) ?? -1) ||
        evidence.disturbedAt !== null ||
        evidence.clipLoss !== 0 ||
        evidence.boundaryContact !== false ||
        evidence.occludedSameColor !== 0
      )
        return;
      ids.push(evidence.paintId);
      ordinal++;
    }
    if (ordinal !== 2) return;
  }
  return n === 2 && ids.length === 4 ? ids : undefined;
}
