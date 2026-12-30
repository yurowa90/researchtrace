import { createHash } from "node:crypto";
import { resolve } from "node:path";

const pin = "09d25629ce9e23d1fa45315305a1aa26ebb064cb417dd9e7b78356ef32a08c41";

export function localLayoutCandidate({ root, enabled = false, maskCreativeName = false }) {
  if (
    typeof enabled !== "boolean" ||
    typeof maskCreativeName !== "boolean" ||
    (maskCreativeName && !enabled)
  )
    throw Error("P8_LAYOUT_MODE");
  const target = resolve(root, "lib/trace/record-extract/neis-parser.ts");
  let ready = false,
    applied = false;
  return {
    name: "p8-local-layout",
    enforce: "pre",
    configResolved(config) {
      ready = config?.command === "serve" && config.server?.hmr === false;
    },
    assertApplied() {
      if (enabled !== applied) throw Error("P8_LAYOUT_NOT_APPLIED");
    },
    transform(input, id) {
      if (!enabled || id.split(/[?#]/)[0] !== target) return;
      if (
        !ready ||
        id !== target ||
        applied ||
        createHash("sha256").update(input).digest("hex") !== pin
      )
        throw Error("P8_LAYOUT_PREMISE");
      let code = input;
      for (const [from, to] of edits) {
        if (code.split(from).length !== 2) throw Error("P8_LAYOUT_ANCHOR");
        code = code.replace(from, () => to);
      }
      if (maskCreativeName) {
        const anchor =
          "  if (\n    result.data.activities.some((row) => labelKey(row.text).includes(labelKey(expected.name)))";
        if (code.split(anchor).length !== 2) throw Error("P8_NAME_ANCHOR");
        code = code.replace(anchor, () => maskedCreativeDraft + anchor);
      }
      applied = true;
      return { code, map: null };
    },
  };
}
const edits = [
  [
    "    let pending: GradeGroup | null = null;",
    `    let pending: GradeGroup | null = null;
    let priorMainFoot: { group: GradeGroup; page: number } | undefined;`,
  ],
  [
    "      group.rows += scopeRows.length;\n      group.emptyPart ||= scopeRows.length === 0;",
    `      // A repeated header followed immediately by the numeric total is
      // not an empty course page. Do not infer continuation from the sum.
      const closingPage = !!joins && priorMainFoot?.group === group &&
        priorMainFoot.page + 1 === header.page && group.rows > 0 &&
        !group.emptyPart && group.schema === keys.join("|") &&
        kind === "main" && context.curriculum === 2022 && columns.length === 10 &&
        scopeRows.length === 0 && header.y0 <= 0.12 && totals.length === 1 &&
        near(header.y1,totals[0].y0) &&
        result.data.grades.length - group.scopeStart === group.rows &&
        !result.issues.slice(group.issuesStart).some(entry=>entry.severity==="blocking");
      priorMainFoot = kind === "main" && !totals.length &&
        scopeRows.length && scopeRows[scopeRows.length-1][2].owner.y1 >= 0.88
        ? {group, page:header.page} : undefined;
      group.rows += scopeRows.length;
      group.emptyPart ||= scopeRows.length === 0 && !closingPage;`,
  ],
  [
    "    const behaviorPool = regionCells(9);",
    `    const behaviorPool = regionCells(9);
    let lastBehavior: { entry: ReviewActivity; year: RuledCell; body: RuledCell } | undefined;`,
  ],
  [
    '        activity("behavior", grade.value, readCell(row[1]), row);',
    `        const entry = activity("behavior", grade.value, readCell(row[1]), row);
        lastBehavior = entry ? { entry, year, body:row[1] } : undefined;`,
  ],
  [
    `          grade = parseNumericCell(readCell(row[0]), intRule(3, 1));
        if (grade.value === null) {`,
    `          grade = parseNumericCell(readCell(row[0]), intRule(3, 1));
        const prior = lastBehavior;
        lastBehavior = undefined;
        if (prior && prior.year.page + 1 === year.page &&
            near(header.y1,year.y0) && !year.items.length &&
            near(prior.year.x0,year.x0) && near(prior.year.x1,year.x1) &&
            near(prior.body.x0,row[1].x0) && near(prior.body.x1,row[1].x1) &&
            !behaviorPool.some(c=>c.page===prior.year.page && c.y0>=prior.year.y1-1e-7)) {
          const next = behaviorPool.filter(c=>c.page===year.page &&
            near(c.y0,year.y1) && near(c.x0,year.x0) && near(c.x1,year.x1));
          const bracketed = next.length===1 &&
            cellText(next[0]).trim()===String(prior.entry.grade+1);
          // The last page has no following year to bracket the continuation.
          // Require every enrolled year in order and only a header and one row.
          const completed = result.data.activities.filter(a=>a.kind==="behavior");
          const terminal = year.page===pages.length && header.y0<=0.12 &&
            prior.year.y1>=0.89 && prior.entry.grade===expected.grade &&
            completed.length===expected.grade && completed.every((a,i)=>a.grade===i+1) &&
            behaviorPool.filter(c=>c.page===year.page).length===4;
          if ((bracketed || terminal) &&
              cellText(row[1]).trim() && clearCells([year])) {
            protectedRows(row);
            prior.entry.text += "\\n" + readCell(row[1]).trim();
            prior.entry.sourceRef = [...(prior.entry.sourceRef ?? []), ...cellSources(row)];
            prior.entry.sourcePage = prior.year.page + ", " + year.page;
            continue;
          }
        }
        if (grade.value === null) {`,
  ],
  [
    '            (matching.includes(":") && !["분석", "결론"].includes(label))',
    `            (matching.includes(":") && !["분석", "결론"].includes(label) &&
              // Only a complete quoted title with a prose suffix can continue
              // an existing subject. No second separator or pending heading.
              !(narrative && !pending &&
                /^'[^':]{1,120}:[^':]{1,120}'(?:을|를|에서|으로|의|에|와|과|이|가|은|는|라|로|란|도|인| )[^:]+$/u.test(matching)))`,
  ],
  [
    "  function extractCreative() {",
    `  const clearCells = (empty: RuledCell[]) => {
    if (!empty.length || empty.some(c=>c.items.length || c.page!==empty[0].page)) return false;
    const page = pages[empty[0].page-1], boxes = empty.map(cellBox);
    const ink = observedByPage.get(page);
    const structure = page.structure!;
    return !(ink?.hasUnsupportedBlankPaint(boxes) ||
      (!ink && structure.paints.some(p=>boxes.some(b=>intersects(b,p.bbox)))) ||
      structure.hazards.some(p=>boxes.some(b=>intersects(b,p.bbox)) &&
        (!ink || ink.hasUnsupportedSourceHazard(p))) ||
      (structure.textPaints ?? []).some(p=>(!ink || !p.visible) &&
        boxes.some(b=>intersects(b,p.bbox))));
  };
  function extractCreative() {
    let prior: { entry: ReviewActivity; page: number; cols: RuledCell[] } | undefined;`,
  ],
  [
    `        const refs = sources(
            selection.flatMap(({ items }) => items),
            header.page,
          ),`,
    `        // A shared semester sits beside several rows. Unioning it with a
        // single course can put unrelated grades inside the citation.
        const termCell = selection[0].owner, subjectCell = selection[2].owner;
        const sharedTerm = !near(termCell.y0, subjectCell.y0) ||
          !near(termCell.y1, subjectCell.y1) ||
          selection[2].items.length !== subjectCell.items.length;
        const refs = sharedTerm
          ? [...sources(selection.slice(1).flatMap(({items}) => items), header.page),
             ...sources(selection[0].items, header.page)]
          : sources(selection.flatMap(({ items }) => items), header.page),`,
  ],
  [
    "    for (const header of subjectHeaders.sort",
    `    let previousSubjectPage: number | undefined;
    for (const header of subjectHeaders.sort`,
  ],
  [
    "      for (const line of linesForPage(body.page, body.items)) {",
    `      const bodyLines = linesForPage(body.page, body.items);
      // A repeated subject header may continue prose across a page break.
      // An intervening grade table starts a separate scope, even on a new page.
      const anotherTable = previousSubjectPage === header.page ||
        (previousSubjectPage !== undefined && gradeHeaders.some(
          c => c.page === header.page && c.y1 <= header.y0 + 1e-7));
      previousSubjectPage = header.page;
      if (anotherTable) {
        narrative = null;
        if (bodyLines.length === 1 &&
            normalized(cellText(body)).replaceAll(" ", "") === "해당사항없음") {
          readCell(body);
          continue;
        }
      }
      for (const line of bodyLines) {`,
  ],
  [
    "  function extractGrades() {",
    `  const joinedTitles = new WeakMap<GradeRow,string>();
  function extractGrades() {`,
  ],
  [
    "        gradeKinds.set(row, kind);",
    `        gradeKinds.set(row, kind);
        // Preserve the printed grade value. Only the physical break can be omitted.
        const parts = raw[2].split("\\n");
        if (parts.length === 2 && parts.every(p => /^[가-힣]+(?: [가-힣]+)*$/u.test(p)) &&
            parts.join(" ") === subject && subject.length <= 120)
          joinedTitles.set(row, parts.join(""));`,
  ],
  [
    "        let jointRows: GradeRow[] | null = null;",
    `        let jointRows: GradeRow[] | null = null;
        if (!subject && title.includes(":")) {
          const label = title.slice(0,title.indexOf(":")).trimEnd();
          if (/^[가-힣]+(?: [가-힣]+)*$/u.test(label) && label.length <= 120) {
            // Compact spelling can disqualify a collision, never establish a link.
            const key = label.replaceAll(" ", "");
            const rows = result.data.grades.filter(row => row.grade === grade &&
              row.subject.replaceAll(" ", "") === key);
            if (rows.length && rows.every(row => joinedTitles.get(row) === label &&
              row.subject === rows[0].subject && row.subjectGroup === rows[0].subjectGroup &&
              gradeKinds.has(row) && gradeKinds.get(row) === gradeKinds.get(rows[0])) &&
              new Set(rows.map(row => row.semester)).size === rows.length)
              subject = rows[0].subject;
          }
        }`,
  ],
  [
    '        activity("creative", grade.value, readCell(row[3]), row, {',
    `        if (area === "동아리활동" && clearCells([row[3]])) {
          // A source-linked warning retains the printed hours for review.
          // No empty narrative or invented activity is persisted.
          readCell(row[3]);
          issue("MISSING_VALUE", "warning", "sections/6", [...cellSources([row[0]]), ...cellSources(row.slice(1,3))]);
          continue;
        }
        if (resume) {
          if (resume.grade !== grade.value || hours.value === null ||
              resume.hours !== hours.value || resume.rawValues?.hours !== rawHours) {
            issue("AMBIGUOUS_ROW");
            continue;
          }
          protectedRows(row);
          resume.text += "\\n" + readCell(row[3]).trim();
          resume.sourceRef = [...(resume.sourceRef ?? []),
            ...cellSources([row[0]]), ...cellSources(row.slice(1,3)), ...cellSources([row[3]])];
          resume.sourcePage = [...new Set(resume.sourceRef.map(ref=>ref.page))].join(", ");
          continue;
        }
        const entry = activity("creative", grade.value, readCell(row[3]), row, {
          // A shared year spans other activities. Keep it separate from
          // the activity and its hours, and exclude any wish from the body.
          sourceRef: [...cellSources([row[0]]), ...cellSources(row.slice(1, 3)), ...cellSources([row[3]])],`,
  ],
  [
    `          areaCell,
          [0],
        );`,
    `          areaCell,
          [0],
        );
        const previous = prior;
        prior = undefined;
        let resume: ReviewActivity | undefined;
        if (!matched[3] && matched[0] && matched[1] && matched[2] &&
            publicCell(areaCell, ["진로활동"]) === "진로활동") {
          const col = columns[3];
          const parts = creativePool.filter(c=>c.page===areaCell.page &&
            c.x0 < col.x1-1e-7 && c.x1 > col.x0+1e-7 &&
            c.y0 < areaCell.y1-1e-7 && c.y1 > areaCell.y0+1e-7)
            .sort((a,b)=>a.y0-b.y0 || a.x0-b.x0);
          const [label, wish, body] = parts;
          if (parts.length === 3 &&
              near(label.y0,areaCell.y0) && near(wish.y0,areaCell.y0) &&
              near(label.x0,col.x0) && near(label.x1,wish.x0) && near(wish.x1,col.x1) &&
              near(label.y1,body.y0) && near(wish.y1,body.y0) &&
              near(body.x0,col.x0) && near(body.x1,col.x1) && near(body.y1,areaCell.y1) &&
              body.items.length && !cellText(body).trim().startsWith("※")) {
            if (publicCell(label, ["희망분야"]) !== "희망분야") {
              if (!previous || previous.page + 1 !== areaCell.page ||
                  !near(header.y1,areaCell.y0) || !clearCells([label,wish]) ||
                  !previous.cols.every((cell,i)=>near(cell.x0,columns[i].x0) &&
                    near(cell.x1,columns[i].x1))) {
                issue("AMBIGUOUS_ROW");
                continue;
              }
              resume = previous.entry;
            }
            // The excluded field must never feed narrative text or its source items.
            protectedCells.add(label);
            protectedCells.add(wish);
            hide(label);
            hide(wish);
            matched[3] = body;
          }
        }`,
  ],
  [
    "          valueStates: { hours: hours.state },\n        });",
    `          valueStates: { hours: hours.state },
        });
        if (entry && area === "진로활동" && !near(row[3].y0, areaCell.y0) &&
            !creativePool.some(c=>c.page===header.page && c.y0>=areaCell.y1-1e-7))
          prior = {entry, page:header.page, cols:columns};`,
  ],
  [
    '    for (const header of creativePool.filter((cell) => publicCell(cell, ["학년"]) === "학년")) {',
    `    for (const header of creativePool.filter((cell) => publicCell(cell, ["학년"]) === "학년")) {
      const repeatedVolunteer = volunteer && header.page > volunteer.page
        ? lines.find(line => line.page===header.page && inRegion(line,6) &&
            publicLine(line,["봉사활동실적"])==="봉사활동실적")
        : volunteer;
      if (repeatedVolunteer && header.page === repeatedVolunteer.page &&
          header.items.every(item=>item.y > repeatedVolunteer.y) &&
          creativePool.some(cell => cell.page === header.page &&
            near(cell.x0,header.x1) && near(cell.y0,header.y0) &&
            cell.y1 < header.y1 - 1e-7 &&
            cell.items.length === repeatedVolunteer.items.length &&
            cell.items.every(item=>repeatedVolunteer.items.includes(item)) &&
            publicCell(cell,["봉사활동실적"]) === "봉사활동실적")) continue;`,
  ],
  [
    "            summary.forEach((cell) => readCell(cell));",
    `            summary.forEach((cell) => readCell(cell));
            // Only an exact, standalone public footnote following a verified
            // main-table total. All other residual items still reject the table.
            if (kind === "main" && keys.includes("성취도별분포비율")) {
              const tail = regionItems(7).filter(({item,page}) =>
                ((page === label.page && item.y >= label.y1) ||
                 (page === label.page+1 && end.page === page)) &&
                before({page,y:item.y},end) && !consumed.has(item));
              if (tail.length === 1) {
                const {item, page} = tail[0];
                const notePage = pages[page-1];
                const noteInk = observedByPage.get(notePage);
                if (item.text.length <= 120 &&
                    normalized(item.text).replace(/ /gu, "") ===
                      "※성취도별분포비율의E비율내에는미이수자가포함되어있음" &&
                    item.x >= label.x0 - 1e-7 &&
                    item.x + item.width <= columns[columns.length-1].x1 + 1e-7 &&
                    (end.page !== page || item.y + item.height <= end.y) &&
                    (page === label.page || !notePage.items.some(other =>
                      other !== item && !ignored.has(other) &&
                      other.y < item.y + item.height)) &&
                    !cells.some(c=>c.page === page &&
                      intersects(cellBox(c),[item.x,item.y,item.width,item.height])) &&
                    (!observed.some(ink=>ink!==undefined) || !!noteInk) &&
                    !noteInk?.hasUnsupportedSemanticAnchor([item])) consumed.add(item);
              }
            }`,
  ],
];

// Local review only. Keep the original compact-key guard after substitution.
// A split name, an overlap or a match in another section still blocks the file.
const maskedCreativeDraft = String.raw`
  if (/^[가-힣]{2,5}$/u.test(expected.name) &&
      !result.issues.some(i => i.severity === "blocking") &&
      result.data.activities.length <= 200) {
    const name = expected.name;
    const mask = "[이름 가림]";
    for (const row of result.data.activities) {
      if (row.kind !== "creative" || !row.text.includes(name) ||
          row.text.includes(mask) || row.text.length > 20000 ||
          !row.sourceRef?.length || row.sourceRef.length > 30) continue;
      // Do not splice ambiguous words, initials or a line containing only a name.
      let valid = true;
      const lines = row.text.split("\n");
      for (const line of lines) {
        if (!line.includes(name)) continue;
        if (!/[가-힣]/u.test(line.replaceAll(name, ""))) { valid = false; break; }
        for (let i = line.indexOf(name); i !== -1; i = line.indexOf(name, i + 1)) {
          const end = i + name.length;
          if ((i && !/\s/u.test(line[i-1])) ||
              (end < line.length && !/[\s.,!?]/u.test(line[end]))) {
            valid = false;
            break;
          }
        }
        if (!valid) break;
      }
      if (!valid) continue;
      const text = row.text.replaceAll(name, mask);
      if (text.length > 20000 || labelKey(text).includes(labelKey(name))) continue;
      row.text = text;
      issue("MISSING_VALUE", "warning", "activities/" + row.id + "/redacted_name", row.sourceRef);
    }
  }
`;
