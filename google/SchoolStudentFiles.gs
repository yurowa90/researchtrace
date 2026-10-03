// Administrator-only discovery and verified copies. Source files are never changed.
function traceStudentIds(config){return ['folderId','spreadsheetId','recordsFolderId','referencesFolderId','resultsFolderId','backupsFolderId'].map(k=>config[k]);}
function traceStudentConfig(config){return traceHashText(JSON.stringify([config.studentSourceFolderId,config.ownerEmail,...traceStudentIds(config)]));}
function traceStudentMeta(id){
  if(typeof id!=='string'||!/^[A-Za-z0-9_-]{1,100}$/.test(id))fail('INVALID_STATE');
  // Classify absence only for student-source metadata; library RPC semantics
  // stay unchanged and throttling/server failures must remain retryable.
  const response=UrlFetchApp.fetch('https://www.googleapis.com/drive/v3/files/'+encodeURIComponent(id)+'?fields='+encodeURIComponent(traceLibraryFields()+',driveId,owners(emailAddress),capabilities(canCopy)'),{
    method:'get',headers:{Authorization:'Bearer '+ScriptApp.getOAuthToken()},muteHttpExceptions:true});
  if(response.getResponseCode()===404)fail('MISSING_FILE');
  if(response.getResponseCode()!==200)fail('GOOGLE_ERROR');
  const text=response.getContentText();let file;
  try{file=JSON.parse(text);}catch{fail('INVALID_STATE');}
  if(!file||typeof file!=='object'||Array.isArray(file)||typeof file.id!=='string'||file.id!==id)fail('INVALID_STATE');
  if(file.parents===undefined)file.parents=[];
  if(!Array.isArray(file.parents)||file.parents.length>1||file.parents.some(p=>typeof p!=='string'||!p))fail('INVALID_STATE');
  return file;
}
function traceStudentPrivate(config,file){
  if(file.driveId||!Array.isArray(file.owners)||file.owners.length!==1||typeof file.owners[0].emailAddress!=='string'||file.owners[0].emailAddress.toLowerCase()!==config.ownerEmail.toLowerCase())fail('PRIVATE_STORAGE_REQUIRED');
  assertOwnerOnly(file.id,config.ownerEmail.toLowerCase());
}
function traceStudentChecked(config,id,memo){
  if(memo?.has(id))return memo.get(id);
  const file=traceStudentMeta(id);traceStudentPrivate(config,file);
  if(memo)memo.set(id,file);
  return file;
}
function traceStudentChain(config,id,forbidden,memo){
  const seen=new Set(),chain=[];
  for(let i=0;i<24;i++){
    if(seen.has(id)||(forbidden&&forbidden.includes(id)))fail('INVALID_STATE');seen.add(id);
    const file=traceStudentChecked(config,id,memo);
    if(file.id!==id||file.trashed||i>0&&file.mimeType!=='application/vnd.google-apps.folder')fail('INVALID_STATE');
    chain.push(file);if(!file.parents.length)return chain;id=file.parents[0];
  }
  fail('INVALID_STATE');
}
function traceStudentRoot(config,memo){
  memo=memo||new Map();
  traceSheet(config,'_trace_student_sources');
  const root=config.studentSourceFolderId;
  if(typeof root!=='string'||!/^[A-Za-z0-9_-]{20,100}$/.test(root)||/replace|example|your-school/i.test(root))fail('INVALID_STATE');
  if(new Set(traceStudentIds(config)).size!==6)fail('INVALID_STATE');
  const source=traceStudentChain(config,root,traceStudentIds(config),memo);
  if(source[0].mimeType!=='application/vnd.google-apps.folder')fail('INVALID_STATE');
  for(const id of traceStudentIds(config)){
    const trace=traceStudentChain(config,id,undefined,memo);
    if(trace.some(f=>f.id===root))fail('INVALID_STATE');
  }
  return source[0];
}
function traceStudentUnder(config,id,path,pathIds,memo){
  const chain=traceStudentChain(config,id,traceStudentIds(config),memo),at=chain.findIndex(f=>f.id===config.studentSourceFolderId);
  if(at<0||at>9)fail('INVALID_STATE');
  if(path&&JSON.stringify(chain.slice(0,at).reverse().map(f=>f.name))!==JSON.stringify(path))fail('INVALID_STATE');
  if(pathIds&&JSON.stringify(chain.slice(0,at).reverse().map(f=>f.id))!==JSON.stringify(pathIds))fail('INVALID_STATE');
  return chain[0];
}
function traceStudentPublic(job){return{id:job.id,status:job.status,stage:job.stage,year:job.year,done:job.done};}
function traceStudentBound(config,job){if(job.rootId!==config.studentSourceFolderId||job.configHash!==traceStudentConfig(config))fail('CONFLICT');}
function traceStudentSmall(value){if(JSON.stringify(value).length>30000)fail('STORAGE_LIMIT');}
function traceStudentFrame(folder){
  if(!folder||typeof folder!=='object'||Array.isArray(folder)||typeof folder.id!=='string'||!/^[A-Za-z0-9_-]{1,100}$/.test(folder.id)||typeof folder.token!=='string'||!Array.isArray(folder.path)||!Array.isArray(folder.pathIds)||folder.path.length!==folder.pathIds.length||folder.path.length>8||folder.path.some(p=>typeof p!=='string')||folder.pathIds.some(p=>typeof p!=='string'||!p))fail('INVALID_STATE');
}
function traceStudentScan(config,input){
  const key='student-scan/'+input.id,row=traceRead(config,key),state=traceRead(config,'student-files-state');let job=row.value;
  if(input.action==='scan-start'){
    if(!Number.isSafeInteger(input.year)||input.year<2000||input.year>2100)fail('INVALID_STATE');
    if(job){traceStudentBound(config,job);if(job.year!==input.year)fail('CONFLICT');traceStudentRoot(config);return traceStudentPublic(job);}
    traceStudentRoot(config);
    if(state.value?.status==='running')fail('CONFLICT');
    job={id:input.id,year:input.year,rootId:config.studentSourceFolderId,configHash:traceStudentConfig(config),status:'running',stage:'scan',queue:[{id:config.studentSourceFolderId,token:'',path:[],pathIds:[]}],done:0,markRow:2};
    traceCommit(config,{id:'student-start-'+input.id,changes:[{key:key,revision:row.revision,value:job},{key:state.key,revision:state.revision,value:{scanId:job.id,rootId:job.rootId,status:job.status}}]});
    return traceStudentPublic(job);
  }
  if(!job)fail('MISSING_FILE');
  if(input.action!=='scan-cancel')traceStudentBound(config,job);
  if(input.action==='scan-status')return traceStudentPublic(job);
  if(job.status!=='running')return traceStudentPublic(job);
  const changes=[];
  if(input.action==='scan-cancel'){
    job.status='cancelled';job.queue=[];
    if(state.value?.scanId===job.id)changes.push({key:state.key,revision:state.revision,value:{scanId:job.id,rootId:job.rootId,status:job.status}});
  }else if(input.action==='scan-step'){
    if(state.value?.scanId!==job.id)fail('CONFLICT');
    if(!['scan','mark'].includes(job.stage)||!Number.isSafeInteger(job.done)||job.done<0||!Number.isSafeInteger(job.markRow)||job.markRow<2)fail('INVALID_STATE');
    if(job.stage==='scan'){
      if(!Array.isArray(job.queue)||job.queue.length>500)fail('INVALID_STATE');
      job.queue.forEach(traceStudentFrame);
    }
    const memo=new Map();traceStudentRoot(config,memo);
    if(job.stage==='scan'){
      // Budgets count all children, including folders and skipped native files.
      // Metadata/ACL memo lives only in this call; post-I/O walks always read anew.
      const deadline=Date.now()+1500,postChecks=[];let examined=0,frames=0;
      while(job.queue.length&&examined<20&&frames<20&&(frames===0||Date.now()<deadline)){
      const folderIndex=job.queue.length-1,folder=job.queue[folderIndex];
      traceStudentFrame(folder);
      if(folder){frames++;
        const live=traceStudentUnder(config,folder.id,folder.path,folder.pathIds,memo);
        if(live.mimeType!=='application/vnd.google-apps.folder'||folder.parentId&&live.parents[0]!==folder.parentId)fail('INVALID_STATE');
        const q="'"+folder.id+"' in parents and trashed = false";
        const pageSize=20-examined,result=traceLibraryDrive('?q='+encodeURIComponent(q)+'&pageSize='+pageSize+'&fields='+encodeURIComponent('nextPageToken,files('+traceLibraryFields()+')')+(folder.token?'&pageToken='+encodeURIComponent(folder.token):''));
        if(result.files===undefined)result.files=[];
        if(!Array.isArray(result.files)||result.files.length>pageSize)fail('INVALID_STATE');
        examined+=result.files.length;
        const children=[];
        for(const file of result.files){
          const current=traceStudentMeta(file.id);traceStudentPrivate(config,current);
          if(traceStudentIds(config).includes(file.id)||current.id!==file.id||current.trashed||current.parents.length!==1||current.parents[0]!==folder.id||traceLibraryFingerprint(traceLibrarySource(current,folder.id))!==traceLibraryFingerprint(traceLibrarySource(file,folder.id)))fail('INVALID_STATE');
          if(file.mimeType==='application/vnd.google-apps.folder'){
            if(folder.path.length>=8)fail('INVALID_STATE');
            if(job.queue.length+children.length>=500)fail('STORAGE_LIMIT');
            children.push({id:file.id,parentId:folder.id,token:'',path:folder.path.concat(file.name),pathIds:folder.pathIds.concat(file.id)});continue;
          }
          if(file.mimeType.startsWith('application/vnd.google-apps.'))continue;
          const source=traceLibrarySource(file,folder.id),sourceKey='student-source/'+file.id,prior=traceRead(config,sourceKey);
          const value=Object.assign({},source,{path:folder.path.slice(),pathIds:folder.pathIds.slice(),year:job.year,fingerprint:traceLibraryFingerprint(source),scanId:job.id,rootId:job.rootId,configHash:job.configHash,present:true});
          traceStudentSmall(value);changes.push({key:sourceKey,revision:prior.revision,value:value});job.done++;
        }
        postChecks.push(folder);
        if(result.nextPageToken){if(typeof result.nextPageToken!=='string'||result.nextPageToken===folder.token||result.nextPageToken.length>2000)fail('INVALID_STATE');folder.token=result.nextPageToken;}else job.queue.splice(folderIndex,1);
        for(let i=children.length-1;i>=0;i--)job.queue.push(children[i]);
      }
      }
      // All file I/O is over: freshly validate every processed folder before
      // publishing any source rows or advancing the durable stack.
      for(const folder of postChecks)traceStudentUnder(config,folder.id,folder.path,folder.pathIds);
      if(!job.queue.length)job.stage='mark';
    }else if(job.stage==='mark'){
      const sheet=traceSheet(config,'_trace_student_sources'),last=sheet.getLastRow(),count=Math.min(20,Math.max(0,last-job.markRow+1));
      const cells=count?sheet.getRange(job.markRow,1,count,3).getValues():[];
      for(const cell of cells){if(!String(cell[0]).startsWith('student-source/'))continue;const value=traceDecode(config,cell[2]);
        if(value?.rootId===job.rootId&&value.scanId!==job.id&&value.present){value.present=false;changes.push({key:cell[0],revision:Number(cell[1]),value:value});}
      }
      job.markRow+=count;
      if(job.markRow>last){job.status='complete';job.queue=[];changes.push({key:state.key,revision:state.revision,value:{scanId:job.id,rootId:job.rootId,status:job.status}});}
    }else fail('INVALID_STATE');
  }else fail('INVALID_STATE');
  traceStudentSmall(job);changes.push({key:key,revision:row.revision,value:job});
  traceCommit(config,{id:'student-'+(input.action==='scan-cancel'?'cancel-':'step-')+job.id+'-'+row.revision,changes:changes});
  return traceStudentPublic(job);
}
function traceStudentList(config,input){
  const cursor=input.cursor===undefined?2:input.cursor;if(!Number.isSafeInteger(cursor)||cursor<2)fail('INVALID_STATE');
  if(config.studentSourceFolderId!==undefined)traceStudentRoot(config);
  const sheet=traceSheet(config,'_trace_student_sources'),last=sheet.getLastRow(),rows=[];let next=cursor,examined=0;
  while(next<=last&&rows.length<25&&examined<500){
    const count=Math.min(25,last-next+1,500-examined),cells=sheet.getRange(next,1,count,3).getValues();
    for(const cell of cells){next++;examined++;if(!String(cell[0]).startsWith('student-source/'))continue;
      const value=traceDecode(config,cell[2]);if(value?.rootId===config.studentSourceFolderId&&value.configHash===traceStudentConfig(config))rows.push(Object.assign({},value,{revision:Number(cell[1])}));
      if(rows.length===25)break;
    }
  }
  return{rows:rows,nextCursor:next<=last?next:null};
}
function traceStudentLive(config,source,fingerprint){
  traceStudentRoot(config);
  const live=traceStudentMeta(source.id);
  if(live.trashed||traceLibraryFingerprint(traceLibrarySource(live,source.parentId))!==fingerprint)fail('CONFLICT');
  traceStudentUnder(config,source.id,source.path.concat(source.name),source.pathIds.concat(source.id));
  if(live.parents.length!==1||live.parents[0]!==source.parentId)fail('CONFLICT');
  return live;
}
function traceStudentCopyBoundary(config,file){
  traceWithin(config,config.recordsFolderId,config.folderId);
  const live=traceStudentMeta(file.getId());traceStudentPrivate(config,live);
  if(live.trashed||live.parents.length!==1||live.parents[0]!==config.recordsFolderId)fail('INVALID_STATE');
  if(live.mimeType!=='application/pdf')fail('INVALID_STATE');
}
function traceStudentCopyFile(config,file,sha,size){
  traceStudentCopyBoundary(config,file);
  const bytes=file.getBlob().getBytes();if(bytes.length!==size||traceHashBytes(bytes)!==sha)fail('HASH_MISMATCH');
  traceStudentCopyBoundary(config,file);
}
function traceStudentCopy(config,input){
  if(typeof input.sourceId!=='string'||!/^[A-Za-z0-9_-]{1,100}$/.test(input.sourceId)||typeof input.fingerprint!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(input.fingerprint))fail('INVALID_STATE');
  const row=traceRead(config,'student-source/'+input.sourceId),source=row.value;
  if(!source||!source.present||source.rootId!==config.studentSourceFolderId||source.configHash!==traceStudentConfig(config)||source.fingerprint!==input.fingerprint)fail('CONFLICT');
  if(!Array.isArray(source.path)||!Array.isArray(source.pathIds)||source.path.length!==source.pathIds.length||source.path.length>8||source.path.some(p=>typeof p!=='string')||source.pathIds.some(p=>typeof p!=='string'||!p))fail('CONFLICT');
  const configHash=traceStudentConfig(config),live=traceStudentLive(config,source,input.fingerprint);
  if(!/\.pdf$/i.test(source.name)||live.mimeType!=='application/pdf')fail('INVALID_STATE');
  if(live.capabilities?.canCopy===false)fail('INVALID_STATE');
  if(source.bytes>20*1024*1024)fail('STORAGE_LIMIT');
  traceWithin(config,config.recordsFolderId,config.folderId);
  const file=DriveApp.getFileById(source.id),bytes=file.getBlob().getBytes();
  if(bytes.length>20*1024*1024)fail('STORAGE_LIMIT');
  if(bytes.length<5||String.fromCharCode(...bytes.slice(0,5))!=='%PDF-')fail('INVALID_STATE');
  if(bytes.length!==source.bytes)fail('CONFLICT');
  const sha=traceHashBytes(bytes),id=traceHashText('student-copy/'+source.id+'/'+input.fingerprint),old=traceRead(config,id,'_trace_blobs');
  const folder=DriveApp.getFolderById(config.recordsFolderId),found=folder.getFilesByName('trace-original-'+id);let copy=found.hasNext()?found.next():null;
  if(found.hasNext())fail('INVALID_STATE');
  if(old.value){
    if(old.value.sha256!==sha||old.value.size!==bytes.length)fail('HASH_MISMATCH');
    const stored=traceBlob(config,id).file;if(!copy||stored.getId()!==copy.getId())fail('INVALID_STATE');copy=stored;
  }else if(!copy)copy=file.makeCopy('trace-original-'+id,folder);
  traceStudentCopyFile(config,copy,sha,bytes.length);
  // Recheck authorization and storage after file I/O, including cached copies.
  const auth=traceLibraryActor(config,input,true);if(auth.directory.value.maintenance)fail('CONFLICT');
  traceStudentLive(config,source,input.fingerprint);
  if(configHash!==traceStudentConfig(config))fail('CONFLICT');
  if(!old.value)traceWriteBlobRow(config,id,{driveId:copy.getId(),sha256:sha,size:bytes.length});
  return{id:id,sha256:sha,bytes:bytes.length};
}
function traceStudentFiles(config,input){
  if(!input||typeof input.action!=='string')fail('INVALID_STATE');
  const auth=traceLibraryActor(config,input,true);
  if(['scan-start','scan-step','copy'].includes(input.action)&&auth.directory.value.maintenance)fail('CONFLICT');
  if(input.action==='capabilities'){try{traceStudentRoot(config);return{available:true};}catch(error){if(['INVALID_STATE','MISSING_FILE','PRIVATE_STORAGE_REQUIRED','NOT_CONFIGURED'].includes(error.message))return{available:false};throw error;}}
  if(input.action==='list')return traceStudentList(config,input);
  if(input.action==='copy')return traceStudentCopy(config,input);
  if(!['scan-start','scan-step','scan-status','scan-cancel'].includes(input.action))fail('INVALID_STATE');
  if(!/^[A-Za-z0-9_-]{8,150}$/.test(input.id))fail('INVALID_STATE');
  return traceStudentScan(config,input);
}
