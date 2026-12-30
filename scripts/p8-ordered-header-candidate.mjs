// Local only. The chronological replay plan must never grant marker membership.
// A successful replay is necessary, not sufficient, for any header decision.
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { deferOverlapHelpers } from "./p8-planner-phase-candidate.mjs";

const supportHash = "f0d229c85c20c8a0577a27dd7d6a5249c51134ab4e2be66e38a632cb7c861751";
const bridges = new Set([
  // Bounded mask scan with full phase checks, with and without local observation.
  "fef2035a5691e2dd9e9d7628e3020d926379d656e7be9bc9c83cc15603c60c0e",
  "a1515f2115666a3bc22590556b4b038bc790aa489ccbcdab8516cef7273c7870",
  // Detached source, local composition/phase test harness, and measured preview.
  "ab1ed4062de6d327bed752beaa64bc1305b60d4495ea992ad2bae4a2e89a3a5b",
  "9a66e68d5d62421ff18bfe98a9a8761a82c3caf3479b55450efcb9935a0b34d8",
  "3432b3da2e57f9aa211866c1ca16c7c6c3106b2aa037d164149fdde87ca3c641",
]);
function swap(code, from, to) {
  if (code.split(from).length !== 2) throw Error("P8_ORDER_ANCHOR");
  return code.replace(from, () => to);
}
function supportCode(code) {
  const start = code.indexOf("export function beginCapturedGroupObservation(");
  if (start < 0) throw Error("P8_ORDER_SUPPORT");
  let s = code.slice(start);
  s = swap(
    s,
    "  finalReference?: boolean;",
    "  orderedReplay?: true;\n  finalReference?: boolean;",
  );
  s = swap(
    s,
    "  const finalReference = finalOption === true;",
    `  const finalReference = finalOption === true;
  const orderedReplay = data<unknown>(input, "orderedReplay", true);
  if (orderedReplay !== undefined && (orderedReplay !== true || !finalReference)) fail();`,
  );
  s = swap(
    s,
    `      capture.method !== "stroke" ||
      capture.args.length !== 1 ||
      !(capture.args[0] instanceof owner.Path) ||
      typeof p.strokeStyle !== "string" ||
      !/^#[0-9a-f]{6}$/i.test(p.strokeStyle) ||`,
    `      !(capture.method === "stroke" && capture.args.length === 1 && capture.args[0] instanceof owner.Path
        || (orderedReplay === true && capture !== first && members &&
          members.length < memberCount - 1 && (
            (capture.method === "fill" && capture.args[0] instanceof owner.Path &&
              (capture.args.length === 1 || (capture.args.length === 2 &&
                (capture.args[1] === "evenodd" || capture.args[1] === "nonzero")))) ||
            (capture.method === "fillText" && typeof capture.args[0] === "string" &&
              capture.args.length === 3 && Number.isFinite(capture.args[1]) && Number.isFinite(capture.args[2]))
          ))) ||
      typeof style !== "string" ||
      !/^#[0-9a-f]{6}$/i.test(style) ||`,
  );
  s = swap(
    s,
    `    const p = capture.state.properties;
    if (
      !(capture.method`,
    `    const p = capture.state.properties;
    const style = capture.method === "stroke" ? p.strokeStyle : p.fillStyle;
    if (
      !(capture.method`,
  );
  s = swap(
    s,
    "      Reflect.apply(owner.backdrop.stroke, target, member.args);",
    `      const method = member.method === "stroke" ? owner.backdrop.stroke :
        orderedReplay === true ? owner.witnessMethods.get(member.method) : undefined;
      if (!method) fail();
      Reflect.apply(method, target, member.args);`,
  );
  return code.slice(0, start) + s;
}
function bridgeCode(code) {
  let s = swap(
    code,
    "        memberSet: Set<number>;",
    "        headerInvalid?: boolean;\n        headerGlyphs?: number;\n        replayIds?: number[];\n        memberSet: Set<number>;",
  );
  s = swap(
    s,
    "          release(maskBytes);\n          // Ranges",
    `          // Preselect additional paints on the observed spans, in original order.
          // Original stroke ids alone remain eligible for axis and marker checks.
          const firstId = group.members[0], lastId = group.members[group.members.length - 1];
          if (!group.reason && markerGroups.size === 1 && lastId - firstId < 128 &&
              sourceTextPaints.some(({bbox}) => {
                visitMarker();
                return bbox[0] < group.rect[2] && bbox[0]+bbox[2] > group.rect[0] &&
                  bbox[1] < group.rect[3] && bbox[1]+bbox[3] > group.rect[1];
              })) {
            retainMarker(128 + 16 * (lastId - firstId + 1));
            const ordered: number[] = [];
            let valid = true;
            for (let id=firstId; id<=lastId; id++) {
              visitMarker();
              if (!members.has(id)) {
                const alpha = support.paints[id], paint = paints[id];
                let touches = false;
                for (const pixel of alpha.support) {
                  visitMarker();
                  if (mask[pixel >>> 3] & (1 << (pixel & 7))) { touches = true; break; }
                }
                if (!touches) continue;
                if (alpha.clipLoss || alpha.pageBoundaryContact ||
                    !((paint.source.kind === "geometry-fill" && paint.method === "fill") ||
                      (paint.source.kind === "text-fill" && paint.method === "fillText"))) {
                  valid = false;
                  break;
                }
              }
              ordered.push(id);
            }
            if (valid && ordered.length > members.size) group.replayIds = ordered;
          }
          const replayCount = group.replayIds?.length ?? group.members.length;
          release(maskBytes);
          // Ranges`,
  );
  s = swap(
    s,
    'if (group.reason) return reply("refuse", group.reason);',
    `if (group.reason) return reply("refuse", group.reason);
              if (group.replayIds) return reply("refuse", "header-proof-required");`,
  );
  s = swap(
    s,
    "              effects.push({",
    `              for (const group of markerGroups.values()) {
                visitMarker();
                if (!group.replayIds || group.reason || group.memberSet.has(paintAt)) continue;
                visitMarker(group.replayIds.length);
                if (!group.replayIds.includes(paintAt)) continue;
                const text = pending.paint.source.kind === "text-fill";
                reserve(512);
                try {
                  if (!headerPaintEvidence({
                    width,height,rect:group.rect,text,earlier:intersectsEarlierTextSupport,
                    beforeMarker:paintAt<group.paintId,clipLoss:ink.clipLoss,
                    pageBoundaryContact:ink.pageBoundaryContact,support:ink.support,changed:changedPixels,
                    tiles:pending.tiles,footprint:group.footprint,boundary:group.boundary
                  },visitMarker)) group.headerInvalid=true;
                  else if(text)group.headerGlyphs=(group.headerGlyphs??0)+1;
                } finally {release(512)}
              }
              effects.push({`,
  );
  s = swap(
    s,
    "group.complete = true;",
    `group.complete = true;
                          if (group.replayIds && (group.headerInvalid || group.headerGlyphs !== 4))
                            group.reason = "header-paint-not-verified";`,
  );
  s =
    readFileSync(new URL("./p8-ordered-header-evidence.ts", import.meta.url), "utf8").replace(
      "export function headerPaintEvidence(",
      "function headerPaintEvidence(",
    ) +
    "\n" +
    s;
  const i = s.indexOf("          group.peak ="),
    end = s.indexOf("          groupPool += initialRetained;", i);
  if (i < 0 || end < i || s.slice(i, end).split("group.members.length").length !== 6)
    throw Error("P8_ORDER_BUDGET");
  s =
    s.slice(0, i) +
    s.slice(i, end).replaceAll("group.members.length", "replayCount") +
    s.slice(end);
  s = swap(
    s,
    "if (group.reason || !group.memberSet.has(source.paintId)) continue;",
    `if (group.reason) continue;
                if (group.replayIds) {
                  visitMarker(group.replayIds.length);
                  if (!group.replayIds.includes(source.paintId)) continue;
                } else if (!group.memberSet.has(source.paintId)) continue;`,
  );
  s = swap(
    s,
    "memberIds: group.members,",
    `memberIds: group.replayIds ?? group.members,
                      ...(group.replayIds ? { orderedReplay: true as const } : {}),`,
  );
  return swap(
    s,
    "receipt.memberCount !== group.members.length",
    "receipt.memberCount !== (group.replayIds?.length ?? group.members.length)",
  );
}
function bindBridge(code) {
  let s = swap(
    code,
    "inspectMarker(paintId: number, sourceCellTiles: readonly (readonly number[])[])",
    "inspectMarker(paintId: number, sourceCellTiles: readonly (readonly number[])[], header?: readonly number[])",
  );
  s = swap(
    s,
    "                if (!group.replayIds.includes(paintAt)) continue;",
    `                if (!group.replayIds.includes(paintAt)) {
                  if(group.outsideInk?.[paintAt] && pending.paint.source.kind==="text-fill" &&
                     paintAt>group.members[0] && paintAt<group.members[group.members.length-1]){
                    const ordinal=pending.paint.source.glyphOrdinal,background=paintAt-(ordinal??-1)-1;
                    visitMarker(group.replayIds.length);
                    if(ordinal!==undefined && ordinal===pending.paint.source.callOrdinal &&
                       group.replayIds.includes(background) && paints[background].source.kind==="geometry-fill"){
                      reserve(640);
                      try{
                        if(headerPaintEvidence({width,height,rect:[0,0,1,1],text:true,
                            earlier:intersectsEarlierTextSupport,beforeMarker:paintAt<group.paintId,
                            clipLoss:ink.clipLoss,pageBoundaryContact:ink.pageBoundaryContact,
                            support:ink.support,changed:changedPixels,tiles:pending.tiles,
                            footprint:group.footprint,boundary:group.boundary},visitMarker)){
                          retainMarker(128);
                          (group.whiteInk??=new Set<number>()).add(paintAt);
                        }
                      } finally {release(640)}
                    }
                  }
                  continue;
                }`,
  );
  s = swap(
    s,
    "        const paintEffects = copyOwned(effects);",
    `        const paintEffects = copyOwned(effects);
        for(const group of markerGroups.values()){
          if(!group.replayIds||group.reason)continue;
          retainMarker(512+64*group.members.length);
          const rect=group.rect;
          group.replayOnly=new Set<number>();
          for(const id of group.members){
            visitMarker();
            if(markerGroups.has(id)||paintEffects[id].intersectsTextSupport)continue;
            const covered=(pixel:number)=>{
              for(const other of group.members){
                visitMarker();
                if(other<=id||markerGroups.has(other)||paintEffects[other].intersectsTextSupport)continue;
                const lines=paints[other].geometry!.segments,line=lines[0];
                if(lines.length!==1 || Math.max(line.y0,line.y1)<rect[1] || !(line.x0===line.x1&&(line.x0===rect[0]||line.x0===rect[2]) ||
                   line.y0===line.y1&&(line.y0===rect[1]||line.y0===rect[3])))continue;
                const pixels=support!.paints[other].support;
                visitMarker(pixels.length);
                if(pixels.includes(pixel))return true;
              }
              return false;
            };
            if(precedesHeader({rect,width,h:viewport.height,
               segments:paints[id].geometry!.segments,support:support.paints[id].support,
               footprint:group.footprint,covered},visitMarker))group.replayOnly.add(id);
          }
        }`,
  );
  s = swap(
    s,
    "const axisIds = group.members.filter((id) => !markerGroups.has(id));",
    "const axisIds = group.members.filter((id) => !markerGroups.has(id) && !(header && group.replayOnly?.has(id)));",
  );
  s = swap(
    s,
    "        headerInvalid?: boolean;",
    `        whiteInk?: Set<number>;
        replayOnly?: Set<number>;
        outsideInk?: Uint32Array;
        headerInvalid?: boolean;`,
  );
  s = swap(
    s,
    "          release(maskBytes);",
    `          if(group.replayIds) {
            retainMarker(128 + paints.length * 4);
            const outside = new Uint32Array(paints.length);
            for(let id=0;id<paints.length;id++){
              visitMarker();
              const alpha=support.paints[id];
              if(!paints[id].glyph || alpha.pageBoundaryContact || alpha.clipLoss)continue;
              if(outsideHeaderInk(alpha.support,mask,width*height,visitMarker))outside[id]=alpha.support.length;
            }
            group.outsideInk=outside;
          }
          release(maskBytes);`,
  );
  s = swap(
    s,
    `                  return reply("refuse", "glyph-contribution-not-verified");`,
    `                {
                  // Never transfer a local observation to an unverified source
                  // cell. A foreign glyph needs its own contribution evidence.
                  const id=row.paintId,count=group.outsideInk?.[id];
                  if(!header || !count || row.clipLoss || row.boundaryContact ||
                     row.disturbedAt!==null || header.includes(id) ||
                     !hasIsolatedContribution({kind:row.source.kind,mode:paints[id].sourceSlot?.state.mode,
                       white:group.whiteInk?.has(id)===true,changed:paintEffects[id].changedPixels,count,covered:row.occludedSameColor,
                       earlier:paintEffects[id].intersectsEarlierTextSupport,composed}))
                    return reply("refuse", "glyph-contribution-not-verified");
                }`,
  );
  s =
    readFileSync(new URL("./p8-header-disjoint.ts", import.meta.url), "utf8").replaceAll(
      "export function ",
      "function ",
    ) +
    "\n" +
    s;
  s = swap(
    s,
    'if (group.replayIds) return reply("refuse", "header-proof-required");',
    `if (!!group.replayIds !== !!header) return reply("refuse", "header-proof-required");
              if (header) {
                if (!sourceProofParity || !Array.isArray(header) || header.length!==4 ||
                    tiles.length!==1 || group.headerInvalid || group.headerGlyphs!==4 ||
                    !group.replayIds || group.textOverlap || !group.complete)
                    return reply("refuse","unverified-header");
                let n=0;
                for(const id of group.replayIds){
                  visitMarker();
                  if(group.memberSet.has(id))continue;
                  const row=assessments[id], paint=paints[id];
                  if(row.paintId!==id||row.boundaryContact||row.clipLoss||row.occludedSameColor||
                    row.disturbedAt!==null||paintEffects[id].intersectsEarlierTextSupport)
                    return reply("refuse","header-paint-disturbed");
                  if(row.source.kind==="geometry-fill")continue;
                  if(row.source.kind!=="text-fill"||header[n]!==id||
                     paint.glyph?.unicode!=="구분학년"[n]||paint.sourceSlot?.state.mode!==0)
                    return reply("refuse","header-identity");
                  n++;
                }
                if(n!==4)return reply("refuse","header-count");
              }`,
  );
  s = swap(
    s,
    "if (tiles.some((tile) => intersects(source.bbox, tile)))",
    `if (tiles.some((tile) => intersects(source.bbox, tile)) &&
                    !(header && source.visible && header.some(id => {
                      visitMarker();
                      return assessments[id].source.operatorOrder===source.order;
                    })))`,
  );
  s = swap(
    s,
    `                  (!row.verified && !composed) ||
                  row.clipLoss ||`,
    `                  (!row.verified && !composed && !header?.includes(row.paintId)) ||
                  row.clipLoss ||`,
  );
  s = swap(
    s,
    "              const frozenTiles = Object.freeze(tiles);",
    `              retainMarker(128+(group.replayIds?.length??0)*16);
              retainMarker(128+(group.whiteInk?.size??0)*16);
              retainMarker(128+(group.replayOnly?.size??0)*16);
              const preceding = Object.freeze(Array.from(group.replayOnly??[]));
              const isolated = Object.freeze(Array.from(group.whiteInk??[]).filter(id=>{
                visitMarker();
                const row=assessments[id];
                return row.source.kind==="text-fill" && !row.verified && row.disturbedAt===null &&
                       !row.clipLoss&&!row.occludedSameColor&&!row.boundaryContact&&
                       paints[id].sourceSlot?.state.mode===0;
              }));
              const backgrounds = Object.freeze((group.replayIds??[]).filter(id=>{
                visitMarker();
                return assessments[id].source.kind==="geometry-fill";
              }));
              const frozenTiles = Object.freeze(tiles);`,
  );
  return swap(
    s,
    "                get boundaryPaintIds() {",
    `                get precedingAxes(){checked();return preceding;},
                get isolatedFills(){checked();return isolated;},
                get headerBackgrounds(){checked();return backgrounds;},
                get boundaryPaintIds() {`,
  );
}
function shadeBridge(code) {
  const helper = readFileSync(new URL("./p8-shade-run.ts", import.meta.url), "utf8").replace(
    "export function ",
    "function ",
  );
  let s = swap(
    code,
    "          changedPixels: number;",
    "          changedPixels: number;\n          shade?: {start:number;stroke:number};",
  );
  s = swap(
    s,
    "              effects.push({",
    `              let shade:{start:number;stroke:number}|undefined;
              if (pending.paint.source.kind==="geometry-fill" && changedPixels>0 && !intersectsEarlierTextSupport) {
                // Only the two immediately preceding paints can be witnesses.
                // Fixed scratch and both the retained and copied proof are charged.
                reserve(256);
                for(let k=paintAt-1;k>=0 && k>=paintAt-2;k--){
                  visitEffect();
                  if(paints[k].source.kind!=="geometry-stroke")continue;
                  const start=shadeOnStroke({tiles:pending.tiles,width,text:textSupport!,
                    stroke:support!.paints[k].support,step:visitEffect});
                  if(start!==undefined){
                    reserve(256);
                    shade={start,stroke:k};
                    break;
                  }
                }
                release(256);
              }
              effects.push({
                ...(shade?{shade}:{}),`,
  );
  return helper + "\n" + s;
}

