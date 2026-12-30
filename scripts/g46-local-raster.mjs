// Only transform the source-pinned loopback reader. The independent reference
// and metered readers retain their original native read boundaries.
export function groupParentRuns(code) {
  const begin = `                for (const tile of tiles) {
                  visit();
                  read(parent, tile, false, (pixel) => {`;
  const end = `                  });
                }
                free(parent);`;
  const paint = "                replayAdditive(parent, all[i], clipped);";
  if (code.split(paint).length !== 2) throw Error("G46_ADDITIVE_SHAPE");
  // A shared unclipped leaf is already omitted from the first support pass.
  // Exclude its pixels from that pass's additive search mask as well. It
  // still participates in the second pass, which provides both channels.
  code = code.replace(
    paint,
    "                if(pass!==0 || !identicalChannels(i)) replayAdditive(parent, all[i], clipped);",
  );
  if (code.split(begin).length !== 2 || code.split(end).length !== 2)
    throw Error("G46_PARENT_SHAPE");
  return code.replace(begin, "                const appendPixel = (pixel:number) => {").replace(
    end,
    `                };
                const batchRows = canShare && tiles!==full ? Math.min(16,readbackRows ?? 16) : 1;
                // Only the last pass knows a bound for every pending sibling.
                // A binary subtree with n leaves reads at most 2n-1 masks,
                // each a subset of the incoming mask. The same bound applies
                // to the subtrees represented by deferredUpper.
                let spare=0;
                if(batchRows>1 && finalFrontier && deferredUpper!==undefined &&
                   gapAllowance>0 && readBytes-reads>=128*2**20){
                  let pixels=0;
                  for(let t=0;t<tiles.length;t++) pixels+=tiles[t].width;
                  const bound=2*(deferredUpper+4*count*pixels);
                  if(Number.isSafeInteger(bound) && bound<readBytes-reads)
                    spare=Math.min(gapAllowance,readBytes-reads-bound);
                }
                if(batchRows===1){
                  for(const tile of tiles){
                    visit();
                    read(parent,tile,false,appendPixel);
                  }
                } else for(let i=0;i<tiles.length;){
                  visit();
                  const tile=tiles[i++];
                  // Read one rectangle and scan only the original runs. No
                  // pixel from the gaps is forwarded to either proof channel.
                  if(spare>0 && tile.height===1 && i<tiles.length){
                    let left=tile.x,right=tile.x+tile.width,used=tile.width,j=i,rows=1;
                    while(j<tiles.length && j-i<63){
                      const r=tiles[j],h=r.y-tile.y+1;
                      if(h>batchRows || r.height!==1)break;
                      const lo=Math.min(left,r.x),hi=Math.max(right,r.x+r.width);
                      const area=(hi-lo)*h,covered=used+r.width;
                      if(area>4096 || area>4*covered || 4*(area-covered)>spare ||
                         4*area+64*covered>peak-resident)break;
                      left=lo;right=hi;used=covered;rows=h;j++;
                    }
                    if(j>i){
                      const span=right-left,size=span*rows*4,extra=size-used*4;
                      if(size>readBytes-reads) throw new Error(LIMIT);
                      reserve(size);
                      try{
                        reads+=size;spare-=extra;gapAllowance-=extra;
                        const bytes=parent.getImageData(left,tile.y,span,rows).data;
                        for(let k=i-1;k<j;k++){
                          const r=tiles[k],first=r.y*width+r.x;
                          let at=((r.y-tile.y)*span+r.x-left)*4+3;
                          for(let x=0;x<r.width;x++,at+=4)
                            if(bytes[at]>0)appendPixel(first+x);
                        }
                      }finally{unreserve(size);}
                      i=j;
                      continue;
                    }
                  }
                  let h=1;
                  // Do not span gaps. Leave enough room for both the tile
                  // and one 64-byte output run per pixel, even on error.
                  if(tile.height===1){
                    const maxRows=Math.min(batchRows,Math.floor((peak-resident-64)/(68*tile.width)));
                    while(h<maxRows && i<tiles.length){
                      const nextRow=tiles[i];
                      if(nextRow.x!==tile.x || nextRow.width!==tile.width ||
                         nextRow.y!==tile.y+h || nextRow.height!==1)break;
                      i++; h++;
                    }
                  }
                  if(h===1) read(parent,tile,false,appendPixel);
                  else {
                    reserve(64);
                    try{
                      read(parent,{x:tile.x,y:tile.y,width:tile.width,height:h},false,appendPixel);
                    } finally { unreserve(64); }
                  }
                }
                free(parent);`,
  );
}
