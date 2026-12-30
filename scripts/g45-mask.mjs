// Apply only after the SHA-pinned G37/G41 loopback transforms. The two document
// renders stay independent. Within a single support observation the second
// raster replays exactly the same private paint plus its captured clip stack.
// With an empty stack this replay yields both support channels.
export function shareUnclipped(code) {
  function edit(from, to) {
    if (code.split(from).length !== 2) throw Error("G45_SUPPORT_SHAPE");
    code = code.replace(from, () => to);
  }
  const leaf =
    "const recordLeaf = (pass: number, index: number, pixel: number, alpha: number) => {";
  edit(
    leaf,
    `
  const canShare = allowPacking && !clippedOnly && partitionStrategy === "bounded-replay";
  function identicalChannels(i:number) {
    return canShare && !all[i].state.clips.length && all[i].method!=="drawImage";
  }
  ` + leaf,
  );
  const store = "store(results![pass][index], pixel);";
  edit(
    store,
    store + "\n if(pass===1 && identicalChannels(index)) store(results![0][index],pixel);",
  );
  const check = "if (start === end || tiles.length === 0) return;";
  edit(
    check,
    check +
      `
          if(canShare && pass===0){
            let first=start;
            while(first<end && identicalChannels(first)) first++;
            if(first===end) return;
          }`,
  );
  // A leaf retained in three lists can use 24 bytes per pixel. Use the
  // stricter peak bound even when there is no opaque-overwrite sideband.
  edit("q = pass === 1 ? 20 : 12;", "q = pass===1 ? (identicalChannels(start)?28:20):12;");
  edit("size+used*(pass===1?16:8)", "size+used*(identicalChannels(start)?24:16)");
  return code;
}

export function probeLocalMask(count, tiles) {
  if (count <= 4 || count * tiles.length <= 700) return false;
  // A single continuous vertical stripe is already cheap to read.
  const first = tiles[0];
  for (let i = 1; i < tiles.length; i++) {
    const t = tiles[i];
    if (t.x !== first.x || t.width !== first.width || t.y !== first.y + i) return true;
  }
  return false;
}

// The writer temporarily removes Array.prototype so inherited setters cannot
// intercept an indexed append. The rows remain private until sealed.
export function localRows() {
  const proto = Array.prototype;
  const { setPrototypeOf, freeze } = Object;
  const rows = new WeakSet();
  const has = rows.has.bind(rows),
    add = rows.add.bind(rows),
    drop = rows.delete.bind(rows);
  const make = () => setPrototypeOf([], null);
  function seal(groups, charge) {
    for (let i = 0; i < groups.length; i++) {
      const group = groups[i];
      for (let j = 0; j < group.length; j++) {
        const row = group[j];
        freeze(setPrototypeOf(row, proto));
        if (row.length >= 64 && charge()) add(row);
      }
    }
  }
  function release(groups) {
    for (let i = 0; i < groups.length; i++) {
      const group = groups[i];
      for (let j = 0; j < group.length; j++) drop(group[j]);
    }
  }
  return { make, seal, has, release };
}

export function registerPixelRows(code) {
  const start = code.indexOf("  const results = clippedOnly");
  const end = code.indexOf("  let clippedRows:", start);
  if (start < 0 || end < 0) throw Error("G45_ROW_SHAPE");
  const original = code.slice(start, end);
  const produce = `  const canShare = allowPacking && !clippedOnly && partitionStrategy === "bounded-replay";`;
  const edit = (from, to) => {
    if (code.split(from).length !== 2) throw Error("G45_MASK_EDIT");
    code = code.replace(from, () => to);
  };
  edit(produce, "");
  edit("    for (const rows of results!) {", "    if(!canShare) for (const rows of results!) {");
  edit(
    original,
    produce +
      `
  const results = canShare ? (()=>{
    const lists:number[][][]=pixelRows.make();
    for(let i=0;i<4;i++){
      const group:number[][]=pixelRows.make();
      for(let j=0;j<paintCount;j++)group[j]=pixelRows.make();
      lists[i]=group;
    }
    return lists;
  })() : ` +
      original.slice("  const results = ".length),
  );
  edit("    out.push(index);", "    if(canShare) out[out.length]=index;else out.push(index);");
  const publish = "    let paints: readonly Support[] = Object.freeze(";
  edit(
    publish,
    `    let projectionBytes=0;
    if(canShare) pixelRows.seal(results!,()=>{
      if(peak-resident<64)return false;
      reserve(64);retained+=64;projectionBytes+=64;return true;
    });
` + publish,
  );
  // The planner is the sole consumer of the private row identities. Keep
  // the frozen pixel data and the high-water mark through the second pass.
  edit("type SupportReceipt = {", "type SupportReceipt = { retireRows?(): number;");
  edit(
    "    supportReceipts.set(result, {",
    `    supportReceipts.set(result, {
      retireRows(){
        check();
        if(!projectionBytes)return 0;
        pixelRows.release(results!);
        const credit=projectionBytes;
        projectionBytes=0;
        retained-=credit;
        unreserve(credit);
        return credit;
      },`,
  );
  edit(
    "    if (results) results.length = 0;",
    "    if (canShare && results) pixelRows.release(results);\n    if (results) results.length = 0;",
  );
  const drop = "        results!.length = 0;";
  edit(drop, "        if(projectionBytes) pixelRows.release(results!);\n" + drop);
  edit(
    "shouldProbeMask(count, tiles.length, height)",
    "(shouldProbeMask(count, tiles.length, height) || (allowPacking && probeLocalMask(count, tiles)))",
  );
  return (
    code +
    `
const pixelRows=(${localRows.toString()})();
export const isLocalPixelRow=pixelRows.has;
export function retireProjectionRows(receipt:object){
  return supportReceipts.get(receipt)?.retireRows?.() ?? 0;
}
${probeLocalMask.toString()}
`
  );
}

export function projectPixelRows(code) {
  const step = "const pixel = number(data(v, String(i)));";
  const start =
    "let last = -1;\n    for (let i = 0; i < length; i++) {\n      step();\n      " + step;
  if (code.split(start).length !== 2) throw Error("G45_PROJECT_SHAPE");
  return (
    'import {isLocalPixelRow} from "./page-support";\n' +
    code.replace(
      start,
      "const internalPixels = isLocalPixelRow(v as object);\n    " +
        start.replace(
          step,
          "const pixel = number(internalPixels ? (v as number[])[i] : data(v, String(i)));",
        ),
    )
  );
}