function bindReader(code, boundedTable) {
  if (boundedTable) {
    const helper = readFileSync(
      new URL("./p8-bounded-table.ts", import.meta.url),
      "utf8",
    ).replaceAll("export function ", "function ");
    code =
      helper +
      "\n" +
      swap(
        code,
        `              const separated = markerSourceExceptionRows(
                structure!.textPaints ?? [], tiles, finalHazards, markerOwnerOf, step,
              );`,
        `              // One synchronous proof enclosed by the original pair of
              // font guards. Resolve each intersecting row once, retaining its
              // unique owner unless it belongs to the same closed header.
              reserveSource(2048);
              const band=tiles.length===2 && finalHazards.length===1 ?
                closedGradeBand({cells:sourceCells,tiles,closed:box=>rectangleEdges(evidence.edges,box),step}) : undefined;
              const separated = markerSourceExceptionRows(
                structure!.textPaints ?? [], tiles, finalHazards, text=>{
                  const owner=markerOwnerOf(text);
                  if(band && owner!==undefined){
                    for(const index of band){step();if(index===owner)return band[0]}
                  }
                  return owner;
                },step,
              );`,
      );
  }
  let s = swap(
    code,
    "        let markersPrepared = false;",
    `        reserveSource(256);
        let headerTop:number|undefined;
        const precedingAxes = new Set<number>();
        const headerGlyphs = new Set<number>(),headerFills=new Set<number>(),adjacentFills=new Set<number>();
        let markersPrepared = false;`,
  );
  s = swap(
    s,
    "              inspection: VerifiedMarker;",
    `              header?: number[];
              inspection: VerifiedMarker;`,
  );
  s = swap(
    s,
    "            if (cells.length < 1 || cells.length > 2 || cells.some((cell) => cell.items.length > 0))",
    `            let header: number[]|undefined;
            if(number===1&&cells.length===1&&cells[0].items.length===2&&finalHazards.length===1){
              reserveSource(2048);
              output.pixels.assertCurrentSourceFonts(sourceFontAccounting);
              const index=sourceCells.findIndex(c=>{step();return c===cells[0]});
              header=resolveHeaderGlyphs({cell:cells[0],index,rows:structure!.textPaints??[],
                owners:expectedOwners,layout:output.layoutItems,glyphs:output.glyphs,keys:evidence.keys,uniqueOwner},step);
              output.pixels.assertCurrentSourceFonts(sourceFontAccounting);
            }
            if (cells.length < 1 || cells.length > 2 || (!header && cells.some((cell) => cell.items.length > 0)))`,
  );
  s = swap(
    s,
    "            if (sourceText) {\n              // The closure",
    "            if (sourceText && !header) {\n              // The closure",
  );
  s = swap(
    s,
    "            if (sourceText) continue;",
    "            if (sourceText !== !!header) continue;",
  );
  s = swap(
    s,
    "const inspection = output.pixels.inspectMarker(row.paintId, tiles);",
    "const inspection = output.pixels.inspectMarker(row.paintId, tiles, header);",
  );
  s = swap(
    s,
    "candidates.set(row.paintId, { inspection, hazard: hazards[0] });",
    "candidates.set(row.paintId, { inspection, header, hazard: hazards[0] });",
  );
  s = swap(
    s,
    "            registeredMarkers.add(id);",
    `            if(candidate.header){
              if(markerPaintIds.length!==1||headerGlyphs.size)continue;
              const fills=candidate.inspection.headerBackgrounds;
              const adjacent=candidate.inspection.isolatedFills;
              const above=candidate.inspection.precedingAxes;
              reserveSource(1024+(fills.length+adjacent.length+above.length)*64);
              headerTop=candidate.inspection.tiles[0][1];
              for(const paint of above){step();precedingAxes.add(paint)}
              for(const paint of adjacent){step();adjacentFills.add(paint)}
              for(const glyph of candidate.header){step();headerGlyphs.add(glyph)}
              for(const fill of fills){step();headerFills.add(fill)}
            }
            registeredMarkers.add(id);`,
  );
  const start = s.indexOf("        const unsupportedPixels ="),
    end = s.indexOf("        const unsupportedSemanticAnchor =", start);
  if (start < 0 || end < 0) throw Error("P8_HEADER_REGION");
  let section = s.slice(start, end);
  section = swap(
    section,
    "              pen.dash.length === 0 &&",
    `              (pen.dash.length === 0 ||
                (!blank && evidence.borders.has(id) && !precedingAxes.has(id) &&
                 !!geometryRow && dashedCellEdge(pen, geometryRow.segments, boxes, step)) ||
                (blank && evidence.borders.has(id) && !precedingAxes.has(id) &&
                 !!geometryRow && dashedCellEdge(pen, geometryRow.segments, boxes, step, true,
                   neighbor => rectangleEdges(evidence.edges,neighbor)))) &&`,
  );
  section = swap(
    section,
    "          for (const box of boxes)\n            for (const channel",
    `          reserveSource(128+64*precedingAxes.size);
          const upperHits=new Set<number>();
          for (const box of boxes)
            for (const channel`,
  );
  section = swap(
    section,
    "                ids.add(id);",
    `                ids.add(id);
                if(headerTop!==undefined && box[1]<headerTop && precedingAxes.has(id))
                  upperHits.add(id);`,
  );
  section = swap(
    section,
    '            if (\n              row.source.kind === "geometry-stroke" &&\n              evidence.borders.has(id) &&',
    `            // No boundary registration for a preceding stroke. Restrict
            // this proof to query hits in the verified lower half-plane.
            if(!blank && minimumBorder && precedingAxes.has(id) && !upperHits.has(id))continue;
            if (
              row.source.kind === "geometry-stroke" &&
              evidence.borders.has(id) &&`,
  );
  section = swap(
    section,
    "          // Blank admission additionally",
    `          reserveSource(128+adjacentFills.size*64);
          const ownedAdjacent=new Set<number>();
          // Blank admission additionally`,
  );

  section = swap(
    section,
    "              if (blank && paint.bbox",
    `              if(!blank && adjacentFills.has(row.paintId) && expectedRelevant &&
                 glyph.unicode.trim() && glyph.paints.length===1 && paint.bbox)
                ownedAdjacent.add(row.paintId);
              if (blank && paint.bbox`,
  );
  section = swap(
    section,
    "(!row.verified && glyph.unicode.trim() && !composed)",
    "(!row.verified && glyph.unicode.trim() && !composed && (blank || (!headerGlyphs.has(row.paintId) && !(adjacentFills.has(row.paintId) && expectedRelevant && glyph.paints.length===1 && paint.bbox))))",
  );
  section = swap(
    section,
    "(!row.verified && !composed)",
    "(!row.verified && !composed && !headerGlyphs.has(id) && !ownedAdjacent.has(id))",
  );
  section = swap(
    section,
    "effect?.changedPixels === 0 &&",
    "(effect?.changedPixels === 0 || (!blank && headerFills.has(id) && !!effect)) &&",
  );
  if (boundedTable)
    section = swap(
      section,
      "            return true;\n          }\n          return false;",
      `            if(!blank && row.source.kind==="geometry-fill" && effect?.shade &&
               !effect.intersectsEarlierTextSupport && !row.clipLoss && !row.boundaryContact &&
               !row.occludedSameColor && row.disturbedAt===null){
              const {stroke,start}=effect.shade, line=evidence.geometryById.get(stroke),
                prior=evidence.assessments.get(stroke);
              reserveSource(384);
              if(stroke<id && ids.has(stroke) && evidence.borders.has(stroke) &&
                 line?.segments.length===1 && line.pen?.minimumDeviceStroke===true &&
                 line.pen.dash.length===0 && prior && !prior.clipLoss && !prior.boundaryContact &&
                 !prior.occludedSameColor && prior.disturbedAt===null &&
                 evidence.effects.get(stroke)?.intersectsTextSupport===false &&
                 onClosedTop({boxes,start,count:effect.changedPixels,segment:line.segments[0],
                   width:Math.ceil(viewport.width),height:Math.ceil(viewport.height),
                   step,closed:box=>rectangleEdges(evidence.edges,box)}))continue;
            }
            return true;
          }
          return false;`,
    );
  s = s.slice(0, start) + section + s.slice(end);
  return (
    readFileSync(new URL("./p8-local-dashed-edge.ts", import.meta.url), "utf8").replace(
      "export function dashedCellEdge(",
      "function dashedCellEdge(",
    ) +
    "\n" +
    readFileSync(new URL("./p8-header-source.ts", import.meta.url), "utf8").replace(
      "export function resolveHeaderGlyphs(",
      "function resolveHeaderGlyphs(",
    ) +
    "\n" +
    s
  );
}
// Same four frame reads, channel comparisons and sorted immutable arrays.
// 7 full backings/frames, 1 byte per pixel for flags and 3 fixed arrays of
// at most area numeric slots (8 bytes each). Round 13.25 frames up to 14.
// This models logical storage, not the JS heap or GC.
// The separate tight retry admits only sparse strokes. Charge all three
// lengths together before the first allocation, never truncate a result.
function packChanges(code, frames) {
  let s = swap(
    code,
    "bytes * 19 + metadata",
    frames === 6
      ? "bytes * (peakLimit === bytes * 6 + metadata ? 6 : 11.25) + metadata"
      : "bytes * 14 + metadata",
  );
  s = swap(
    s,
    "worst-case three growable numeric result arrays",
    "three fixed lists plus a one-byte change mask",
  );
  s = swap(
    s,
    `        const changed: number[] = [],
          uncut: number[] = [],
          affected: number[] = [];`,
    `        // Both scratch canvases were released by replay's finally before
        // the after-frame read. During replay there is no after frame or mask.
        if (scratches.size !== 0) fail();
        const changes = new Uint8Array(area);
        let dc=0,uc=0,lc=0;`,
  );
  s = swap(
    s,
    `          if (d) changed.push(offset / 4);
          if (u) uncut.push(offset / 4);
          if (l) affected.push(offset / 4);
        }`,
    `          changes[offset / 4]=(d?1:0)|(u?2:0)|(l?4:0);
          if(d)dc++;
          if(u)uc++;
          if(l)lc++;
        }
        const liveFrames = requiredPeak <= bytes * 11.25 + metadata ? 5 : 7;
        if (liveFrames * bytes + area + 8 * (dc + uc + lc) + metadata > requiredPeak) throw new Error(LIMIT);
        const changed=new Array<number>(dc),uncut=new Array<number>(uc),affected=new Array<number>(lc);
        for(let pixel=area-1;pixel>=0;pixel--){
          const flags=changes[pixel];
          if(flags&1)changed[--dc]=pixel;
          if(flags&2)uncut[--uc]=pixel;
          if(flags&4)affected[--lc]=pixel;
        }
        if(dc || uc || lc)fail();`,
  );
  return swap(
    s,
    "(changed.length + uncut.length + affected.length) * 16",
    "(changed.length + uncut.length + affected.length) * 8",
  );
}
function packBridge(code, frames) {
  const parts = code.split("pageBytes * 19 + 4096");
  if (parts.length !== 4) throw Error("P8_ORDER_ANCHOR");
  const packed = parts.join(frames === 6 ? "pageBytes * 11.25 + 4096" : "pageBytes * 14 + 4096");
  if (frames !== 6) return packed;
  // On normal pages in tight mode, the two scratch backings are already
  // gone when lists are allocated. The live upper bound is 5 full frames,
  // a quarter-frame mask and three full lists (6 frames). Each pixel costs
  // exactly 45 bytes. The quarter is exact because each frame is 4 * area.
  // Keep the old seven-frame precharge in the non-tight candidate.
  // The witness list is final only here,
  // before either pool is opened. Reduce the paired leases together.
  const limited = swap(
    packed,
    "peakBytes: pageBytes * 11.25 + 4096,",
    "peakBytes: pageBytes * (witnessGroups.length ? 6 : 11.25) + 4096,",
  );
  const finish = swap(
    limited,
    "const available = maxPeak - selectionResident();",
    `const plannedAvailable = maxPeak - selectionResident();
                            // This selection runs at witness finish. Once every
                            // paint has closed, no further backdrop can start.
                            // Keep all live leases and recheck reserve(amount).
                            const available = plannedAvailable < 0 &&
                              paintAt === paints.length && !pending && !preambleEvent &&
                              backdropWindow && backdropHeld === 0 && !backdropReady &&
                              !backdropSupport && !backdropObservation
                                ? maxPeak - resident : plannedAvailable;`,
  );
  return swap(
    finish,
    "            reserve(witnessPeakLimit);",
    `            if (witnessGroups.length && backdropPool) {
              const delta=5.25 * pageBytes;
              if (backdropHeld || backdropWindow || backdropObservation || backdropSupport ||
                  backdropActivePool !== pageBytes * 11.25 + 4096 + maxReferenceRetained ||
                  backdropPool - backdropActivePool !== 2 * pageBytes || backdropPool > resident)reject();
              backdropPool -= delta;
              backdropActivePool -= delta;
              release(delta);
            }
            reserve(witnessPeakLimit);`,
  );
}
// Use a distinct export so that mixing the two local modules cannot
// silently remove the page charge. The observer retains its group limit.
function meteredSupport(code) {
  const start = code.indexOf("export function beginCapturedGroupObservation(");
  const end = code.indexOf("// No input-wide key enumeration", start);
  if (start < 0 || end <= start) throw Error("P8_ORDER_SUPPORT");
  let part = swap(
    code.slice(start, end),
    "beginCapturedGroupObservation(",
    "beginMeteredCapturedGroupObservation(",
  );
  part = swap(
    part,
    "  firstPaint: PageCapturedPaint;",
    "  chargeReplay: (amount: number) => void;\n  firstPaint: PageCapturedPaint;",
  );
  part = swap(
    part,
    "  let visits = 0;",
    `  const chargeReplay = data<(amount: number) => void>(input, "chargeReplay");
  if (typeof chargeReplay !== "function") fail();
  let visits = 0;`,
  );
  part = swap(part, "    visits += amount;", "    chargeReplay(amount);\n    visits += amount;");
  return code.slice(0, start) + part + code.slice(end);
}

