// Independent, resumable school-data backup. Authentication secrets/sessions
// are deliberately excluded. Restore drills never change TRACE_CONFIG.
function traceBackupPrivate(id){assertOwnerOnly(id,Session.getEffectiveUser().getEmail().toLowerCase());}
function traceExport(config,input){
  traceWithin(config,config.backupsFolderId,config.folderId);
  const actor=traceRead(config,'account/'+input.actorId).value,job=traceRead(config,'backup/'+input.id).value;
  if(!actor?.active||actor.role!=='admin'||actor.credentialVersion!==input.version||!job||job.status!=='complete')fail('INVALID_STATE');
  traceInside(job.folderId,config.backupsFolderId);traceBackupPrivate(job.folderId);
  const root=DriveApp.getFolderById(job.folderId),matches=root.getFoldersByName('originals'),originals=matches.hasNext()?matches.next():null;
  if(input.action==='list'){
    const folder=input.area==='root'?root:input.area==='originals'?originals:null;if(!folder)return{files:[],nextCursor:null};traceBackupPrivate(folder.getId());
    const iterator=input.cursor?DriveApp.continueFileIterator(input.cursor):folder.getFiles(),files=[];
    while(iterator.hasNext()&&files.length<100){const file=iterator.next();traceInside(file.getId(),folder.getId());files.push({id:file.getId(),name:file.getName(),bytes:file.getSize(),area:input.area});}
    return{files:files,nextCursor:iterator.hasNext()?iterator.getContinuationToken():null};
  }
  if(input.action==='file'){
    const file=DriveApp.getFileById(input.fileId),parents=file.getParents();let inside=false;while(parents.hasNext()){const id=parents.next().getId();if(id===job.folderId||originals&&id===originals.getId())inside=true;}if(!inside)fail('INVALID_STATE');traceBackupPrivate(file.getId());const bytes=file.getBlob().getBytes();if(bytes.length>20*1024*1024)fail('STORAGE_LIMIT');return{id:file.getId(),base64:Utilities.base64Encode(bytes),sha256:traceHashBytes(bytes),bytes:bytes.length};
  }
  fail('INVALID_STATE');
}
function traceBackupBook(folder,name){const response=UrlFetchApp.fetch('https://www.googleapis.com/drive/v3/files?fields=id',{method:'post',contentType:'application/json',headers:{Authorization:'Bearer '+ScriptApp.getOAuthToken()},payload:JSON.stringify({name:name,mimeType:'application/vnd.google-apps.spreadsheet',parents:[folder.getId()]}),muteHttpExceptions:true});if(response.getResponseCode()!==200)fail('GOOGLE_ERROR');const id=JSON.parse(response.getContentText()).id;traceInside(id,folder.getId());return SpreadsheetApp.openById(id);}
function traceBackupFolder(parent,name){traceBackupPrivate(parent.getId());const matches=parent.getFoldersByName(name),folder=matches.hasNext()?matches.next():parent.createFolder(name);traceInside(folder.getId(),parent.getId());traceBackupPrivate(folder.getId());return folder;}
function traceBackupFile(folder,name,text){traceBackupPrivate(folder.getId());const matches=folder.getFilesByName(name),sha=traceHashText(text);const file=matches.hasNext()?matches.next():folder.createFile(Utilities.newBlob(text,'application/json',name));traceBackupPrivate(file.getId());if(traceHashText(file.getBlob().getDataAsString('UTF-8'))!==sha)fail('HASH_MISMATCH');return {id:file.getId(),sha256:sha};}
function traceInside(id,parent){const file=DriveApp.getFileById(id),parents=file.getParents();traceBackupPrivate(id);if(file.isTrashed())fail('MISSING_FILE');let found=false;while(parents.hasNext())if(parents.next().getId()===parent)found=true;if(!found)fail('INVALID_STATE');return file;}
function traceBackupData(config,job,part){const file=traceInside(part.id,job.folderId),text=file.getBlob().getDataAsString('UTF-8');if(traceHashText(text)!==part.sha256)fail('HASH_MISMATCH');return JSON.parse(text);}
function traceBackupPart(config,job,index){if(index>=job.partCount)return null;const page=job.pages[Math.floor(index/100)];if(!page)fail('MISSING_FILE');return traceBackupData(config,job,page)[index%100];}
function traceBackupPublic(j){return {id:j.id,status:j.status,done:j.done,total:j.total,folderUrl:'https://drive.google.com/drive/folders/'+j.folderId,rehearsalUrl:j.rehearsal&&j.rehearsal.status==='complete'?'https://drive.google.com/drive/folders/'+j.rehearsal.folderId:undefined,rehearsalStatus:j.rehearsal?j.rehearsal.status:undefined};}
function traceBackup(config,input){
  traceWithin(config,config.backupsFolderId,config.folderId);
  if(!input||!/^[a-zA-Z0-9_-]{8,80}$/.test(input.id))fail('INVALID_STATE');
  const admin=traceRead(config,'account/'+input.actorId).value;
  if(!admin||!admin.active||admin.role!=='admin'||admin.credentialVersion!==input.version)fail('INVALID_STATE');
  const row=traceRead(config,'backup/'+input.id),directory=traceRead(config,'directory');let job=row.value;
  if(input.action==='start'){
    if(job)return traceBackupPublic(job);
    if(!directory.value||!directory.value.maintenance||directory.value.backupId)fail('CONFLICT');
    assertPrivateStorage(config);
    const folder=traceBackupFolder(DriveApp.getFolderById(config.backupsFolderId),'trace-backup-'+input.id);
    const tables=['_trace_documents','_trace_library','_trace_library_versions'];for(let i=0;i<16;i++)tables.push('_trace_records_'+i);
    const sources=tables.map(name=>({name:name,last:traceSheet(config,name).getLastRow()}));
    job={id:input.id,status:'metadata',createdAt:new Date().toISOString(),folderId:folder.getId(),sources:sources,table:0,next:2,pages:[],partCount:0,done:0,total:sources.reduce((n,s)=>n+Math.max(0,s.last-1),0),filePart:0,fileNext:0,filesCopied:0};
    directory.value.backupId=input.id;
    traceCommit(config,{id:'backup-start-'+input.id,changes:[{key:directory.key,revision:directory.revision,value:directory.value},{key:row.key,revision:row.revision,value:job}]});return traceBackupPublic(job);
  }
  if(!job)fail('MISSING_FILE');
  traceInside(job.folderId,config.backupsFolderId);
  traceBackupPrivate(config.backupsFolderId);traceBackupPrivate(job.folderId);
  if(input.action==='status')return traceBackupPublic(job);
  if(input.action==='cancel'){
    if(job.status==='cancelled')return traceBackupPublic(job);
    if(job.status==='complete')fail('INVALID_STATE');job.status='cancelled';
    if(directory.value.backupId===job.id)delete directory.value.backupId;
    traceCommit(config,{id:'backup-cancel-'+job.id,changes:[{key:row.key,revision:row.revision,value:job},{key:directory.key,revision:directory.revision,value:directory.value}]});return traceBackupPublic(job);
  }
  if(input.action==='rehearse')return traceBackupRehearse(config,row);
  if(input.action!=='step'||job.status==='cancelled')fail('INVALID_STATE');
  if(job.status==='complete')return traceBackupPublic(job);
  if(!directory.value.maintenance||directory.value.backupId!==job.id)fail('CONFLICT');
  const folder=DriveApp.getFolderById(job.folderId);
  const extra=[];
  if(job.status==='metadata'){
    const source=job.sources[job.table];
    if(source){
      let count=Math.min(20,Math.max(0,source.last-job.next+1));
      if(count){
        const cells=traceSheet(config,source.name).getRange(job.next,1,count,3).getValues();
        const records=[];let size=0,consumed=0;
        for(const r of cells){if(r[0]==='directory'||r[0]==='archive-index'||r[0]==='review-benchmarks'||/^(student|archive|entry|history|audit|library|library-version|review-data|review-board|review-data-history|review-map|review-map-history|student-grade-publication)\//.test(r[0])){const value=traceDecode(config,r[2]),bytes=JSON.stringify(value).length;if(consumed&&size+bytes>512000)break;size+=bytes;records.push({key:r[0],revision:Number(r[1]),value:value});}consumed++;}count=consumed;
        const blobs=[];
        records.forEach(r=>{if(r.key==='directory'&&r.value){delete r.value.backupId;r.value.maintenance=true;}if(/^(student|archive)\//.test(r.key)&&r.value)(r.value.files||[]).forEach(f=>blobs.push({id:f.blobId,sha256:f.sha256,bytes:f.bytes}));});
        records.forEach(r=>{if(r.key.indexOf('library-version/')===0&&r.value?.file){const f=r.value.file;blobs.push({id:f.blobId,sha256:f.sha256,bytes:f.bytes,kind:'library'});}});
        const part=traceBackupFile(folder,'metadata-'+job.table+'-'+job.next+'.json',JSON.stringify({format:'TRACE-school-part-v1',records:records,blobs:blobs}));
        const pageIndex=Math.floor(job.partCount/100),page=traceRead(config,'backup/'+job.id+'/parts/'+pageIndex),list=page.value||[];list.push(part);extra.push({key:page.key,revision:page.revision,value:list});job.partCount++;
        if(list.length===100)job.pages.push(traceBackupFile(folder,'part-index-'+pageIndex+'.json',JSON.stringify(list)));
        job.next+=count;job.done+=count;job.total+=blobs.length;
      }
      if(job.next>source.last){job.table++;job.next=2;}
    }
    if(job.table>=job.sources.length){if(job.partCount%100){const index=Math.floor(job.partCount/100),key='backup/'+job.id+'/parts/'+index;const page=extra.find(c=>c.key===key)||traceRead(config,key);job.pages.push(traceBackupFile(folder,'part-index-'+index+'.json',JSON.stringify(page.value)));}job.status='originals';}
  }else if(job.status==='originals'){
    const part=traceBackupPart(config,job,job.filePart);
    if(part){
      const data=traceBackupData(config,job,part),meta=data.blobs[job.fileNext];
      if(meta){
        const originals=traceBackupFolder(folder,'originals'),existing=originals.getFilesByName('original-'+meta.id);
        const copy=existing.hasNext()?existing.next():(meta.kind==='library'?traceLibraryBlob(config,meta.id):traceBlob(config,meta.id)).file.makeCopy('original-'+meta.id,originals);
        traceBackupPrivate(copy.getId());const bytes=copy.getBlob().getBytes();if(bytes.length!==meta.bytes||traceHashBytes(bytes)!==meta.sha256)fail('HASH_MISMATCH');
        traceBackupFile(folder,'original-'+meta.id+'.json',JSON.stringify({id:meta.id,copyId:copy.getId(),sha256:meta.sha256,bytes:meta.bytes}));
        job.fileNext++;job.filesCopied++;job.done++;
      }
      if(job.fileNext>=data.blobs.length){job.filePart++;job.fileNext=0;}
    }
    if(job.filePart>=job.partCount){
      job.manifest=traceBackupFile(folder,'manifest.json',JSON.stringify({format:'TRACE-school-backup-v1',id:job.id,createdAt:job.createdAt,pages:job.pages,partCount:job.partCount,originals:job.filesCopied,authIncluded:false}));
      job.status='complete';delete directory.value.backupId;
    }
  }
  const changes=[{key:row.key,revision:row.revision,value:job}].concat(extra);if(job.status==='complete')changes.push({key:directory.key,revision:directory.revision,value:directory.value});
  traceCommit(config,{id:'backup-step-'+job.id+'-'+row.revision,changes:changes});return traceBackupPublic(job);
}
function traceBackupRehearse(config,row){
  const job=row.value;if(job.status!=='complete')fail('INVALID_STATE');
  // Every read below uses backup parts/copies. No operating document or original
  // file is used to reconstruct the rehearsal workbook.
  const manifest=traceBackupData(config,job,job.manifest);
  if(manifest.authIncluded!==false||manifest.format!=='TRACE-school-backup-v1'||manifest.id!==job.id||manifest.partCount!==job.partCount||JSON.stringify(manifest.pages)!==JSON.stringify(job.pages))fail('INVALID_STATE');
  const backupFolder=DriveApp.getFolderById(job.folderId),folder=traceBackupFolder(backupFolder,'restore-rehearsal');
  if(!job.rehearsal){
    const found=folder.getFilesByName('TRACE 복구 검증 자료');let book;
    if(found.hasNext())book=SpreadsheetApp.openById(found.next().getId());
    else book=traceBackupBook(folder,'TRACE 복구 검증 자료');
    ['records','originals'].forEach(name=>{if(!book.getSheetByName(name)){const s=book.insertSheet(name);if(s.getMaxColumns()>3)s.deleteColumns(4,s.getMaxColumns()-3);s.getRange(1,1,1,3).setValues([['key','revision','value']]);}});
    job.rehearsal={status:'metadata',folderId:folder.getId(),bookId:book.getId(),part:0,file:0,recordRow:2,blobRow:2,verifiedFiles:0};
  }
  const drill=job.rehearsal;
  if(drill.status==='complete')return traceBackupPublic(job);
  traceInside(drill.bookId,drill.folderId);
  traceInside(drill.folderId,job.folderId);traceBackupPrivate(drill.folderId);traceBackupPrivate(drill.bookId);
  if(drill.status==='verify'){
    const book=SpreadsheetApp.openById(drill.bookId),sheet=book.getSheetByName('records'),last=sheet.getLastRow(),count=Math.min(10,Math.max(0,last-drill.verifyRow+1));
    const records=count?sheet.getRange(drill.verifyRow,1,count,3).getValues():[];
    records.forEach(r=>traceRehearsalVerify(book,drill,r[0]));drill.verifyRow+=count;
    if(drill.verifyRow>last){if(drill.verifiedFiles!==manifest.originals)fail('HASH_MISMATCH');traceInitTables(book);drill.status='index';drill.indexRow=2;}
    traceCommit(config,{id:'backup-drill-'+job.id+'-'+row.revision,changes:[{key:row.key,revision:row.revision,value:job}]});return traceBackupPublic(job);
  }
  if(drill.status==='index'||drill.status==='blob-index'){
    const book=SpreadsheetApp.openById(drill.bookId),source=book.getSheetByName(drill.status==='index'?'records':'originals'),last=source.getLastRow(),count=Math.min(20,Math.max(0,last-drill.indexRow+1));
    const candidate=traceCandidate(config,job),rows=count?source.getRange(drill.indexRow,1,count,3).getValues():[];
    if(drill.status==='index'&&rows.length){const ledger='restore-index-'+drill.indexRow,committed=traceRead(candidate,ledger,traceLedger(ledger)).value;const changes=rows.map(r=>{const old=traceRead(candidate,r[0]),value=traceRehearsalRead(book,drill,r[0]),revision=Number(r[1]);if(!Number.isSafeInteger(revision)||revision<1||revision>=Number.MAX_SAFE_INTEGER)fail('INVALID_STATE');if(committed&&(old.revision!==revision||JSON.stringify(old.value)!==JSON.stringify(value)))fail('HASH_MISMATCH');return{key:r[0],revision:0,restoreRevision:revision,value:value};});if(!committed)traceCommit(candidate,{id:ledger,changes:changes});}
    if(drill.status==='blob-index'&&rows.length){const target=book.getSheetByName('_trace_blobs'),requests=[];if(drill.indexRow+rows.length-1>target.getMaxRows())requests.push({appendDimension:{sheetId:target.getSheetId(),dimension:'ROWS',length:drill.indexRow+rows.length-1-target.getMaxRows()}});rows.forEach((r,i)=>requests.push(traceWriteCells(target,drill.indexRow+i,r[0],1,r[2])));sheetsApi(candidate,':batchUpdate','post',{requests:requests});}
    drill.indexRow+=count;
    if(drill.indexRow>last){if(drill.status==='index'){drill.status='blob-index';drill.indexRow=2;}else{drill.status='complete';traceBackupFile(folder,'VERIFIED.json',JSON.stringify({format:'TRACE-school-rehearsal-v1',backupId:job.id,records:drill.recordRow-2,files:drill.verifiedFiles,graphVerified:true,indexed:true,authRestored:false,productionChanged:false}));}}
    traceCommit(config,{id:'backup-drill-'+job.id+'-'+row.revision,changes:[{key:row.key,revision:row.revision,value:job}]});return traceBackupPublic(job);
  }
  const part=traceBackupPart(config,job,drill.part),book=SpreadsheetApp.openById(drill.bookId);
  if(part){
    const data=traceBackupData(config,job,part);
    if(drill.status==='metadata'){
      const sheet=book.getSheetByName('records');
      data.records.forEach(r=>{if(!/^(directory|archive-index|review-benchmarks)$/.test(r.key)&&!/^(student|archive|entry|history|audit|library|library-version|review-data|review-board|review-data-history|review-map|review-map-history|student-grade-publication)\//.test(r.key))fail('INVALID_STATE');});
      if(data.records.length){
        const values=data.records.map(r=>{const text=JSON.stringify(r.value);if(text.length<=30000)return[r.key,r.revision,text];const f=traceBackupFile(folder,'record-'+traceHashText(r.key)+'.json',text);return[r.key,r.revision,'@blob:'+f.id];});
        if(drill.recordRow+values.length-1>sheet.getMaxRows())sheet.insertRowsAfter(sheet.getMaxRows(),drill.recordRow+values.length-1-sheet.getMaxRows());
        sheet.getRange(drill.recordRow,1,values.length,3).setValues(values);
        const verified=sheet.getRange(drill.recordRow,1,values.length,3).getValues();if(JSON.stringify(verified)!==JSON.stringify(values))fail('HASH_MISMATCH');
        drill.recordRow+=values.length;
      }
      drill.status='originals';
    }else{
      const meta=data.blobs[drill.file];
      if(meta){
        const refs=backupFolder.getFilesByName('original-'+meta.id+'.json');if(!refs.hasNext())fail('MISSING_FILE');
        const mapping=JSON.parse(refs.next().getBlob().getDataAsString('UTF-8'));
        if(mapping.id!==meta.id||mapping.sha256!==meta.sha256||mapping.bytes!==meta.bytes)fail('HASH_MISMATCH');
        const sourceFolder=traceBackupFolder(backupFolder,'originals'),source=traceInside(mapping.copyId,sourceFolder.getId()),target=traceBackupFolder(folder,'originals'),found=target.getFilesByName('original-'+meta.id);
        traceBackupPrivate(source.getId());const copy=found.hasNext()?found.next():source.makeCopy('original-'+meta.id,target);traceBackupPrivate(copy.getId());const bytes=copy.getBlob().getBytes();
        if(bytes.length!==meta.bytes||traceHashBytes(bytes)!==meta.sha256)fail('HASH_MISMATCH');
        const sheet=book.getSheetByName('originals');if(drill.blobRow>sheet.getMaxRows())sheet.insertRowsAfter(sheet.getMaxRows(),1);
        sheet.getRange(drill.blobRow,1,1,3).setValues([[meta.id,1,JSON.stringify({driveId:copy.getId(),bytes:bytes.length,sha256:meta.sha256})]]);
        drill.blobRow++;drill.file++;drill.verifiedFiles++;
      }
      if(drill.file>=data.blobs.length){drill.part++;drill.file=0;drill.status='metadata';}
    }
  }
  if(drill.part>=job.partCount){drill.status='verify';drill.verifyRow=2;}
  traceCommit(config,{id:'backup-drill-'+job.id+'-'+row.revision,changes:[{key:row.key,revision:row.revision,value:job}]});return traceBackupPublic(job);
}
function traceCandidate(config,job){
  traceWithin(config,config.backupsFolderId,config.folderId);traceInside(job.folderId,config.backupsFolderId);traceBackupPrivate(config.backupsFolderId);traceBackupPrivate(job.folderId);const drill=job.rehearsal;if(!drill||drill.bookId===config.spreadsheetId)fail('INVALID_STATE');traceInside(drill.folderId,job.folderId);traceInside(drill.bookId,drill.folderId);const folder=DriveApp.getFolderById(drill.folderId),originals=traceBackupFolder(folder,'originals');traceBackupPrivate(drill.bookId);return Object.assign({},config,{spreadsheetId:drill.bookId,recordsFolderId:originals.getId(),referencesFolderId:traceBackupFolder(folder,'references').getId(),resultsFolderId:drill.folderId});}
function traceRestoreAuth(config,input){
  const actor=traceRead(config,'account/'+input.actorId).value;if(!actor||!actor.active||actor.role!=='admin'||actor.credentialVersion!==input.version)fail('INVALID_STATE');
  const row=traceRead(config,'backup/'+input.id),job=row.value;if(!job||job.status!=='complete'||!job.rehearsal||job.rehearsal.status!=='complete')fail('INVALID_STATE');
  if(!Array.isArray(input.rows)||!input.rows.length||input.rows.length>40||!Number.isSafeInteger(input.page)||input.page<0||!/^[a-zA-Z0-9_-]{43}$/.test(input.digest))fail('INVALID_STATE');
  if(job.recoveryDigest&&job.recoveryDigest!==input.digest)fail('CONFLICT');
  const candidate=traceCandidate(config,job),directory=traceRead(candidate,'directory');if(!directory.value?.maintenance||input.directoryDigest!==traceDirectoryDigest(directory.value))fail('INVALID_STATE');
  const changes=input.rows.map(r=>{if(r.key!=='security'&&r.key.indexOf('account/')!==0)fail('INVALID_STATE');const prior=traceRead(candidate,r.key);if(prior.value&&JSON.stringify(prior.value)!==JSON.stringify(r.value))fail('CONFLICT');return{key:r.key,revision:prior.revision,value:r.value};});
  const subjects=new Set();input.rows.forEach(r=>{if(r.key.indexOf('account/')!==0||!r.value.subject)return;const key='subject/'+traceHashText(r.value.subject);if(subjects.has(key))fail('CONFLICT');subjects.add(key);const prior=traceRead(candidate,key);if(prior.value&&prior.value.accountId!==r.value.id)fail('CONFLICT');changes.push({key:key,revision:prior.revision,value:{accountId:r.value.id}});});
  const ledger='auth-restored-'+input.digest+'-'+input.page,old=traceRead(candidate,ledger,traceLedger(ledger));
  if(!old.value)traceCommit(candidate,{id:ledger,changes:changes});
  job.recoveryDigest=input.digest;job.recoveryPages=job.recoveryPages||{};job.recoveryPages[input.page]=true;
  if(input.final){for(let i=0;i<=input.page;i++)if(!job.recoveryPages[i])fail('INVALID_STATE');directory.value.members.forEach(m=>{const a=traceRead(candidate,'account/'+m.id).value;if(!a||a.id!==m.id||a.role!==m.role||a.studentId!==m.studentId||a.active!==m.active||a.allStudents!==m.allStudents||a.email!==m.email||a.name!==m.name)fail('INVALID_STATE');});if(traceCheckDirectoryLinks(directory.value,traceRead(candidate,'archive-index').value||[]).length)fail('INVALID_STATE');job.authRehearsed=true;}
  traceCommit(config,{id:'auth-recovery-'+job.id+'-'+row.revision,changes:[{key:row.key,revision:row.revision,value:job}]});return{restored:true,complete:!!job.authRehearsed,productionChanged:false};
}
function traceRehearsalRead(book,drill,key,table,optional){
  const sheet=book.getSheetByName(table||'records'),last=sheet.getLastRow(),hits=last>1?sheet.getRange(2,1,last-1,1).createTextFinder(key).matchEntireCell(true).matchCase(true).findAll():[];
  if(!hits.length&&optional)return null;if(hits.length!==1)fail('INVALID_STATE');
  const cell=sheet.getRange(hits[0].getRow(),3,1,1).getValues()[0][0];
  if(typeof cell!=='string')fail('INVALID_STATE');
  return JSON.parse(cell.indexOf('@blob:')===0?traceInside(cell.slice(6),drill.folderId).getBlob().getDataAsString('UTF-8'):cell);
}
function traceRehearsalVerify(book,drill,key){
  const get=k=>traceRehearsalRead(book,drill,k),value=get(key);if(value===null){if(/^(entry|history)\//.test(key))fail('INVALID_STATE');return;}
  const directory=get('directory'),archive=traceRehearsalRead(book,drill,'archive-index',null,true)||[],students=directory.students.concat(archive),ids=new Set();
  students.forEach(s=>{if(ids.has(s.id))fail('INVALID_STATE');ids.add(s.id);});
  if(key==='directory'){
    if(directory.members.filter(m=>m.role==='admin'&&m.active).length!==1)fail('INVALID_STATE');
    if(traceCheckDirectoryLinks(directory,archive).length||directory.students.some(s=>s.status!=='active'))fail('INVALID_STATE');
    directory.groups.forEach(g=>{if(g.students.some(id=>!directory.students.some(s=>s.id===id))||g.teachers.some(id=>!directory.members.some(m=>m.id===id&&(m.role==='teacher'||m.role==='admin'))))fail('INVALID_STATE');});
  }else if(key==='archive-index'){if(traceCheckDirectoryLinks(directory,archive).length)fail('INVALID_STATE');archive.forEach(s=>{if(s.status!=='graduated'||directory.students.some(a=>a.id===s.id)||!get('archive/'+s.id))fail('INVALID_STATE');});}
  else if(/^(student|archive)\//.test(key)){
    const id=key.split('/')[1],student=students.find(s=>s.id===id);if(!student||key!==(student.status==='active'?'student/':'archive/')+id)fail('INVALID_STATE');
    const entryIds=new Set(),fileIds=new Set();
    value.entries.forEach(summary=>{if(entryIds.has(summary.id))fail('INVALID_STATE');entryIds.add(summary.id);const entry=get('entry/'+id+'/'+summary.id);if(!entry)fail('INVALID_STATE');const copy=Object.assign({},entry);delete copy.body;if(JSON.stringify(copy)!==JSON.stringify(summary))fail('HASH_MISMATCH');});
    value.files.forEach(f=>{if(fileIds.has(f.id))fail('INVALID_STATE');fileIds.add(f.id);const blob=traceRehearsalRead(book,drill,f.blobId,'originals');if(!blob||blob.sha256!==f.sha256||blob.bytes!==f.bytes)fail('HASH_MISMATCH');const folder=traceBackupFolder(DriveApp.getFolderById(drill.folderId),'originals'),bytes=traceInside(blob.driveId,folder.getId()).getBlob().getBytes();if(bytes.length!==f.bytes||traceHashBytes(bytes)!==f.sha256)fail('HASH_MISMATCH');});
  }else if(key.indexOf('library/')===0){
    if(value.id!==key.split('/')[1]||!Number.isSafeInteger(value.latest)||value.latest<0)fail('INVALID_STATE');
    if(value.latest){const v=get('library-version/'+value.id+'/'+value.latest);if(!v||v.number!==value.latest||v.id!==value.id)fail('HASH_MISMATCH');}
  }else if(key.indexOf('library-version/')===0){
    const fields=key.split('/'),item=get('library/'+fields[1]);if(!item||value.id!==fields[1]||value.number!==Number(fields[2])||value.number<1||value.number>item.latest||value.previous!==value.number-1)fail('INVALID_STATE');
    if(value.previous&&!get('library-version/'+value.id+'/'+value.previous))fail('INVALID_STATE');
    const f=value.file,blob=traceRehearsalRead(book,drill,f.blobId,'originals');if(!blob||blob.sha256!==f.sha256||blob.bytes!==f.bytes)fail('HASH_MISMATCH');
    const originals=traceBackupFolder(DriveApp.getFolderById(drill.folderId),'originals'),bytes=traceInside(blob.driveId,originals.getId()).getBlob().getBytes();if(bytes.length!==f.bytes||traceHashBytes(bytes)!==f.sha256)fail('HASH_MISMATCH');
  }else if(/^(entry|history)\//.test(key)){
    (value.references||[]).forEach(c=>{const v=get('library-version/'+c.id+'/'+c.number);if(!v||v.number!==c.number)fail('INVALID_STATE');});
    const fields=key.split('/'),student=students.find(s=>s.id===fields[1]);if(!student||value.id!==fields[2])fail('INVALID_STATE');const doc=get((student.status==='active'?'student/':'archive/')+student.id),summary=doc.entries.find(e=>e.id===value.id);if(!summary||summary.kind!==value.kind||summary.authorId!==value.authorId)fail('INVALID_STATE');
    if(!Number.isSafeInteger(value.revision)||value.revision<1)fail('INVALID_STATE');
    if(value.revision>1){const previous=get('history/'+student.id+'/'+value.id+'/'+(value.revision-1));if(!previous||previous.revision!==value.revision-1||previous.id!==value.id||previous.kind!==value.kind||previous.authorId!==value.authorId)fail('HASH_MISMATCH');}
    if(fields[0]==='entry'&&summary.revision!==value.revision)fail('HASH_MISMATCH');if(fields[0]==='history'&&(Number(fields[3])!==value.revision||value.revision>=summary.revision))fail('HASH_MISMATCH');
  }
}

// directory-check.ts / student-roster.ts와 같은 교체 관계·학적 규칙.
function traceReplacementNumber(value){return /^[1-3]\d{4}$/.test(value)&&Number(value.slice(1,3))>0&&Number(value.slice(3,5))>0;}
function traceReplacementRelations(directory, archiveIndex) {
    const all = [...directory.students, ...archiveIndex];
    const candidates = all.filter((s) => s.replacement !== undefined || s.enrollments?.some((e) => e.status === "replaced"));
    const valid = new Map();
    const invalid = new Set();
    for (const s of candidates) {
        const r = s.replacement;
        const last = s.enrollments?.[s.enrollments.length - 1];
        const alias = `${s.year}/${s.number}`;
        const target = all.filter((other) => other.id === r?.newStudentId);
        const unique = candidates.filter((other) => {
            const claim = other.replacement;
            return (`${other.year}/${other.number}` === alias ||
                (r?.newStudentId !== undefined && claim?.newStudentId === r.newStudentId));
        }).length === 1;
        const conflictingAlias = all.some((other) => other.id !== s.id &&
            other.id !== r?.newStudentId &&
            [other, ...(other.enrollments ?? [])].some((e) => `${e.year}/${e.number}` === alias));
        if (!archiveIndex.includes(s) ||
            s.status !== "graduated" ||
            typeof s.accountId !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(s.accountId) ||
            s.graduatedAt !== undefined ||
            !r ||
            typeof r !== "object" ||
            Array.isArray(r) ||
            r.kind !== "legacy-test-roster" ||
            r.year !== s.year ||
            r.number !== s.number ||
            !Number.isInteger(s.year) ||
            s.year < 2000 ||
            s.year > 2100 ||
            !traceReplacementNumber(s.number) ||
            !last ||
            last.year !== s.year ||
            last.number !== s.number ||
            last.status !== "replaced" ||
            s.enrollments.slice(0, -1).some((e) => e.status === "replaced") ||
            typeof r.newStudentId !== "string" ||
            !/^[a-zA-Z0-9_-]{8,80}$/.test(r.newStudentId) ||
            r.newStudentId === s.id ||
            typeof r.requestId !== "string" ||
            !/^[a-zA-Z0-9_-]{8,80}$/.test(r.requestId) ||
            typeof r.at !== "string" ||
            !/^\d{4}-\d{2}-\d{2}T/.test(r.at) ||
            !Number.isFinite(Date.parse(r.at)) ||
            !unique ||
            conflictingAlias ||
            target.length > 1 ||
            candidates.some((other) => other.replacement?.newStudentId === s.id) ||
            target.some((t) => (t.status !== "active" && t.status !== "graduated") || t.replacement !== undefined || t.enrollments?.some((e) => e.status === "replaced")))
            invalid.add(alias);
        else
            valid.set(s.id, { newStudentId: r.newStudentId, alias });
    }
    return { valid, invalid, candidates };
}
// 명부와 보관 색인의 계정 연결·학적 이력을 검사하고 위반 코드만 돌려준다.
function traceCheckDirectoryLinks(directory, archiveIndex) {
    const codes = new Set();
    const relations = traceReplacementRelations(directory, archiveIndex);
    const all = [...directory.students, ...archiveIndex];
    for (const student of relations.candidates) {
        const relation = relations.valid.get(student.id);
        if (!relation ||
            relations.invalid.has(relation.alias) ||
            all.filter((target) => target.id === relation.newStudentId).length !== 1)
            codes.add("replacement_invalid");
    }
    const ids = new Set();
    const accounts = new Set();
    const members = directory.members.filter((member) => member.role === "student");
    const validAccount = (id) => typeof id === "string" && /^[A-Za-z0-9_-]{43}$/.test(id);
    for (const [students, archived] of [
        [directory.students, false],
        [archiveIndex, true],
    ]) {
        for (const student of students) {
            if (ids.has(student.id))
                codes.add("student_id_duplicate");
            ids.add(student.id);
            if (student.accountId !== null && !validAccount(student.accountId))
                codes.add("account_id_invalid");
            if (!archived && validAccount(student.accountId)) {
                if (accounts.has(student.accountId))
                    codes.add("account_shared");
                accounts.add(student.accountId);
                const linked = members.filter((member) => member.id === student.accountId);
                if (linked.length !== 1)
                    codes.add("student_member_missing");
                else if (linked[0].studentId !== student.id)
                    codes.add("member_student_mismatch");
            }
            const history = student.enrollments ?? [];
            const aliases = new Set();
            history.forEach((entry, index) => {
                if (index > 0 && entry.year < history[index - 1].year)
                    codes.add("enrollment_order");
                const alias = `${entry.year}/${entry.number}`;
                if (aliases.has(alias))
                    codes.add("enrollment_duplicate");
                aliases.add(alias);
                const same = entry.year === student.year && entry.number === student.number;
                if (archived && index === history.length - 1) {
                    if (!same ||
                        (!["graduated", "left"].includes(entry.status) &&
                            !(entry.status === "replaced" && relations.valid.has(student.id))))
                        codes.add("archive_enrollment_mismatch");
                }
                else if (!["promoted", "retained", "corrected"].includes(entry.status) ||
                    entry.year > student.year ||
                    same) {
                    codes.add("enrollment_invalid");
                }
            });
        }
    }
    for (const member of members) {
        const students = directory.students.filter((student) => student.id === member.studentId);
        if (!students.length)
            codes.add("member_orphan");
        else if (students.some((student) => student.accountId !== member.id))
            codes.add("member_link_mismatch");
    }
    return [...codes].sort();
}
