// Loopback only. Inputs are the module-owned frozen producer and its private snapshot.
// This proof never applies to PDF.js objects, font buffers or metered guards.
function immutablePairVerifier() {
  const {
    hasOwn,
    freeze,
    isFrozen,
    getOwnPropertyDescriptor: descriptor,
    getPrototypeOf: proto,
    is,
  } = Object;
  const array = Array.isArray;
  function lockPair(a, b, depth = 0) {
    if (depth > 32) return false;
    if (a === null || typeof a !== "object") return is(a, b) && typeof a !== "function";
    if (!b || typeof b !== "object" || a === b || !isFrozen(a) || array(a) !== array(b))
      return false;
    if (array(a)) {
      if (a.length !== b.length || a.length > 200000) return false;
      for (let k = 0; k < a.length; k++) if (!child(a, b, k, depth)) return false;
    } else {
      if (proto(a) !== null || proto(b) !== null) return false;
      let n = 0;
      for (const k in a) if (++n > 2048 || !child(a, b, k, depth)) return false;
      for (const k in b) if (--n < 0 || !hasOwn(a, k)) return false;
      if (n !== 0) return false;
    }
    freeze(b);
    return isFrozen(b);
  }
  function child(a, b, key, depth) {
    const x = descriptor(a, key),
      y = descriptor(b, key);
    return !!(
      x?.enumerable &&
      y?.enumerable &&
      hasOwn(x, "value") &&
      hasOwn(y, "value") &&
      lockPair(x.value, y.value, depth + 1)
    );
  }
  return lockPair;
}
export const lockPair = immutablePairVerifier();

export function lockLocalOperators(code) {
  const anchor = "const source = snapshot(sourceInput) as Operators;";
  const guard =
    "ownedSourceBinding && accounting === undefined ? sameLocalValues(sourceInput, source)";
  const bytes = "const match = compareFixedBytes(a, b);";
  if (
    code.split(bytes).length !== 2 ||
    code.split(anchor).length !== 2 ||
    code.split(guard).length !== 3
  )
    throw Error("G41_OPERATOR_SHAPE");
  return (
    code
      .replace(bytes, "const match = compareFixedBytes(a, b) ?? compareFontRange(a, b);")
      .replace(
        anchor,
        anchor +
          "\n          const immutableOperators = !!ownedSourceBinding && lockPair(sourceInput, source);",
      )
      .replaceAll(guard, "immutableOperators && accounting === undefined ? true : " + guard) +
    "\nconst compareFontRange = (" +
    rangeComparator.toString() +
    ")();\nconst lockPair = (" +
    immutablePairVerifier.toString() +
    ")();\n"
  );
}

// PDF.js exposes packed font data as subviews. A DataView, unlike Uint32Array,
// also permits byte offsets which are not divisible by four.
function rangeComparator() {
  const typed = Object.getPrototypeOf(Uint8Array.prototype);
  const getter = (proto, key) => Object.getOwnPropertyDescriptor(proto, key)?.get;
  const tag = getter(typed, Symbol.toStringTag),
    buffer = getter(typed, "buffer"),
    offset = getter(typed, "byteOffset"),
    length = getter(typed, "byteLength"),
    resizable = getter(ArrayBuffer.prototype, "resizable"),
    detached = getter(ArrayBuffer.prototype, "detached");
  // The private prototype pins the reader once. It is never handed to PDF.js.
  class View extends DataView {}
  Object.defineProperty(View.prototype, "getUint32", {
    value: DataView.prototype.getUint32,
    writable: false,
    configurable: false,
  });
  return function compareFontRange(a, b) {
    if (!resizable || !detached) return;
    try {
      if (tag.call(a) !== "Uint8Array" || tag.call(b) !== "Uint8Array") return;
      const x = buffer.call(a),
        y = buffer.call(b);
      if (resizable.call(x) || resizable.call(y) || detached.call(x) || detached.call(y)) return;
      const n = length.call(a);
      if (length.call(b) !== n) return false;
      const left = new View(x, offset.call(a), n),
        right = new View(y, offset.call(b), n);
      let i = 0;
      // Check all eight native words in a full block, then the remaining
      // words and final bytes. No digest or content decision is retained.
      for (; i + 32 <= n; i += 32) {
        if (
          left.getUint32(i + 0, true) !== right.getUint32(i + 0, true) ||
          left.getUint32(i + 4, true) !== right.getUint32(i + 4, true) ||
          left.getUint32(i + 8, true) !== right.getUint32(i + 8, true) ||
          left.getUint32(i + 12, true) !== right.getUint32(i + 12, true) ||
          left.getUint32(i + 16, true) !== right.getUint32(i + 16, true) ||
          left.getUint32(i + 20, true) !== right.getUint32(i + 20, true) ||
          left.getUint32(i + 24, true) !== right.getUint32(i + 24, true) ||
          left.getUint32(i + 28, true) !== right.getUint32(i + 28, true)
        )
          return false;
      }
      for (; i + 4 <= n; i += 4)
        if (left.getUint32(i, true) !== right.getUint32(i, true)) return false;
      for (; i < n; i++) if (a[i] !== b[i]) return false;
      return true;
    } catch {
      return;
    }
  };
}
export const compareFontRange = rangeComparator();