function meteredBridge(code) {
  // This pass reads its private paint snapshots after capture has finished.
  // Only the decoded stroke string is cached, never a marker decision.
  code = swap(
    code,
    `        const colorOf = (id: number) => {
          visitMarker();
          const signature = paints[id].signature;`,
    `        let markerColors: Map<number, string> | undefined;
        const colorOf = (id: number) => {
          visitMarker();
          if (!markerColors) {
            retainMarker(128);
            markerColors = new Map<number, string>();
          }
          const cached = markerColors.get(id);
          if (cached !== undefined) return cached;
          const signature = paints[id].signature;`,
  );
  code = swap(
    code,
    '            return typeof color === "string" ? color : "";',
    `            const value = typeof color === "string" ? color : "";
            // The private paint still owns its signature. The temporary JSON
            // parse is charged separately and only this decoded value survives.
            retainMarker(64 + value.length * 2);
            markerColors.set(id,value);
            return value;`,
  );
  const method = "beginCapturedGroupObservation";
  if (code.split(method).length !== 4 || !code.includes("markerCounter.visit(n)"))
    throw Error("P8_ORDER_PREMISE");
  const linked = swap(
    code,
    "          visitMarker(group.visitBudget);",
    "          // Charge the shared page counter at each observer visit.",
  );
  return swap(
    linked,
    "group.observer = beginCapturedGroupObservation({",
    "group.observer = beginCapturedGroupObservation({\n                      chargeReplay: visitMarker,",
  ).replaceAll(method, "beginMeteredCapturedGroupObservation");
}
export function orderedHeaderCandidate({
  root,
  enabled = false,
  bindHeader = false,
  overlapHelpers = false,
  packBackdrop = false,
  tightBackdrop = false,
  meterReplay = false,
  sharePrelude = false,
  boundedTable = false,
}) {
  if (typeof boundedTable !== "boolean" || (boundedTable && !bindHeader))
    throw Error("P8_HEADER_MODE");
  if (typeof sharePrelude !== "boolean" || (sharePrelude && (!tightBackdrop || !overlapHelpers)))
    throw Error("P8_HEADER_MODE");
  if (typeof meterReplay !== "boolean" || (meterReplay && (!tightBackdrop || !overlapHelpers)))
    throw Error("P8_HEADER_MODE");
  if (typeof tightBackdrop !== "boolean" || (tightBackdrop && !packBackdrop))
    throw Error("P8_HEADER_MODE");
  const frames = tightBackdrop ? 6 : 14;
  if (typeof packBackdrop !== "boolean" || (packBackdrop && !bindHeader))
    throw Error("P8_HEADER_MODE");
  if (typeof overlapHelpers !== "boolean" || (overlapHelpers && !bindHeader))
    throw Error("P8_HEADER_MODE");
  if (typeof bindHeader !== "boolean" || (bindHeader && !enabled)) throw Error("P8_HEADER_MODE");
  const reader = resolve(root, "lib/trace/record-extract/observed-read.ts");
  const readerPins = new Set([
    "6188974b0ee0730a9225e22bd8f068f95279c9061612fc304c8dff376d81b27a",
    "9b734cc7a4eb32140dc176a523e1c5df8fc963273a8d90fe9510089c352d6e24",
  ]);
  if (typeof enabled !== "boolean") throw Error("P8_ORDER_MODE");
  const support = resolve(root, "lib/trace/record-extract/page-support.ts"),
    bridge = resolve(root, "lib/trace/record-extract/two-pass-pixel-bridge.ts");
  const applied = new Set();
  let ready = false;
  return {
    name: "p8-ordered-header",
    enforce: "pre",
    configResolved(config) {
      ready =
        config?.command === "serve" &&
        config.server?.hmr === false &&
        config.server?.host === "127.0.0.1";
    },
    assertApplied() {
      if (applied.size !== (enabled ? (bindHeader ? 3 : 2) : 0)) throw Error("P8_ORDER_MISSING");
    },
    transform(input, id) {
      if (
        !enabled ||
        ![support, bridge, ...(bindHeader ? [reader] : [])].includes(id.split(/[?#]/)[0])
      )
        return;
      const digest = createHash("sha256").update(input).digest("hex");
      if (
        !ready ||
        applied.has(id) ||
        (id !== support && id !== bridge && id !== reader) ||
        (id === support
          ? digest !== supportHash
          : id === reader
            ? !readerPins.has(digest)
            : !bridges.has(digest) || (bindHeader && !input.includes("sourceProofParity")))
      )
        throw Error("P8_ORDER_PREMISE");
      const code =
        id === support
          ? supportCode(input)
          : id === reader
            ? bindReader(input, boundedTable)
            : bindHeader
              ? bindBridge(bridgeCode(input))
              : bridgeCode(input);
      const result =
        overlapHelpers && id === bridge
          ? deferOverlapHelpers(code, tightBackdrop, sharePrelude)
          : code;
      const output = !packBackdrop
        ? result
        : id === bridge
          ? packBridge(result, frames)
          : id === support
            ? packChanges(result, frames)
            : result;
      const finalCode =
        !meterReplay || id === reader
          ? output
          : id === support
            ? meteredSupport(output)
            : meteredBridge(output);
      applied.add(id);
      return {
        code: boundedTable && id === bridge ? shadeBridge(finalCode) : finalCode,
        map: null,
      };
    },
  };
}
