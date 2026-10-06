// Add this file to the same bound Apps Script project as Code.gs.
// setupTraceSchool is explicit; installing code never migrates existing data.
// Handles live only inside a get/getMany/commit request. Values and access
// decisions are always read and checked again; nested requests restore scope.
let TRACE_REQUEST_SCOPE = null;
function setupTraceSchool() {
  const config = JSON.parse(PropertiesService.getScriptProperties().getProperty('TRACE_CONFIG') || 'null');
  if (!config) fail('NOT_CONFIGURED');
  assertPrivateStorage(config);
  const book = SpreadsheetApp.openById(config.spreadsheetId);
  traceInitTables(book);
  return '학교 저장 계층 준비 완료. 기존 자료는 변경하지 않았습니다.';
}
function traceInitTables(book){
  traceTables().forEach(name => {
    if (!book.getSheetByName(name)) {
      const sheet = book.insertSheet(name);
      if (sheet.getMaxColumns() > 3) sheet.deleteColumns(4, sheet.getMaxColumns()-3);
      sheet.getRange(1,1,1,3).setValues([['key','revision','value']]);
    }
  });
}
function traceTables(){const list=['_trace_documents','_trace_accounts','_trace_blobs','_trace_jobs','_trace_library','_trace_library_versions','_trace_student_sources'];for(let i=0;i<16;i++){list.push('_trace_records_'+i,'_trace_ephemeral_'+i,'_trace_requests_'+i);}return list;}
function traceBucket(key){return (key.split('/')[1]||key).charCodeAt(0)%16;}
function traceTable(key){if(key.indexOf('student-source/')===0)return '_trace_student_sources';if(key.indexOf('student-scan/')===0||key==='student-files-state')return '_trace_jobs';if(key.indexOf('library-version/')===0||key.indexOf('library-blob/')===0)return '_trace_library_versions';if(key.indexOf('library/')===0)return '_trace_library';if(key.indexOf('library-scan/')===0||key.indexOf('library-op/')===0||key==='library-state')return '_trace_jobs';if(key.indexOf('backup/')===0)return '_trace_jobs';if(/^(account|subject)\//.test(key)||key==='security'||key==='bootstrap-result')return '_trace_accounts';if(/^(pending|session|rate|secure-result)\//.test(key))return '_trace_ephemeral_'+traceBucket(key);if(/^(student|archive|entry|history|audit)\//.test(key))return '_trace_records_'+traceBucket(key);return '_trace_documents';}
function traceLedger(id){return '_trace_requests_'+traceBucket(id);}
function traceSheet(config,name) {
  const scope=TRACE_REQUEST_SCOPE,id=config.spreadsheetId,cacheKey=id+'|'+name;
  if(scope&&scope.sheets[cacheKey])return scope.sheets[cacheKey];
  let book=scope&&scope.books[id];
  if(!book){book=SpreadsheetApp.openById(id);if(scope)scope.books[id]=book;}
  const s=book.getSheetByName(name);
  if(!s)fail('NOT_CONFIGURED');
  if(scope)scope.sheets[cacheKey]=s;
  return s;
}
function traceLocation(config,name,key) {
  if(typeof key!=='string'||!key||key.length>200||!/^[a-zA-Z0-9_\/-]+$/.test(key))fail('INVALID_STATE');
  const s=traceSheet(config,name),last=s.getLastRow();
  const hit=last>1?s.getRange(2,1,last-1,1).createTextFinder(key).matchEntireCell(true).matchCase(true).findNext():null;
  return {sheet:s,row:hit?hit.getRow():0};
}
function traceDecode(config,value) {
  if(typeof value!=='string')fail('INVALID_STATE');
  if(value.indexOf('@blob:')===0) {
    traceWithin(config,config.resultsFolderId,config.folderId);
    const f=checkedResultFile(config,value.slice(6));traceWithin(config,f.getId(),config.resultsFolderId);
    return JSON.parse(f.getBlob().getDataAsString('UTF-8'));
  }
  return JSON.parse(value);
}
function traceRead(config,key,name) {
  return traceReadAt(config,key,name).data;
}
function traceReadAt(config,key,name) {
  const loc=traceLocation(config,name||traceTable(key),key);
  if(!loc.row)return {data:{key:key,revision:0,value:null},location:loc};
  const row=loc.sheet.getRange(loc.row,1,1,3).getValues()[0];
  return {data:{key:key,revision:Number(row[1]),value:traceDecode(config,row[2])},location:loc};
}
function traceEncode(config,value) {
  const text=JSON.stringify(value);
  if(text.length>1024*1024)fail('STORAGE_LIMIT');
  if(text.length<=30000)return text;
  // Immutable payloads keep independent student records out of all-school reads.
  traceWithin(config,config.resultsFolderId,config.folderId);
  const f=DriveApp.getFolderById(config.resultsFolderId).createFile(Utilities.newBlob(text,'application/json','trace-document-'+Utilities.getUuid()+'.json'));
  traceWithin(config,f.getId(),config.resultsFolderId);
  return '@blob:'+f.getId();
}
function traceHex(bytes) {return Utilities.base64Encode(bytes).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');}
function traceHashBytes(bytes){return traceHex(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,bytes));}
function traceHashText(text){return traceHex(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,text,Utilities.Charset.UTF_8));}
function traceWriteCells(sheet,row,key,revision,value) {
  return {updateCells:{start:{sheetId:sheet.getSheetId(),rowIndex:row-1,columnIndex:0},rows:[{values:[key,revision,value].map(v=>({userEnteredValue:typeof v==='number'?{numberValue:v}:{stringValue:v}}))}],fields:'userEnteredValue'}};
}
function traceCommit(config,data) {
  if(!data||typeof data.id!=='string'||!/^[a-zA-Z0-9_-]{8,180}$/.test(data.id)||!Array.isArray(data.changes)||!data.changes.length||data.changes.length>100)fail('INVALID_STATE');
  const requestHash=traceHashText(JSON.stringify(data.changes));
  const validated=TRACE_REQUEST_SCOPE&&TRACE_REQUEST_SCOPE.writerLocked?{}:null;
  function read(key,name){
    const table=name||traceTable(key),result=traceReadAt(config,key,table);
    if(validated)validated[table+'|'+key]=result.location;
    return result.data;
  }
  const old=read(data.id,traceLedger(data.id));
  if(old.value){if(old.value.hash!==requestHash)fail('INVALID_STATE');return {committed:true};}
  const keys={};
  data.changes.forEach(c=>{
    if(keys[c.key]||!Number.isSafeInteger(c.revision)||c.revision<0)fail('INVALID_STATE');keys[c.key]=true;
    if(Object.prototype.hasOwnProperty.call(c,'restoreRevision')&&(c.revision!==0||!Object.prototype.hasOwnProperty.call(c,'value')||!Number.isSafeInteger(c.restoreRevision)||c.restoreRevision<1||c.restoreRevision>=Number.MAX_SAFE_INTEGER))fail('INVALID_STATE');
    if(Object.prototype.hasOwnProperty.call(c,'value')&&(c.value===undefined||c.revision===Number.MAX_SAFE_INTEGER))fail('INVALID_STATE');
    const current=read(c.key);
    if(current.revision!==c.revision)fail('CONFLICT');
  });
  const requests=[],nextRows={},plannedMaxRows={};
  function put(name,key,revision,value) {
    const l=(validated&&validated[name+'|'+key])||traceLocation(config,name,key),sid=l.sheet.getSheetId();
    if(!nextRows[sid])nextRows[sid]=l.sheet.getLastRow()+1;
    const row=l.row||nextRows[sid]++;
    const max=plannedMaxRows[sid]||l.sheet.getMaxRows();
    if(row>max){requests.push({appendDimension:{sheetId:sid,dimension:'ROWS',length:row-max}});plannedMaxRows[sid]=row;}
    requests.push(traceWriteCells(l.sheet,row,key,revision,traceEncode(config,value)));
  }
  data.changes.forEach(c=>{if(Object.prototype.hasOwnProperty.call(c,'value'))put(traceTable(c.key),c.key,c.restoreRevision===undefined?c.revision+1:c.restoreRevision,c.value);});
  put(traceLedger(data.id),data.id,1,{hash:requestHash,at:Date.now()});
  // All checks run under the writer lock and all cells + durable request result
  // are changed by ONE atomic Sheets batch. Drive overflow files are immutable.
  sheetsApi(config,':batchUpdate','post',{requests:requests});
  return {committed:true};
}
function traceBlob(config,id) {
  traceWithin(config,config.recordsFolderId,config.folderId);
  if(!/^[a-zA-Z0-9_-]{8,80}$/.test(id))fail('INVALID_STATE');
  const row=traceRead(config,id,'_trace_blobs');if(!row.value)fail('MISSING_FILE');
  const file=DriveApp.getFileById(row.value.driveId),parents=file.getParents();let inside=false;
  while(parents.hasNext())if(parents.next().getId()===config.recordsFolderId)inside=true;
  if(!inside)fail('INVALID_STATE');
  traceBackupPrivate(file.getId());if(file.isTrashed())fail('MISSING_FILE');
  return {row:row,file:file};
}
function traceDispatch(config,op,data) {
  if(op==='trace.studentFiles'){if(typeof traceStudentFiles!=='function')fail('UNKNOWN_OPERATION');return traceStudentFiles(config,data);}
  if(op==='trace.library')return traceLibrary(config,data);
  if(op==='trace.backup')return traceBackup(config,data);
  if(op==='trace.restoreAuth')return traceRestoreAuth(config,data);
  if(op==='trace.export')return traceExport(config,data);
  if(op==='trace.recovery'){
    const a=traceRead(config,'account/'+data.actorId).value,d=traceRead(config,'directory');
    if(!a||!a.active||a.role!=='admin'||a.credentialVersion!==data.version||!d.value.maintenance||(data.directoryRevision!==undefined&&data.directoryRevision!==d.revision))fail('CONFLICT');
    if(!Number.isSafeInteger(data.cursor)||data.cursor<2)fail('INVALID_STATE');
    const sheet=traceSheet(config,'_trace_accounts'),last=sheet.getLastRow(),count=Math.min(100,Math.max(0,last-data.cursor+1));
    const cells=count?sheet.getRange(data.cursor,1,count,3).getValues():[];
    const rows=cells.filter(r=>r[0]==='security'||r[0].indexOf('account/')===0).map(r=>({key:r[0],revision:Number(r[1]),value:traceDecode(config,r[2])}));
    return{rows:rows,nextCursor:data.cursor+count>last?null:data.cursor+count,directoryRevision:d.revision,directoryDigest:traceDirectoryDigest(d.value)};
  }
  if(op==='trace.get')return traceRead(config,data.key);
  if(op==='trace.getMany'){
    if(!Array.isArray(data.keys)||data.keys.length>100)fail('INVALID_STATE');
    return data.keys.map(k=>traceRead(config,k));
  }
  if(op==='trace.commit')return traceCommit(config,data);
  if(op==='trace.putBlob') {
    traceWithin(config,config.recordsFolderId,config.folderId);
    if(!/^[a-zA-Z0-9_-]{8,80}$/.test(data.id)||typeof data.base64!=='string'||data.base64.length>28*1024*1024)fail('INVALID_STATE');
    const bytes=Utilities.base64Decode(data.base64),sha=traceHashBytes(bytes);
    if(bytes.length>20*1024*1024||sha!==data.sha256)fail('HASH_MISMATCH');
    const old=traceRead(config,data.id,'_trace_blobs');
    if(old.value){if(old.value.sha256!==sha)fail('INVALID_STATE');const existing=traceBlob(config,data.id).file.getBlob().getBytes();if(existing.length!==bytes.length||traceHashBytes(existing)!==sha)fail('HASH_MISMATCH');return{id:data.id,sha256:sha};}
    // Stable logical names recover a copy even if the index write response is lost.
    const folder=DriveApp.getFolderById(config.recordsFolderId),found=folder.getFilesByName('trace-original-'+data.id);
    const file=found.hasNext()?found.next():folder.createFile(Utilities.newBlob(bytes,'application/pdf','trace-original-'+data.id));
    traceWithin(config,file.getId(),config.recordsFolderId);
    if(traceHashBytes(file.getBlob().getBytes())!==sha)fail('HASH_MISMATCH');
    traceWriteBlobRow(config,data.id,{driveId:file.getId(),sha256:sha,size:bytes.length});
    return{id:data.id,sha256:sha};
  }
  if(op==='trace.getBlob'){const b=traceBlob(config,data.id),bytes=b.file.getBlob().getBytes();if(traceHashBytes(bytes)!==b.row.value.sha256)fail('HASH_MISMATCH');return{base64:Utilities.base64Encode(bytes),sha256:b.row.value.sha256};}
  fail('UNKNOWN_OPERATION');
}
function traceDirectoryDigest(d){return traceHashText(JSON.stringify({schoolId:d.schoolId,members:d.members,students:d.students,groups:d.groups}));}
function traceWriteBlobRow(config,id,value){
  const loc=traceLocation(config,'_trace_blobs',id),row=loc.row||loc.sheet.getLastRow()+1;
  sheetsApi(config,':batchUpdate','post',{requests:[...(row>loc.sheet.getMaxRows()?[{appendDimension:{sheetId:loc.sheet.getSheetId(),dimension:'ROWS',length:row-loc.sheet.getMaxRows()}}]:[]),traceWriteCells(loc.sheet,row,id,1,JSON.stringify(value))]});
}
function tracePost(config,request) {
  const previousScope=TRACE_REQUEST_SCOPE;
  TRACE_REQUEST_SCOPE=['trace.get','trace.getMany','trace.commit'].includes(request.operation)?{books:{},sheets:{},writerLocked:false}:null;
  try {
  if(request.storageId!==config.spreadsheetId)fail('WRONG_SCHOOL');
  if(request.version!==2||!Number.isFinite(request.timestamp)||Math.abs(Date.now()-request.timestamp)>180000||!/^[a-f0-9-]{36}$/.test(request.nonce))fail('EXPIRED_REQUEST');
  if(Session.getEffectiveUser().getEmail().toLowerCase()!==config.ownerEmail.toLowerCase())fail('PRIVATE_STORAGE_REQUIRED');
  traceWithin(config,config.spreadsheetId,config.folderId);
  const writes=['trace.commit','trace.putBlob','trace.backup','trace.restoreAuth'];
  if(request.operation==='trace.library'&&!['list','detail','file'].includes(request.data?.action))writes.push('trace.library');
  if(request.operation==='trace.studentFiles'&&['scan-start','scan-step','scan-cancel','copy','finalize'].includes(request.data?.action))writes.push('trace.studentFiles');
  if(writes.indexOf(request.operation)>=0) {
    const lock=LockService.getScriptLock();
    try{lock.waitLock(20000);if(TRACE_REQUEST_SCOPE)TRACE_REQUEST_SCOPE.writerLocked=true;return traceDispatch(config,request.operation,request.data||{});}
    finally{if(lock.hasLock())lock.releaseLock();}
  }
  return traceDispatch(config,request.operation,request.data||{});
  } finally {TRACE_REQUEST_SCOPE=previousScope;}
}