// Only the bounded, no-callback pass receives private ordered row runs.
// A native read may span gaps. Consume the original runs in order, never gap
// pixels, and debit the full rectangle against both live and cumulative limits.
// Spend gap bytes only after all remaining leaf reads have been funded.
export function packLocalRuns(code) {
  const prefix =
    "q = pass === 1 ? 20 : 12;\n                let lastGrouped = false;\n                for (let i = 0; i < n;) {\n                  ";
  const begin = prefix + "const tile = tiles[i];\n                  let r = 1;";
  const core = "observePageSupportCore(input, visit, track, close, owner, clippedOnly)";
  const opt = "  clippedOnly: boolean,\n) {\n  dimensions(input.width, input.height);";
  const funded = "frontierUpper <= readBytes - reads\n                ) {";
  const stop = "  let reads = 0,\n    peak = 0,\n    resident = 0,\n    drawCalls = 0;";
  for (const [mark, n] of [
    [begin, 1],
    [core, 1],
    [opt, 1],
    [stop, 1],
    [funded, 1],
  ])
    if (code.split(mark).length !== n + 1) throw Error("G41_MASK_SHAPE");
  return code
    .replace(core, core.slice(0, -1) + ", !consume)")
    .replace(
      opt,
      opt.replace("clippedOnly: boolean,", "clippedOnly: boolean, allowPacking: boolean,"),
    )
    .replace(
      stop,
      stop + "\n let slack=0, gapAllowance=Math.min(32*2**20, Math.floor(readBytes/16));",
    )
    .replace(funded, funded + "\n slack=Math.min(gapAllowance,readBytes-reads-frontierUpper);")
    .replace(
      begin,
      prefix +
        `const tile = tiles[i];
                  if(allowPacking && !clippedOnly && slack>0 && tile.height===1 && i+1<n) {
                    let left=tile.x,right=tile.x+tile.width,used=tile.width,j=i+1,rows=1;
                    const y=tile.y;
                    while(j<n && j-i<64){
                      const next=tiles[j];
                      const h=next.y-y+1;
                      if(next.height!==1 || h>k)break;
                      const l=Math.min(left,next.x),r=Math.max(right,next.x+next.width);
                      const area=(r-l)*h, covered=used+next.width;
                      if(area>4096 || area>covered*4 || (area-covered)*4>slack)break;
                      used=covered; left=l; right=r; rows=h; j++;
                    }
                    const span=right-left, size=span*rows*4;
                    if(j>i+1 && size<=readBytes-reads && size+used*(pass===1?16:8)<=peak-resident){
                      reserve(size);
                      try{
                        reads+=size;
                        slack-=size-used*4;gapAllowance-=size-used*4;
                        const data=canvas.getImageData(left,y,span,rows).data;
                        const erased=all[start].method==="clearRect";
                        for(;i<j;i++){
                          const run=tiles[i];
                          let at=((run.y-y)*span+run.x-left)*4+3;
                          const first=run.y*width+run.x;
                          for(let x=0;x<run.width;x++,at+=4){
                            const alpha=data[at];
                            if(erased?alpha<255:alpha>0) recordLeaf(pass,start,first+x,alpha);
                          }
                        }
                      }finally{unreserve(size);}
                      lastGrouped=false;
                      continue;
                    }
                  }
                  let r = 1;`,
    );
}

// Only consecutive additive leaves admitted by the existing cutoffs share a
// surface. Keep the full-page origin and clear the complete bitmap between
// replays. save/restore includes the clip. No borrowed canvas escapes drain.
export function reuseLocalLeaves(code) {
  const loop =
    /for \(let i = start; i < end; i\+\+\) \{\s+visit\(\);\s+walk\(i, i \+ 1, tiles, deferredUpper, deferredAllAdditive\);\s+\}/g;
  const save = "context.save();\n    try {\n      drawCalls++;";
  const restore = "context.restore();\n    }\n  };\n  const read =";
  const args = "deferredAllAdditive: boolean,";
  const make = "const canvas = raster(all[start], clipped);";
  const done = "free(canvas);\n            }\n            // Bounded inputs";
  if (
    code.match(loop)?.length !== 2 ||
    [args, make, done, save, restore].some((mark) => code.split(mark).length !== 2)
  )
    throw Error("G41_REUSE_SHAPE");
  return code
    .replace(
      save,
      save.replace("context.save()", "Reflect.apply(owner.value.backdrop.save,context,[])"),
    )
    .replace(
      restore,
      restore.replace(
        "context.restore()",
        "Reflect.apply(owner.value.backdrop.restore,context,[])",
      ),
    )
    .replace(args, args + " borrowed?: CanvasRenderingContext2D,")
    .replace(make, "const canvas = borrowed ?? raster(all[start], clipped);")
    .replace(done, "if (!borrowed) " + done)
    .replace(
      loop,
      `{
   const shared=allowPacking && !clippedOnly && tiles!==full ? allocate():undefined;
   try{
     for(let i=start;i<end;i++){
       visit();
       if(shared){
         if(i>start){
           visit();
           drawCalls++;
           Reflect.apply(owner.value.witnessMethods.get("clearRect"),shared,[0,0,width,height]);
         }
         replayAdditive(shared,all[i],clipped);
       }
       walk(i,i+1,tiles,deferredUpper,deferredAllAdditive,shared);
     }
   }finally{ slack=0; if(shared)free(shared); }
 }`,
    );
}
