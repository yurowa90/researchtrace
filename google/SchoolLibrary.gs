// School reference library. All source files remain inside the configured TRACE
// references tree. Published versions are immutable copies, never public links.
function traceLibraryActor(config,input,admin) {
  const row=traceRead(config,'account/'+input.actorId),a=row.value,d=traceRead(config,'directory');
  if(!a||!a.active||a.credentialVersion!==input.version||!d.value)fail('FORBIDDEN');
  if(a.role==='student'&&!d.value.students.some(s=>s.id===a.studentId&&s.accountId===a.id&&s.status==='active'))fail('FORBIDDEN');
  if(admin&&a.role!=='admin')fail('FORBIDDEN');
  let role=a.role;
  if(input.perspective){if(role!=='admin'||admin)fail('FORBIDDEN');if(input.perspective==='student')role='student';else{
    const id=input.perspective.replace(/^teacher:/,''),t=traceRead(config,'account/'+id).value;
    if(!input.perspective.startsWith('teacher:')||!t?.active||t.role!=='teacher')fail('FORBIDDEN');role='teacher';
  }}
  return{account:a,role:role,directory:d};
}
function traceLibraryAllowed(role,item,version) {
  return !!item&&!!version&&(role==='admin'||item.published&&
    (role!=='student'||item.audience==='school'&&version.audience==='school'));
}
function traceWithin(config,id,ancestor) {
  let current=id;const seen=new Set();
  for(let i=0;i<24;i++){
    if(seen.has(current))break;seen.add(current);
    const file=DriveApp.getFileById(current);traceBackupPrivate(current);
    if(file.isTrashed())fail('INVALID_STATE');
    if(current===ancestor)return;
    const parents=file.getParents();if(!parents.hasNext())break;
    current=parents.next().getId();if(parents.hasNext())fail('INVALID_STATE');
  }
  fail('INVALID_STATE');
}
function traceLibraryUnder(config,id) {
  traceWithin(config,config.referencesFolderId,config.folderId);
  traceWithin(config,id,config.referencesFolderId);
}
function traceLibraryDrive(path) {
  const response=UrlFetchApp.fetch('https://www.googleapis.com/drive/v3/files'+path,{
    method:'get',headers:{Authorization:'Bearer '+ScriptApp.getOAuthToken()},muteHttpExceptions:true});
  if(response.getResponseCode()!==200)fail('GOOGLE_ERROR');
  return JSON.parse(response.getContentText());
}
function traceLibraryFields(){return 'id,name,mimeType,size,version,modifiedTime,parents,trashed';}
function traceLibrarySource(file,parent) {
  return{id:file.id,name:file.name,mimeType:file.mimeType,bytes:Number(file.size||0),
    version:String(file.version||''),modifiedAt:file.modifiedTime||'',parentId:parent};
}
function traceLibraryFingerprint(source){return traceHashText(JSON.stringify(source));}
function traceLibrarySupported(source) {
  return /\.(pdf|hwp|hwpx|docx|pptx|xlsx)$/i.test(source.name)&&
    source.mimeType!=='application/vnd.google-apps.shortcut'&&
    !source.mimeType.startsWith('application/vnd.google-apps.')&&source.bytes>0&&source.bytes<=20*1024*1024;
}
function traceLibrarySummary(item,version,admin) {
  const result={id:item.id,revision:item.revision,number:version?.number||0,published:item.published,
    audience:item.audience,title:version?.title||item.source?.name||'',university:version?.university||'',
    category:version?.category||'',admissionYear:version?.admissionYear||null,sourceUrl:version?.sourceUrl||'',
    checkedAt:version?.checkedAt||'',notes:version?.notes||'',publishedAt:version?.publishedAt||'',
    file:version?.file?{name:version.file.name,bytes:version.file.bytes}:undefined};
  if(admin){result.source=item.source;result.present=item.present;result.supported=item.source?traceLibrarySupported(item.source):true;
    result.fingerprint=item.fingerprint;result.changed=!!version&&item.fingerprint!==version.sourceFingerprint;}
  return result;
}
function traceLibraryList(config,input) {
  const auth=traceLibraryActor(config,input,false),admin=auth.role==='admin',sheet=traceSheet(config,'_trace_library');
  const cursor=input.cursor||2;if(!Number.isSafeInteger(cursor)||cursor<2)fail('INVALID_STATE');
  const last=sheet.getLastRow(),rows=[],query=String(input.query||'').toLowerCase();
  let next=cursor,examined=0;
  while(next<=last&&rows.length<25&&examined<500){
    const count=Math.min(50,last-next+1),cells=sheet.getRange(next,1,count,3).getValues();
    for(const cell of cells){next++;examined++;if(!cell[0].startsWith('library/'))continue;
      const item=traceDecode(config,cell[2]);if(!item)continue;item.revision=Number(cell[1]);
      // Reject metadata-denied entries before opening their immutable versions.
      if(!admin&&(!item.published||(auth.role==='student'&&item.audience!=='school')))continue;
      const version=item.latest?traceRead(config,'library-version/'+item.id+'/'+item.latest).value:null;
      if(!admin&&!traceLibraryAllowed(auth.role,item,version))continue;
      const summary=traceLibrarySummary(item,version,admin);
      if(input.year&&summary.admissionYear!==input.year)continue;
      if(input.category&&summary.category!==input.category)continue;
      if(input.state==='pending'&&!(admin&&(!item.published||summary.changed||!item.present)))continue;
      if(query&&![summary.title,summary.university,summary.category].join(' ').toLowerCase().includes(query))continue;
      rows.push(summary);if(rows.length===25||examined===500)break;
    }
  }
  const state=admin?traceRead(config,'library-state').value:null;
  return{items:rows,nextCursor:next<=last?next:null,scan:state?{id:state.scanId,status:state.status,completedAt:state.completedAt}:null};
}
function traceLibraryScan(config,input,auth) {
  const state=traceRead(config,'library-state');
  if(input.action==='scan-start'){
    const key='library-scan/'+input.id,prior=traceRead(config,key);if(prior.value)return prior.value;
    if(state.value?.status==='running')fail('CONFLICT');
    traceLibraryUnder(config,config.referencesFolderId);
    const copies=traceBackupFolder(DriveApp.getFolderById(config.referencesFolderId),'_TRACE 게시본');
    const job={id:input.id,status:'running',stage:'scan',queue:[{id:config.referencesFolderId,token:''}],done:0,markRow:2,copiesId:copies.getId()};
    traceCommit(config,{id:'library-start-'+input.id,changes:[{key:state.key,revision:state.revision,value:{scanId:input.id,status:'running'}},{key:key,revision:0,value:job}]});return job;
  }
  const row=traceRead(config,'library-scan/'+input.id),job=row.value;
  if(!job)fail('MISSING_FILE');if(input.action==='scan-status'||job.status!=='running')return job;
  if(input.action==='scan-cancel'){job.status='cancelled';state.value.status='cancelled';}
  else if(input.action==='scan-step'){
    if(state.value?.scanId!==job.id)fail('CONFLICT');
    const changes=[];
    if(job.stage==='scan'){
      const folder=job.queue[0];if(!folder){job.stage='mark';}
      else{
        traceLibraryUnder(config,folder.id);
        const q="'"+folder.id+"' in parents and trashed = false";
        const result=traceLibraryDrive('?q='+encodeURIComponent(q)+'&pageSize=20&fields='+encodeURIComponent('nextPageToken,files('+traceLibraryFields()+')')+(folder.token?'&pageToken='+encodeURIComponent(folder.token):''));
        for(const file of result.files||[]){
          if(file.id===job.copiesId)continue;
          traceInside(file.id,folder.id);traceLibraryUnder(config,file.id);
          if(file.mimeType==='application/vnd.google-apps.folder'){if(job.queue.length>=500)fail('STORAGE_LIMIT');job.queue.push({id:file.id,token:''});continue;}
          if(file.mimeType==='application/vnd.google-apps.shortcut')continue;
          const key='library/'+file.id,item=traceRead(config,key),source=traceLibrarySource(file,folder.id);
          const value=item.value||{id:file.id,latest:0,published:false,audience:'school'};
          value.source=source;value.present=true;value.fingerprint=traceLibraryFingerprint(source);value.scanId=job.id;
          changes.push({key:key,revision:item.revision,value:value});job.done++;
        }
        if(result.nextPageToken)folder.token=result.nextPageToken;else job.queue.shift();
        if(!job.queue.length)job.stage='mark';
      }
    }else{
      const sheet=traceSheet(config,'_trace_library'),last=sheet.getLastRow(),count=Math.min(40,Math.max(0,last-job.markRow+1));
      const cells=count?sheet.getRange(job.markRow,1,count,3).getValues():[];
      cells.forEach(cell=>{if(!cell[0].startsWith('library/'))return;const item=traceDecode(config,cell[2]);if(item?.source&&item.scanId!==job.id&&item.present){item.present=false;changes.push({key:cell[0],revision:Number(cell[1]),value:item});}});
      job.markRow+=count;
      if(job.markRow>last){job.status='complete';state.value={scanId:job.id,status:'complete',completedAt:new Date().toISOString()};}
    }
    changes.push({key:row.key,revision:row.revision,value:job});
    if(job.status==='complete')changes.push({key:state.key,revision:state.revision,value:state.value});
    traceCommit(config,{id:'library-step-'+job.id+'-'+row.revision,changes:changes});return job;
  }else fail('INVALID_STATE');
  traceCommit(config,{id:'library-cancel-'+job.id,changes:[{key:row.key,revision:row.revision,value:job},{key:state.key,revision:state.revision,value:state.value}]});return job;
}
function traceLibraryMetadata(input) {
  const result={};
  for(const [key,max] of [['title',200],['university',120],['category',50],['sourceUrl',2000],['checkedAt',10],['notes',4000]]){
    if(typeof input[key]!=='string'||input[key].length>max)fail('INVALID_STATE');result[key]=input[key].trim();
  }
  if(!result.title||!result.university||!result.category||!/^https:\/\/[^\s]+$/.test(result.sourceUrl)||!/^\d{4}-\d{2}-\d{2}$/.test(result.checkedAt))fail('INVALID_STATE');
  if(!Number.isSafeInteger(input.admissionYear)||input.admissionYear<2000||input.admissionYear>2100||!['school','teachers'].includes(input.audience))fail('INVALID_STATE');
  result.admissionYear=input.admissionYear;result.audience=input.audience;return result;
}
function traceLibraryPublish(config,input,auth) {
  const item=traceRead(config,'library/'+input.id),receipt=traceRead(config,'library-op/'+auth.account.id+'_'+input.requestId);
  const digest=traceHashText(JSON.stringify(input));
  if(receipt.value){if(receipt.value.digest!==digest||item.value?.publicationRevision!==receipt.value.publicationRevision)fail('CONFLICT');return receipt.value.result;}
  if(item.revision!==input.revision)fail('CONFLICT');
  const value=item.value;if(!value)fail('MISSING_FILE');
  if(input.action==='withdraw'){
    value.publicationRevision=(value.publicationRevision||0)+1;value.published=false;
    const result={saved:true};traceCommit(config,{id:'library-publish-'+input.requestId,changes:[
      {key:item.key,revision:item.revision,value:value},{key:receipt.key,revision:receipt.revision,value:{digest:digest,publicationRevision:value.publicationRevision,result:result}}]});return result;
  }
  const meta=traceLibraryMetadata(input),source=value.source;
  if(!source||!value.present||!traceLibrarySupported(source)||value.fingerprint!==input.fingerprint)fail('CONFLICT');
  traceLibraryUnder(config,source.id);
  const live=traceLibraryDrive('/'+encodeURIComponent(source.id)+'?fields='+encodeURIComponent(traceLibraryFields()));
  if(live.trashed||!live.parents?.includes(source.parentId)||traceLibraryFingerprint(traceLibrarySource(live,source.parentId))!==input.fingerprint)fail('CONFLICT');
  const sourceFile=DriveApp.getFileById(source.id),sourceBytes=sourceFile.getBlob().getBytes();
  if(sourceBytes.length!==source.bytes)fail('CONFLICT');
  const sha=traceHashBytes(sourceBytes),blobId=traceHashText('library/'+input.id+'/'+input.requestId),copies=traceBackupFolder(DriveApp.getFolderById(config.referencesFolderId),'_TRACE 게시본');
  const found=copies.getFilesByName('trace-library-'+blobId),copy=found.hasNext()?found.next():sourceFile.makeCopy('trace-library-'+blobId,copies);
  traceBackupPrivate(copy.getId());traceInside(copy.getId(),copies.getId());
  const bytes=copy.getBlob().getBytes();if(bytes.length!==source.bytes||traceHashBytes(bytes)!==sha)fail('HASH_MISMATCH');
  const after=traceLibraryDrive('/'+encodeURIComponent(source.id)+'?fields='+encodeURIComponent(traceLibraryFields()));
  if(after.trashed||!after.parents?.includes(source.parentId)||traceLibraryFingerprint(traceLibrarySource(after,source.parentId))!==input.fingerprint)fail('CONFLICT');
  const number=value.latest+1,key='library-version/'+value.id+'/'+number,prior=traceRead(config,key);
  if(prior.value)fail('CONFLICT');
  const file={id:blobId,blobId:blobId,name:source.name,bytes:source.bytes,sha256:sha,contentType:source.mimeType,createdAt:new Date().toISOString()};
  const version=Object.assign({id:value.id,number:number,previous:number-1,publishedAt:new Date().toISOString(),publishedBy:auth.account.id,sourceFingerprint:input.fingerprint,file:file},meta);
  value.publicationRevision=(value.publicationRevision||0)+1;value.latest=number;value.published=true;value.audience=meta.audience;
  // The blob mapping and immutable version become visible in the same batch.
  const result={saved:true,number:number};
  traceCommit(config,{id:'library-publish-'+input.requestId,changes:[
    {key:item.key,revision:item.revision,value:value},{key:key,revision:prior.revision,value:version},
    {key:'library-blob/'+blobId,revision:0,value:{driveId:copy.getId(),folderId:copies.getId(),sha256:sha,size:bytes.length}},
    {key:receipt.key,revision:receipt.revision,value:{digest:digest,publicationRevision:value.publicationRevision,result:result}}]});
  return result;
}
function traceLibraryVersion(config,input,withFile) {
  const auth=traceLibraryActor(config,input,false),item=traceRead(config,'library/'+input.id),number=input.number||item.value?.latest;
  const version=traceRead(config,'library-version/'+input.id+'/'+number).value;
  if(!traceLibraryAllowed(auth.role,item.value,version))fail('MISSING_FILE');
  const result=Object.assign(traceLibrarySummary(item.value,version,false),{number:version.number});
  if(withFile){const blob=traceLibraryBlob(config,version.file.blobId),bytes=blob.file.getBlob().getBytes();
    if(bytes.length!==version.file.bytes||traceHashBytes(bytes)!==version.file.sha256)fail('HASH_MISMATCH');
    traceLibraryActor(config,input,false);if(traceRead(config,item.key).revision!==item.revision)fail('CONFLICT');
    result.base64=Utilities.base64Encode(bytes);result.sha256=version.file.sha256;
  }
  return result;
}
function traceLibraryBlob(config,id) {
  traceWithin(config,config.referencesFolderId,config.folderId);
  const restored=traceRead(config,id,'_trace_blobs');
  if(restored.value)return traceBlob(config,id);
  const row=traceRead(config,'library-blob/'+id);if(!row.value)fail('MISSING_FILE');
  traceInside(row.value.folderId,config.referencesFolderId);traceBackupPrivate(row.value.folderId);
  const file=traceInside(row.value.driveId,row.value.folderId);traceWithin(config,file.getId(),config.referencesFolderId);return{row:row,file:file};
}
function traceLibrary(config,input) {
  if(input.action==='list')return traceLibraryList(config,input);
  if(input.action==='detail'||input.action==='file')return traceLibraryVersion(config,input,input.action==='file');
  const auth=traceLibraryActor(config,input,true);if(auth.directory.value.maintenance)fail('CONFLICT');
  if(!/^[A-Za-z0-9_-]{8,150}$/.test(input.id))fail('INVALID_STATE');
  if(input.action.startsWith('scan-'))return traceLibraryScan(config,input,auth);
  if(!/^[A-Za-z0-9_-]{8,80}$/.test(input.requestId))fail('INVALID_STATE');
  if(input.action==='publish'||input.action==='withdraw')return traceLibraryPublish(config,input,auth);
  fail('INVALID_STATE');
}
