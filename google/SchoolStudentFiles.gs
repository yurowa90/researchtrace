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
function traceStudentActiveScan(config){
  const state=traceRead(config,'student-files-state').value;
  if(!state)return null;
  if(typeof state!=='object'||Array.isArray(state)||!['running','complete','cancelled'].includes(state.status))fail('INVALID_STATE');
  if(state.status!=='running')return null;
  if(typeof state.scanId!=='string'||!/^[A-Za-z0-9_-]{8,150}$/.test(state.scanId))fail('INVALID_STATE');
  const job=traceRead(config,'student-scan/'+state.scanId).value;
  if(!job||typeof job!=='object'||Array.isArray(job)||job.id!==state.scanId||job.status!=='running'||typeof job.rootId!=='string'||!/^[A-Za-z0-9_-]{20,100}$/.test(job.rootId)||job.rootId!==state.rootId||typeof job.configHash!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(job.configHash)||!Number.isSafeInteger(job.year)||job.year<2000||job.year>2100||!['scan','mark'].includes(job.stage)||!Number.isSafeInteger(job.done)||job.done<0)fail('INVALID_STATE');
  return Object.assign(traceStudentPublic(job),{canResume:job.rootId===config.studentSourceFolderId&&job.configHash===traceStudentConfig(config)});
}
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
  const limit=input.limit===undefined?25:input.limit;if(!Number.isSafeInteger(limit)||limit<1||limit>100)fail('INVALID_STATE');
  if(config.studentSourceFolderId!==undefined)traceStudentRoot(config);
  const sheet=traceSheet(config,'_trace_student_sources'),last=sheet.getLastRow(),rows=[];let next=cursor,examined=0;
  while(next<=last&&rows.length<limit&&examined<500){
    const count=Math.min(limit,last-next+1,500-examined),cells=sheet.getRange(next,1,count,3).getValues();
    for(const cell of cells){next++;examined++;if(!String(cell[0]).startsWith('student-source/'))continue;
      const value=traceDecode(config,cell[2]);if(value?.rootId===config.studentSourceFolderId&&value.configHash===traceStudentConfig(config))rows.push(Object.assign({},value,{revision:Number(cell[1])}));
      if(rows.length===limit)break;
    }
  }
  const state=traceRead(config,'student-files-state'),job=state.value?.scanId?traceRead(config,'student-scan/'+state.value.scanId).value:null;
  const snapshot=job&&job.rootId===config.studentSourceFolderId&&job.configHash===traceStudentConfig(config)?{stateRevision:state.revision,scanId:job.id,rootId:job.rootId,configHash:job.configHash,year:job.year,status:state.value.status===job.status?job.status:'invalid'}:null;
  return{rows:rows,nextCursor:next<=last?next:null,version:2,snapshot:snapshot};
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
function traceStudentBlobSize(value){
  const size=value.size??value.bytes;
  if(!Number.isSafeInteger(size)||size<5||size>20*1024*1024||value.size!==undefined&&value.bytes!==undefined&&value.size!==value.bytes)fail('HASH_MISMATCH');
  return size;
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
    if(old.value.sha256!==sha||traceStudentBlobSize(old.value)!==bytes.length)fail('HASH_MISMATCH');
    const stored=traceBlob(config,id).file;
    const restored=!copy&&old.value.size===undefined&&old.value.bytes===bytes.length&&stored.getName()==='original-'+id;
    if(!restored&&(!copy||stored.getId()!==copy.getId()))fail('INVALID_STATE');copy=stored;
  }else if(!copy)copy=file.makeCopy('trace-original-'+id,folder);
  traceStudentCopyFile(config,copy,sha,bytes.length);
  // Recheck authorization and storage after file I/O, including cached copies.
  const auth=traceLibraryActor(config,input,true);if(auth.directory.value.maintenance)fail('CONFLICT');
  traceStudentLive(config,source,input.fingerprint);
  if(configHash!==traceStudentConfig(config))fail('CONFLICT');
  if(!old.value)traceWriteBlobRow(config,id,{driveId:copy.getId(),sha256:sha,size:bytes.length});
  return{id:id,sha256:sha,bytes:bytes.length};
}
function traceStudentFinalize(config,input){
  if(!['import','detach'].includes(input.kind)||typeof input.requestId!=='string'||!/^[a-fA-F0-9]{8}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{12}$/.test(input.requestId)||!Array.isArray(input.guards)||!input.guards.length||input.guards.length>12||!Array.isArray(input.changes)||!input.changes.length||input.changes.length>6)fail('INVALID_STATE');
  if(typeof input.studentId!=='string'||!/^[A-Za-z0-9_-]{8,80}$/.test(input.studentId)||typeof input.fileId!=='string'||!/^[A-Za-z0-9_-]{8,80}$/.test(input.fileId))fail('INVALID_STATE');
  const auth=traceLibraryActor(config,input,true);if(auth.directory.value.maintenance)fail('CONFLICT');
  const directory=auth.directory.value,archive=traceRead(config,'archive-index'),students=directory.students.concat(archive.value||[]),student=students.find(s=>s.id===input.studentId);
  if(!student||input.kind==='import'&&student.status!=='active')fail('CONFLICT');
  const docKey=(student.status==='graduated'?'archive/':'student/')+student.id,auditKey='audit/student-file-requests/'+input.actorId+'/'+input.requestId,state=traceRead(config,'student-files-state');
  if(state.revision!==input.stateRevision)fail('CONFLICT');
  const required=['account/'+input.actorId,'directory','archive-index','student-files-state',auditKey,docKey],allowed=new Set(required),seen=new Set();
  if(input.sourceId){if(typeof input.sourceId!=='string'||!/^[A-Za-z0-9_-]{1,100}$/.test(input.sourceId))fail('INVALID_STATE');required.push('student-source/'+input.sourceId);allowed.add('student-source/'+input.sourceId);}
  // Detach may have a source guard without a source binding. It is a logical
  // operation and must not depend on the original Drive file still existing.
  for(const g of input.guards){
    if(!g||typeof g.key!=='string'||seen.has(g.key)||!Number.isSafeInteger(g.revision)||g.revision<0||!allowed.has(g.key)&&!/^student-source\/[A-Za-z0-9_-]{1,100}$/.test(g.key))fail('INVALID_STATE');
    seen.add(g.key);allowed.add(g.key);
  }
  if(required.some(k=>!seen.has(k)))fail('INVALID_STATE');
  const writable=new Set([docKey,'student-files-state',auditKey,...[...allowed].filter(k=>k.startsWith('student-source/'))]),changed=new Set();
  for(const c of input.changes){if(!c||!writable.has(c.key)||changed.has(c.key)||!seen.has(c.key)||!Object.prototype.hasOwnProperty.call(c,'value')||c.restoreRevision!==undefined)fail('INVALID_STATE');changed.add(c.key);}
  if(!changed.has(auditKey)||!changed.has('student-files-state'))fail('INVALID_STATE');
  const audit=input.changes.find(c=>c.key===auditKey).value;
  if(!audit||audit.actorId!==input.actorId||audit.action!==input.kind||audit.studentId!==input.studentId||audit.fileId!==input.fileId||typeof audit.digest!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(audit.digest)||audit.result?.saved!==true)fail('INVALID_STATE');
  const checkGuards=()=>{for(const g of input.guards)if(traceRead(config,g.key).revision!==g.revision)fail('CONFLICT');};
  checkGuards();
  if(input.kind==='import'){
    if(!input.sourceId||input.configHash!==traceStudentConfig(config)||state.value?.status!=='complete'||state.value.scanId!==input.scanId)fail('CONFLICT');
    const job=traceRead(config,'student-scan/'+input.scanId).value,source=traceRead(config,'student-source/'+input.sourceId).value;
    if(!job||job.status!=='complete'||!source||!source.present||source.scanId!==job.id||source.configHash!==input.configHash||source.rootId!==config.studentSourceFolderId||source.fingerprint!==input.fingerprint||source.year!==job.year||student.year!==job.year)fail('CONFLICT');
    traceStudentBound(config,job);
    if(!Array.isArray(source.path)||!Array.isArray(source.pathIds)||source.path.length!==source.pathIds.length)fail('CONFLICT');
    traceStudentLive(config,source,input.fingerprint);
    const nextDoc=input.changes.find(c=>c.key===docKey)?.value||traceRead(config,docKey).value,file=nextDoc?.files?.find(f=>f.id===input.fileId),blobId=traceHashText('student-copy/'+source.id+'/'+source.fingerprint);
    if(!file||file.blobId!==blobId||file.source?.kind!=='drive'||file.source.fileId!==source.id||file.source.fingerprint!==source.fingerprint||file.year!==job.year||file.contentType!=='application/pdf'||!Number.isSafeInteger(file.bytes)||file.bytes<5||file.bytes>20*1024*1024)fail('INVALID_STATE');
    const blob=traceBlob(config,blobId);
    if(blob.row.value.sha256!==file.sha256||traceStudentBlobSize(blob.row.value)!==file.bytes)fail('HASH_MISMATCH');
    traceStudentCopyFile(config,blob.file,file.sha256,file.bytes);
    traceStudentLive(config,source,input.fingerprint);
  }
  const fresh=traceLibraryActor(config,input,true);if(fresh.directory.value.maintenance)fail('CONFLICT');checkGuards();
  // Only the current server-generated changes reach the generic atomic batch.
  traceCommit(config,{id:input.actorId+'_'+input.requestId,changes:input.changes.concat(input.guards.filter(g=>!changed.has(g.key)))});
  return audit.result;
}
function traceStudentFiles(config,input){
  if(!input||typeof input.action!=='string')fail('INVALID_STATE');
  const auth=traceLibraryActor(config,input,true);
  if(['scan-start','scan-step','copy','finalize'].includes(input.action)&&auth.directory.value.maintenance)fail('CONFLICT');
  if(input.action==='capabilities'){
    // Read durable work before the root availability catch: corrupt job metadata
    // must fail closed, while a changed/removed source still permits cancellation.
    const activeScan=traceStudentActiveScan(config);let result;
    try{traceStudentRoot(config);result=typeof traceStudentFinalize==='function'?{available:true,version:2}:{available:false};}
    catch(error){if(['INVALID_STATE','MISSING_FILE','PRIVATE_STORAGE_REQUIRED','NOT_CONFIGURED'].includes(error.message))result={available:false};else throw error;}
    if(activeScan){if(!result.available)activeScan.canResume=false;result.activeScan=activeScan;}
    return result;
  }
  if(input.action==='list')return traceStudentList(config,input);
  if(input.action==='copy')return traceStudentCopy(config,input);
  if(input.action==='finalize')return traceStudentFinalize(config,input);
  if(!['scan-start','scan-step','scan-status','scan-cancel'].includes(input.action))fail('INVALID_STATE');
  if(!/^[A-Za-z0-9_-]{8,150}$/.test(input.id))fail('INVALID_STATE');
  return traceStudentScan(config,input);
}
