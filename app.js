'use strict';
(() => {
const C=window.ShokenCore,B=window.ShokenBackup,$=id=>document.getElementById(id);
const KEY='shabetteShoken_v4',LEGACY='shabetteShoken_v2',OLD='shabetteShoken_v1';
const uid=()=>globalThis.crypto?.randomUUID?.()||'id'+Date.now().toString(36)+Math.random().toString(36).slice(2);
const today=()=>{const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('/');};
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const empty=()=>C.newArchive(uid,today());
let activeSlot='legacy',archive=empty(),state=C.project(archive,activeSlot),locked=false,saveFailed=false,sessionKey='',selectedId=null,filter='all',category='その他';
let activeRequest=null,voice=null,voiceAllowed=false,externalAction=null,toastTimer,workMode='record',activeTab='home';
const checks=new Map(),results=new Map(),undos=new Map();
let batchSession=null,batchRows=[],batchMissing=0,batchEpoch=0;
let backupJob=null,backupEpoch=0,backupBusy=false;
let homeLayout='',timelineOwner='',timelineRows=[],timelineFilters={term:'全学期',category:'すべて',query:'',subject:'すべて',viewpoint:'すべて',unit:''},timelineLimit=20;
let coverageOwner='',coverageFilters={scope:'現在の学期',subject:'すべて',viewpoint:'すべて',unit:''},coverageLimit=60;
let tagEdit=null,presetDraft={};
let coverageClasses=new Set(),coverageExportMode='counts';
let completionOwner='',completionClasses=new Set(),completionSlots=new Set(),completionTerm='',completionMode='done',completionLimit=60;
let storedBaseline=null,lockReason='';
const cur=()=>state.students.find(s=>s.id===selectedId)||null;
function toast(msg,error=false){$('toast').textContent=msg;$('toast').className=error?'show error':'show';clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').className='',3800);}
function storageMessage(msg,error=false){$('storageStatus').textContent=msg;$('storageStatus').dataset.error=String(error);}
function persist(){
  C.commitView(archive,state);
  if(locked){saveFailed=true;storageMessage(lockReason||'保存停止中：既存データを確認し、バックアップまたは再読み込みで復旧してください。',true);return false;}
  try{ensureStorageUnchanged(storedBaseline);}catch(e){locked=true;saveFailed=true;lockReason='保存停止中：別の操作で保存内容が変更されたため上書きを停止しました。現在のページ内の変更は未保存です。';storageMessage(lockReason,true);return false;}
  try{const raw=JSON.stringify(archive);localStorage.setItem(KEY,raw);storedBaseline[0]=raw;saveFailed=false;storageMessage('端末内に保存済み（暗号化なし）');return true;}
  catch(e){saveFailed=true;storageMessage('保存できません。現在の変更はページ内のみです。閉じる前にJSONを保存してください。',true);return false;}
}
function load(){
  try{
    const baseline=currentStorage(),raw=baseline.find(x=>x!==null)??null;storedBaseline=baseline.slice();
    if(raw!==null){
      const parsed=JSON.parse(raw);archive=C.normalizeArchive(parsed,uid,today());state=C.project(archive,activeSlot);
      if(parsed.schemaVersion!==5&&!confirm('保存形式をv5に更新します。旧版へ戻すと新しい所見欄が失われるおそれがあります。旧版でバックアップを保存済みの場合のみ続けてください。キャンセルすると元データを変更せず保存を停止します。移行しますか？')){
        locked=true;saveFailed=true;lockReason='移行未承認：元データは変更していません。旧版のバックアップを確認し、再読み込みして移行してください。';storageMessage(lockReason,true);return;
      }
      ensureStorageUnchanged(baseline);
      if(persist())removeLegacy();
    }
    else storageMessage('端末内保存（暗号化なし）');
  }catch(e){locked=true;saveFailed=true;lockReason='既存データを読み込めません。元の保存データは上書きしていません。';storageMessage(lockReason,true);}
}
function removeLegacy(){try{localStorage.removeItem(LEGACY);if(storedBaseline)storedBaseline[1]=null;localStorage.removeItem(OLD);if(storedBaseline)storedBaseline[2]=null;}catch(e){storageMessage('旧版データの削除に失敗しました。共有端末ではブラウザのサイトデータを確認してください。',true);}}
function savedMessage(msg,ok){toast(ok?msg:msg+'（端末への保存に失敗しました）',!ok);}
function buttonGroup(id,values,current,onClick){
  const box=$(id);box.replaceChildren();
  for(const val of values){const b=document.createElement('button');b.type='button';b.textContent=typeof val==='number'?val+'字':val;b.setAttribute('aria-pressed',String(val===current));b.addEventListener('click',()=>onClick(val));box.append(b);}
}
function switchTab(name){
  batchEpoch++;closeTagEdit();closeBackup();abortVoice();cancelAI();closePreview();
  activeTab=name;document.querySelectorAll('.tabbtn').forEach(b=>b.setAttribute('aria-current',b.dataset.tab===name?'page':'false'));
  ['home','create','roster','settings','export','review','dashboard','completion'].forEach(t=>{$('tab-'+t).hidden=t!==name;});
  if(name==='home')renderHome();
  if(name==='create')renderMode();
  if(name==='export'){renderExport();renderBackupAvailability();}
  if(name==='settings')fillSettings();
  if(name==='review'){renderBatch();renderQuality(false);}
  if(name==='dashboard')renderCoverage(true);
  if(name==='completion')renderCompletion(true);
}
document.querySelectorAll('.tabbtn').forEach(b=>b.addEventListener('click',()=>switchTab(b.dataset.tab)));
$('goRoster').onclick=()=>switchTab('roster');
function contextLabel(){return C.className(C.activeClass(archive))+' ／ '+archive.activeTerm;}
function slotContext(){return contextLabel()+' ／ '+C.slotLabel(activeSlot);}
function effectiveSettings(){return C.slotSettings(state.settings,activeSlot);}
function scopedStudent(s){return {...s,memos:C.slotMemos(s,activeSlot)};}
function scopedView(){return {...state,students:state.students.map(scopedStudent),settings:effectiveSettings()};}
function renderContext(){
  $('activeContext').textContent=contextLabel();$('slotCurrent').textContent=C.slotLabel(activeSlot);
  $('exportContext').textContent='書き出し対象：'+slotContext()+'（JSONは全学級・全学期・全所見欄）';
  $('rosterContext').textContent='名簿の対象：'+C.className(C.activeClass(archive))+'（学期共通）';
  $('editorContext').textContent=slotContext();$('reviewContext').textContent='対象：'+slotContext();$('coverageContext').textContent='対象：'+contextLabel();
}
function closeSlotChoice(){const d=$('slotDialog');if(d.open)d.close();}
function renderSlotChoice(){
  buttonGroup('slotChoices',C.slots.map(C.slotLabel),C.slotLabel(activeSlot),label=>{
    const slot=C.slots.find(k=>C.slotLabel(k)===label);if(!slot||slot===activeSlot){closeSlotChoice();return;}
    if(locked){toast('保存状態を確認してください',true);return;}
    if(rosterChanged()&&!confirm('未登録の名簿編集を破棄して所見欄を切り替えますか？'))return;
    resetTransient();C.commitView(archive,state);activeSlot=slot;state=C.project(archive,activeSlot);
    selectedId=state.students.some(s=>s.id===selectedId)?selectedId:state.students[0]?.id??null;
    fillRoster();renderAll();closeSlotChoice();savedMessage(C.slotLabel(activeSlot)+' に切り替えました',!saveFailed);
    if(activeTab==='review')renderBatch();
  });
}
$('slotButton').onclick=()=>{closeTagEdit();closeBackup();abortVoice();cancelAI();closePreview();renderSlotChoice();$('slotDialog').showModal();};
$('slotClose').onclick=closeSlotChoice;
$('slotDialog').addEventListener('cancel',e=>{e.preventDefault();closeSlotChoice();});
function rosterChanged(){return activeTab==='roster'&&$('rosterInput').value!==state.students.map(s=>(s.num?s.num+' ':'')+s.name).join('\n');}
function changeContext(classId,term){
  closeTagEdit();closeBackup();
  if(classId===archive.activeClassId&&term===archive.activeTerm){closeContexts();return;}
  if(!archive.classes.some(c=>c.id===classId)||!C.terms.includes(term))return;
  if(rosterChanged()&&!confirm('未登録の名簿編集を破棄して切り替えますか？'))return;
  resetTransient();C.commitView(archive,state);
  const same=classId===archive.activeClassId,oldId=selectedId;
  archive.activeClassId=classId;archive.activeTerm=term;state=C.project(archive,activeSlot);
  selectedId=same&&state.students.some(s=>s.id===oldId)?oldId:state.students[0]?.id??null;
  category='その他';filter='all';$('studentSearch').value='';
  document.querySelectorAll('[data-filter]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.filter==='all')));
  const ok=persist();fillRoster();fillSettings();renderAll();closeContexts();switchTab('home');savedMessage('作業対象を変更しました',ok);
}
function closeContexts(){const d=$('contextDialog');if(d.open)d.close();}
function renderContextChoices(){
  const list=$('classChoices');list.replaceChildren();
  for(const c of archive.classes){
    const b=document.createElement('button');b.type='button';b.textContent=C.className(c)+'（'+c.students.length+'名）';b.setAttribute('aria-pressed',String(c.id===archive.activeClassId));b.onclick=()=>changeContext(c.id,archive.activeTerm);list.append(b);
  }
  buttonGroup('termChoices',C.terms,archive.activeTerm,t=>changeContext(archive.activeClassId,t));
  const c=C.activeClass(archive);$('classYear').value=c.year;$('classLabel').value=c.label;
}
$('contextButton').onclick=()=>{closeTagEdit();closeBackup();abortVoice();cancelAI();closePreview();renderContextChoices();$('contextDialog').showModal();};
$('contextClose').onclick=closeContexts;
$('contextDialog').addEventListener('cancel',e=>{e.preventDefault();closeContexts();});
$('renameClass').onclick=()=>{
  try{
    const p=C.validateClass($('classYear').value,$('classLabel').value),c=C.activeClass(archive);
    if(archive.classes.some(x=>x.id!==c.id&&x.year===p.year&&x.label===p.label))throw Error('同じ年度・学級名があります');
    c.year=p.year;c.label=p.label;const ok=persist();renderContext();renderContextChoices();savedMessage('年度・学級名を更新しました',ok);
  }catch(e){toast(e.message,true);}
};
$('addClass').onclick=()=>{
  try{
    if(archive.classes.length>=200)throw Error('学級は200件までです');
    const p=C.newClass($('classYear').value,$('classLabel').value,uid);
    if(archive.classes.some(x=>x.year===p.year&&x.label===p.label))throw Error('同じ年度・学級名があります');
    if(rosterChanged()&&!confirm('未登録の名簿編集を破棄して新しい学級を作りますか？'))return;
    if(rosterChanged())fillRoster();
    archive.classes.push(p);changeContext(p.id,'未分類');
  }catch(e){toast(e.message,true);}
};
$('cloneRoster').onclick=()=>{
  try{
    if(locked)throw Error('保存状態を確認してください');
    if(rosterChanged()&&!confirm('未登録の名簿編集を破棄して引き継ぎますか？'))return;
    C.commitView(archive,state);
    const c=C.cloneRosterClass(archive,$('classYear').value,$('classLabel').value,uid);
    if(!confirm(contextLabel()+' の名簿 '+c.students.length+'名を '+C.className(c)+' に複製します。観察記録・所見・完成状態は引き継ぎません。よろしいですか？'))return;
    if(rosterChanged())fillRoster();
    archive.classes.push(c);changeContext(c.id,'未分類');switchTab('roster');
    savedMessage('名簿を引き継ぎました。出席番号と氏名を確認してください。',!saveFailed);
  }catch(e){toast(e.message||'名簿を確認してください',true);}
};
function resetTimelineFilters(){
  timelineFilters={term:'全学期',category:'すべて',query:'',subject:'すべて',viewpoint:'すべて',unit:''};timelineLimit=20;$('timelineSearch').value='';$('timelineUnit').value='';
}
function renderTimeline(){
  const s=cur(),owner=s?[archive.activeClassId,archive.activeTerm,s.id].join('|'):'';
  if(owner!==timelineOwner){timelineOwner=owner;resetTimelineFilters();}
  if(!s){timelineRows=[];renderTimelineResults();return;}
  C.commitView(archive,state);timelineRows=C.timeline(archive,s.id);
  $('timelineCount').textContent='年間観察記録（全学期・'+timelineRows.length+'件）';
  renderTimelineFilters();renderTimelineResults();
}
function renderTimelineFilters(){
  const choose=(id,key,value)=>{timelineFilters[key]=value;timelineLimit=20;for(const b of $(id).children)b.setAttribute('aria-pressed',String(b.textContent===value));renderTimelineResults();};
  buttonGroup('timelineTerms',['全学期',...C.terms],timelineFilters.term,v=>choose('timelineTerms','term',v));
  buttonGroup('timelineCategories',['すべて',...C.categories],timelineFilters.category,v=>choose('timelineCategories','category',v));
  buttonGroup('timelineSubjects',['すべて',...C.subjects],timelineFilters.subject,v=>choose('timelineSubjects','subject',v));
  buttonGroup('timelineViewpoints',['すべて',...C.viewpoints],timelineFilters.viewpoint,v=>choose('timelineViewpoints','viewpoint',v));
}
function renderTimelineResults(){
  const list=$('timelineList');list.replaceChildren();
  const rows=C.filterTimeline(timelineRows,timelineFilters),visible=rows.slice(0,timelineLimit);
  $('timelineMatches').textContent=rows.length+'件 / 全'+timelineRows.length+'件'+(visible.length<rows.length?'（'+visible.length+'件表示）':'');
  $('timelineMore').hidden=visible.length>=rows.length;
  $('timelineClear').disabled=timelineFilters.term==='全学期'&&timelineFilters.category==='すべて'&&timelineFilters.subject==='すべて'&&timelineFilters.viewpoint==='すべて'&&!timelineFilters.query&&!timelineFilters.unit;
  if(!visible.length){
    const p=document.createElement('p');p.className='hint';p.textContent=timelineRows.length?'条件に一致する記録がありません。絞り込みを解除してください。':'まだ記録がありません。';list.append(p);return;
  }
  for(const m of visible){
    const item=document.createElement('div');item.className='timeline-entry';const header=document.createElement('strong'),body=document.createElement('p');
    header.textContent=[m.date,m.term,m.category,C.tagLabel(m)].filter(Boolean).join(' ／ ');body.textContent=m.text;item.append(header,body);list.append(item);
  }
}
$('timelineSearch').oninput=()=>{timelineFilters.query=$('timelineSearch').value;timelineLimit=20;renderTimelineResults();};
$('timelineUnit').oninput=()=>{timelineFilters.unit=$('timelineUnit').value;timelineLimit=20;renderTimelineResults();};
$('timelineClear').onclick=()=>{resetTimelineFilters();renderTimelineFilters();renderTimelineResults();};
$('timelineMore').onclick=()=>{timelineLimit+=20;renderTimelineResults();};
function resetCoverage(){
  coverageFilters={scope:'現在の学期',subject:'すべて',viewpoint:'すべて',unit:''};
  coverageClasses=new Set([archive.activeClassId]);coverageLimit=60;coverageExportMode='counts';
}
function coverageIds(){return [...coverageClasses];}
function renderCoverage(reset=false){
  const owner=archive.activeClassId+'|'+archive.activeTerm;
  if(owner!==coverageOwner){coverageOwner=owner;resetCoverage();reset=true;}
  const candidates=C.comparisonClasses(archive);
  if([...coverageClasses].some(id=>!candidates.some(c=>c.id===id))||!coverageClasses.size){coverageClasses=new Set([archive.activeClassId]);reset=true;}
  if(reset){
    $('coverageUnit').value=coverageFilters.unit;
    const choose=(id,key,value)=>{coverageFilters[key]=value;coverageLimit=60;for(const b of $(id).children)b.setAttribute('aria-pressed',String(b.textContent===value));renderCoverage();};
    buttonGroup('coverageScope',['現在の学期','全学期'],coverageFilters.scope,v=>choose('coverageScope','scope',v));
    buttonGroup('coverageSubjects',['すべて',...C.subjects],coverageFilters.subject,v=>choose('coverageSubjects','subject',v));
    buttonGroup('coverageViewpoints',['すべて',...C.viewpoints],coverageFilters.viewpoint,v=>choose('coverageViewpoints','viewpoint',v));
    renderCoverageClasses();
    buttonGroup('coverageExportModes',['児童別件数','観察記録一覧'],coverageExportMode==='counts'?'児童別件数':'観察記録一覧',v=>{
      coverageExportMode=v==='児童別件数'?'counts':'records';
      for(const b of $('coverageExportModes').children)b.setAttribute('aria-pressed',String(b.textContent===v));
      renderCoverage();
    });
  }
  const q=C.observationReport(archive,state,coverageFilters,coverageIds()),multiple=q.classes.length>1;
  $('coverageContext').textContent='作業対象：'+contextLabel()+'（集計対象は下の学級選択）';
  $('coverageTotal').textContent=q.total+'件';$('coverageRecorded').textContent=q.recorded+' / '+q.rows.length+'名';$('coverageBlank').textContent=q.unrecorded+'名';
  $('coverageSelection').textContent=[q.classes.length+'学級',coverageFilters.scope==='現在の学期'?archive.activeTerm:'全学期',coverageFilters.subject==='すべて'?'全教科':coverageFilters.subject,coverageFilters.viewpoint==='すべて'?'全観点':coverageFilters.viewpoint,coverageFilters.unit?'単元：'+coverageFilters.unit:'全単元'].join(' ／ ');
  const classList=$('coverageClassRows');classList.replaceChildren();
  for(const c of q.classes){
    const row=document.createElement('div');row.className='coverage-dist';const name=document.createElement('span'),count=document.createElement('strong');
    name.textContent=c.label+'：記録あり '+c.recorded+'/'+c.students+'名';count.textContent=c.total+'件';row.append(name,count);classList.append(row);
  }
  const dist=$('coverageDistribution');dist.replaceChildren();
  for(const v of C.viewpoints){
    const row=document.createElement('div');row.className='coverage-dist';const title=document.createElement('span'),value=document.createElement('strong');
    title.textContent=v;value.textContent=q.viewpointCounts[v]+'件';row.append(title,value);dist.append(row);
  }
  const exportCount=coverageExportMode==='counts'?q.rows.length:q.total;
  $('coverageExportStatus').textContent=(coverageExportMode==='counts'?'児童別件数：'+exportCount+'名（0件の児童を含む）':'観察記録一覧：'+exportCount+'件')+' ／ '+q.classes.length+'学級。氏名・学級を含みます。';
  $('coverageCopy').disabled=!exportCount||locked;$('coverageDownload').disabled=!exportCount||locked;
  const list=$('coverageRows');list.replaceChildren();
  $('coverageMore').hidden=q.rows.length<=coverageLimit;
  if(!q.rows.length){const p=document.createElement('p');p.textContent='名簿を登録すると児童ごとの記録件数が表示されます。';list.append(p);return;}
  for(const r of q.rows.slice(0,coverageLimit)){
    const row=document.createElement('article');row.className='coverage-row';
    const label=document.createElement('strong'),count=document.createElement('span'),summary=document.createElement('p'),b=document.createElement('button');
    label.textContent=(multiple?r.classLabel+' ／ ':'')+(r.num?r.num+'番 ':'')+r.name;count.textContent=r.count?r.count+'件':'該当記録なし';count.className='coverage-count';
    summary.className='hint';summary.textContent=C.viewpoints.filter(v=>r.counts[v]).map(v=>v+' '+r.counts[v]+'件').join(' ／ ')||'選んだ条件に該当する保存済み記録がありません。';
    b.type='button';b.className='btn btn-ghost';b.textContent=r.count?'この児童の記録を開く':'この児童の記録を入力する';
    b.onclick=()=>{
      if(locked){toast('保存状態を確認してください',true);return;}
      if(r.cid!==archive.activeClassId){
        if(!confirm(r.classLabel+' の '+archive.activeTerm+' に作業対象を切り替えますか？'))return;
        changeContext(r.cid,archive.activeTerm);
        if(archive.activeClassId!==r.cid)return;
      }
      openWork('record');selectStudent(r.sid);
    };
    row.append(label,count,summary,b);list.append(row);
  }
}
function renderCoverageClasses(){
  const list=$('coverageClasses');list.replaceChildren();const candidates=C.comparisonClasses(archive);
  $('coverageClassHint').textContent=C.activeClass(archive).year?'同じ年度の学級だけを選択できます。現在の学期を選ぶと各学級の「'+archive.activeTerm+'」を集計します。':'年度未設定の学級は他学級と混ぜず、現在の学級だけを集計します。';
  $('coverageAllClasses').disabled=candidates.length<2;
  for(const c of candidates){
    const b=document.createElement('button');b.type='button';b.textContent=c.label+'（'+(c.id===archive.activeClassId?state.students.length:c.students.length)+'名）';b.setAttribute('aria-pressed',String(coverageClasses.has(c.id)));
    b.onclick=()=>{
      if(coverageClasses.has(c.id)){if(coverageClasses.size===1){toast('少なくとも1学級を選択してください',true);return;}coverageClasses.delete(c.id);}
      else coverageClasses.add(c.id);
      b.setAttribute('aria-pressed',String(coverageClasses.has(c.id)));coverageLimit=60;renderCoverage();
    };list.append(b);
  }
}
$('coverageAllClasses').onclick=()=>{coverageClasses=new Set(C.comparisonClasses(archive).map(c=>c.id));coverageLimit=60;renderCoverage(true);};
$('coverageCurrentClass').onclick=()=>{coverageClasses=new Set([archive.activeClassId]);coverageLimit=60;renderCoverage(true);};
$('homeCoverage').onclick=()=>switchTab('dashboard');
$('coverageBack').onclick=()=>switchTab('home');
$('coverageMore').onclick=()=>{coverageLimit+=60;renderCoverage();};
$('coverageUnit').oninput=()=>{coverageFilters.unit=$('coverageUnit').value;coverageLimit=60;renderCoverage();};
$('coverageClear').onclick=()=>{resetCoverage();renderCoverage(true);};
function exportCoverage(download){
  if(locked){toast('保存状態を確認してください',true);return;}
  try{
    const report=C.observationTSV(archive,state,coverageFilters,coverageIds(),coverageExportMode);
    if(!report.rows){toast('出力対象がありません',true);return;}
    const classNames=C.comparisonClasses(archive).filter(c=>coverageClasses.has(c.id)).map(c=>C.className(c)).join('、');
    const type=coverageExportMode==='counts'?'児童別件数（氏名を含む）':'観察記録（氏名・記録本文を含む）';
    if(!confirm(classNames+'／'+(coverageFilters.scope==='現在の学期'?archive.activeTerm:'全学期')+'／教科：'+coverageFilters.subject+'／観点：'+coverageFilters.viewpoint+'／単元：'+(coverageFilters.unit||'すべて')+'／'+type+' '+report.rows+'行を'+(download?'TSVファイルに保存':'クリップボードへコピー')+'します。学校指定の安全な保存先・転記先に限定しますか？'))return;
    if(download){
      const blob=new Blob(['\ufeff',report.text],{type:'text/tab-separated-values;charset=utf-8'}),url=URL.createObjectURL(blob),a=document.createElement('a');
      a.href=url;a.download='shoken_observation_'+(coverageExportMode==='counts'?'counts_':'records_')+today().replace(/\//g,'')+'.tsv';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),3000);toast('Excel用TSVのダウンロードを開始しました');
    }else copyText(report.text,'Excel用の観察記録一覧');
  }catch(e){toast(e.message||'出力に失敗しました',true);}
}
$('coverageCopy').onclick=()=>exportCoverage(false);
$('coverageDownload').onclick=()=>exportCoverage(true);
function resetCompletion(){
  completionClasses=new Set([archive.activeClassId]);completionSlots=new Set([activeSlot]);
  completionTerm=archive.activeTerm;completionMode='done';completionLimit=60;
}
function completionOptions(){return {term:completionTerm,classIds:[...completionClasses],slotIds:[...completionSlots],mode:completionMode};}
function openCompletionRow(r){
  if(locked||saveFailed){toast('保存状態を確認してから所見を開いてください',true);return;}
  try{ensureStorageUnchanged(storedBaseline);}catch(e){
    locked=true;saveFailed=true;lockReason='保存停止中：別の操作で保存内容が変更されました。上書きを停止しました。';storageMessage(lockReason,true);renderCompletion();return;
  }
  const target=C.comparisonClasses(archive).find(c=>c.id===r.cid);
  if(!target||!target.students.some(s=>s.id===r.sid)||!C.terms.includes(r.term)||!C.slots.includes(r.slot)){toast('対象が変わりました。一覧を更新してください',true);renderCompletion(true);return;}
  const contextChanged=archive.activeClassId!==r.cid||archive.activeTerm!==r.term,different=contextChanged||activeSlot!==r.slot;
  if(different&&!confirm(C.className(target)+'／'+r.term+'／'+C.slotLabel(r.slot)+'／'+r.name+' の所見を開きますか？'))return;
  // Reuse the normal guarded context switch, then project the exact comment slot.
  if(contextChanged){changeContext(r.cid,r.term);if(locked||saveFailed||archive.activeClassId!==r.cid||archive.activeTerm!==r.term)return;}
  resetTransient();C.commitView(archive,state);activeSlot=r.slot;state=C.project(archive,activeSlot);
  if(!state.students.some(s=>s.id===r.sid)){toast('対象児童が見つかりません',true);return;}
  selectedId=r.sid;workMode='finish';category='その他';filter='all';$('studentSearch').value='';
  document.querySelectorAll('[data-filter]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.filter==='all')));
  switchTab('create');fillRoster();renderAll();renderMode();
  $('shokenDraft').scrollIntoView({block:'center',inline:'nearest'});
}
function renderCompletion(reset=false){
  const owner=archive.activeClassId+'|'+archive.activeTerm+'|'+activeSlot;
  if(owner!==completionOwner){completionOwner=owner;resetCompletion();reset=true;}
  const candidates=C.comparisonClasses(archive);
  if([...completionClasses].some(id=>!candidates.some(c=>c.id===id))||!completionClasses.size){resetCompletion();reset=true;}
  if(reset){
    const multi=(id,items,selected,label)=>{
      const list=$(id);list.replaceChildren();
      for(const item of items){const b=document.createElement('button');b.type='button';b.textContent=label(item);b.setAttribute('aria-pressed',String(selected.has(item)));
        b.onclick=()=>{if(selected.has(item)){if(selected.size===1){toast('少なくとも1項目を選択してください',true);return;}selected.delete(item);}else selected.add(item);b.setAttribute('aria-pressed',String(selected.has(item)));completionLimit=60;renderCompletion();};list.append(b);}
    };
    multi('completionClasses',candidates.map(c=>c.id),completionClasses,id=>candidates.find(c=>c.id===id).label);
    multi('completionSlots',C.slots,completionSlots,C.slotLabel);
    buttonGroup('completionTerms',C.terms,completionTerm,v=>{completionTerm=v;completionLimit=60;for(const b of $('completionTerms').children)b.setAttribute('aria-pressed',String(b.textContent===v));renderCompletion();});
    buttonGroup('completionModes',['完成のみ','未完成のみ','すべて'],completionMode==='done'?'完成のみ':completionMode==='unfinished'?'未完成のみ':'すべて',v=>{
      completionMode=v==='完成のみ'?'done':v==='未完成のみ'?'unfinished':'all';completionLimit=60;
      for(const b of $('completionModes').children)b.setAttribute('aria-pressed',String(b.textContent===v));renderCompletion();
    });
  }
  $('completionYear').textContent=(C.activeClass(archive).year||'年度未設定')+' ／ '+completionTerm+' ／ '+completionClasses.size+'学級・'+completionSlots.size+'所見欄';
  $('completionAllClasses').disabled=candidates.length<2;
  const summary=$('completionClassRows'),list=$('completionRows');summary.replaceChildren();list.replaceChildren();
  let q;try{q=C.completionReport(archive,completionOptions());}catch(e){
    for(const id of ['completionDone','completionDraft','completionNone'])$(id).textContent='—';
    $('completionStatus').textContent=e.message;$('completionCopy').disabled=true;$('completionDownload').disabled=true;$('completionMore').hidden=true;return;
  }
  $('completionDone').textContent=q.counts.done+' / '+q.total;$('completionDraft').textContent=q.counts.draft+'件';$('completionNone').textContent=q.counts.none+'件';
  for(const c of q.classes){
    const row=document.createElement('section');row.className='completion-class';const title=document.createElement('strong');title.textContent=c.label+'：完成 '+c.done+'/'+c.total;row.append(title);
    for(const x of c.bySlot){const line=document.createElement('p');line.className='hint';line.textContent=C.slotLabel(x.slot)+'　完成 '+x.done+'/'+x.total+'　下書き '+x.draft+'　未作成 '+x.none;row.append(line);}summary.append(row);
  }
  const labels={done:'完成',draft:'下書き',none:'未作成'};
  for(const r of q.rows.slice(0,completionLimit)){
    const row=document.createElement('article');row.className='coverage-row';
    const label=document.createElement('strong'),status=document.createElement('span'),detail=document.createElement('p');
    label.textContent=r.classLabel+' ／ '+(r.num?r.num+'番 ':'')+r.name;status.className='coverage-count';status.textContent=labels[r.status];detail.className='hint';detail.textContent=r.term+' ／ '+C.slotLabel(r.slot);const b=document.createElement('button');b.type='button';b.className='btn btn-ghost';b.textContent=r.status==='none'?'この所見を作成する':'この所見を開く';b.disabled=locked||saveFailed;b.onclick=()=>openCompletionRow(r);row.append(label,status,detail,b);list.append(row);
  }
  if(!q.rows.length){const p=document.createElement('p');p.className='hint';p.textContent='該当する所見はありません。条件を切り替えてください。';list.append(p);}
  $('completionStatus').textContent='出力・表示対象：'+q.rows.length+'行（'+Math.min(completionLimit,q.rows.length)+'行表示）。氏名と本文を含みます。'+(saveFailed?' 現在のページ内の変更が未保存の場合があります。':'');
  $('completionMore').hidden=q.rows.length<=completionLimit;
  $('completionCopy').disabled=!q.rows.length||locked||saveFailed;$('completionDownload').disabled=!q.rows.length||locked||saveFailed;
}
$('homeCompletion').onclick=()=>switchTab('completion');
$('completionBack').onclick=()=>switchTab('home');
$('completionAllClasses').onclick=()=>{completionClasses=new Set(C.comparisonClasses(archive).map(c=>c.id));completionLimit=60;renderCompletion(true);};
$('completionReset').onclick=()=>{resetCompletion();renderCompletion(true);};
$('completionMore').onclick=()=>{completionLimit+=60;renderCompletion();};
function exportCompletion(download){
  if(locked||saveFailed){toast('保存状態を確認してください',true);return;}
  try{
    const report=C.completionTSV(archive,completionOptions());if(!report.rows){toast('出力対象がありません',true);return;}
    const names=C.comparisonClasses(archive).filter(c=>completionClasses.has(c.id)).map(c=>C.className(c)).join('、'),labels=C.slots.filter(k=>completionSlots.has(k)).map(C.slotLabel).join('、');
    if(!confirm(names+'／'+completionTerm+'／'+labels+'／'+(completionMode==='done'?'完成のみ':completionMode==='unfinished'?'未完成のみ':'すべて')+' '+report.rows+'行。氏名・所見本文を'+(download?'平文TSVに保存':'クリップボードにコピー')+'します。学校指定の保存・転記先に限定しますか？'))return;
    if(download){const url=URL.createObjectURL(new Blob(['\ufeff',report.text],{type:'text/tab-separated-values;charset=utf-8'})),a=document.createElement('a');a.href=url;a.download='shoken_completion_'+today().replace(/\//g,'')+'.tsv';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),3000);toast('所見TSVのダウンロードを開始しました');}
    else copyText(report.text,'所見一覧');
  }catch(e){toast(e.message||'出力できませんでした',true);}
}
$('completionCopy').onclick=()=>exportCompletion(false);
$('completionDownload').onclick=()=>exportCompletion(true);
function renderHome(){
  renderContext();const total=state.students.length,done=state.students.filter(s=>C.status(scopedStudent(s))==='done').length;
  $('homeProgress').textContent=total?'完成 '+done+' / '+total+'名':'名簿未登録';
  $('homeProgressBar').max=total||1;$('homeProgressBar').value=done;$('homeProgressBar').hidden=!total;
  $('tab-home').dataset.empty=String(!total);
  $('homeNext').textContent=total?(done===total?'全員の所見が完成しました':'あと '+(total-done)+'名。記録・所見を続けられます。'):'初めての利用は名簿登録から';
  const order=C.homeOrder(state.students),key=order.join('|');
  if(homeLayout!==key){$('homeActions').replaceChildren(...order.map(id=>$(id)));homeLayout=key;}
  for(const id of order)$(id).dataset.primary=String(id===order[0]);
}
function renderMode(){
  const recording=workMode==='record';
  $('recordPanel').hidden=!recording;$('shokenPanel').hidden=recording;
  $('toFinish').hidden=!recording;$('useMemos').hidden=recording;
  $('recordMode').setAttribute('aria-pressed',String(recording));$('finishMode').setAttribute('aria-pressed',String(!recording));
  renderDone();
}
function openWork(mode){
  workMode=mode;
  if(!state.students.length){switchTab('roster');toast('先に児童名簿を登録してください');return;}
  if(!cur())selectedId=state.students[0].id;
  switchTab('create');renderEditor();renderMode();
}
$('homeRecord').onclick=()=>openWork('record');$('homeFinish').onclick=()=>openWork('finish');
$('homeRoster').onclick=()=>switchTab('roster');$('homeExport').onclick=()=>switchTab('export');$('homeSettings').onclick=()=>switchTab('settings');$('homeReview').onclick=()=>switchTab('review');$('goReview').onclick=()=>switchTab('review');
$('recordMode').onclick=()=>openWork('record');$('finishMode').onclick=()=>openWork('finish');$('toFinish').onclick=()=>openWork('finish');
function fillRoster(){$('rosterInput').value=state.students.map(s=>(s.num?s.num+' ':'')+s.name).join('\n');}
$('rosterSaveBtn').onclick=()=>{
  try{
    const parsed=C.parseRoster($('rosterInput').value);
    const r=C.reconcile(state.students,parsed,uid);
    const changed=r.students.filter(s=>{const prev=state.students.find(x=>x.id===s.id);return prev&&(prev.name!==s.name||prev.num!==s.num);});
    if((r.removed.length||changed.length)&&!confirm('名簿の変更：削除 '+r.removed.length+'名（この学級の全学期の記録・完成文も削除）、氏名・番号変更 '+changed.length+'名。必要なら先にJSONバックアップを保存してください。更新しますか？'))return;
    resetTransient();state.students=r.students;selectedId=state.students.some(s=>s.id===selectedId)?selectedId:state.students[0]?.id??null;
    workMode='record';const ok=persist();fillRoster();renderAll();switchTab('create');savedMessage(state.students.length+'名を登録しました',ok);
  }catch(e){toast(e.message||'名簿を確認してください',true);}
};
function selectedMemos(s){if(!checks.has(s.id))checks.set(s.id,new Set(C.slotMemos(s,activeSlot).map(m=>m.id)));return checks.get(s.id);}
function markChanged(s){s.done=false;results.delete(s.id);undos.delete(s.id);if(activeRequest?.sid===s.id)cancelAI();}
function renderProgress(){$('totalCount').textContent=state.students.length;$('doneCount').textContent=state.students.filter(s=>C.status(scopedStudent(s))==='done').length;renderHome();}
const labels={done:'完成',draft:'作業中',none:'未記録'};
function renderChips(){
  const list=$('chips');list.replaceChildren();$('emptyRoster').hidden=state.students.length>0;
  const q=$('studentSearch').value.normalize('NFKC').replace(/\s+/g,'').toLowerCase();
  const shown=state.students.filter(s=>(filter==='all'||C.status(scopedStudent(s))===filter)&&(!q||(s.num+' '+s.name).normalize('NFKC').replace(/\s+/g,'').toLowerCase().includes(q)));
  $('filterCount').textContent=state.students.length?shown.length+' / '+state.students.length+'名':''; 
  for(const s of shown){
    const st=C.status(scopedStudent(s)),b=document.createElement('button');b.type='button';b.className='chip'+(s.id===selectedId?' sel':'')+(st==='done'?' done':st==='draft'?' has-memo':'');
    b.setAttribute('aria-pressed',String(s.id===selectedId));
    b.innerHTML=(s.num?'<span class="num">'+esc(s.num)+'</span>':'')+'<span>'+esc(s.name)+'</span><span class="chip-status">'+labels[st]+'</span>';
    b.onclick=()=>selectStudent(s.id);list.append(b);
  }
}
$('studentSearch').oninput=renderChips;
$('studentFilters').addEventListener('click',e=>{const b=e.target.closest('[data-filter]');if(!b)return;filter=b.dataset.filter;document.querySelectorAll('[data-filter]').forEach(x=>x.setAttribute('aria-pressed',String(x===b)));renderChips();});
function selectStudent(id){
  if(id===selectedId)return;
  closeTagEdit();abortVoice();cancelAI();closePreview();selectedId=id;category='その他';renderChips();renderEditor();
}
function adjacent(delta){const i=state.students.findIndex(s=>s.id===selectedId),s=state.students[i+delta];if(s)selectStudent(s.id);}
$('prevStudent').onclick=()=>adjacent(-1);$('nextStudent').onclick=()=>adjacent(1);
$('nextUnfinished').onclick=()=>{
  const i=state.students.findIndex(s=>s.id===selectedId);
  const ordered=[...state.students.slice(i+1),...state.students.slice(0,i)];
  const s=ordered.find(s=>C.status(scopedStudent(s))!=='done');if(s)selectStudent(s.id);else toast('ほかに未完成の児童はいません');
};
function updateRecordTagSummary(s){
  const tags=C.observationTags(s.pendingTags),label=C.tagLabel({tags});
  $('recordTagsSummary').textContent='教科・単元・観点（任意）'+(label?'：'+label:'：未分類');
}
function setRecordTags(s,tags){
  const t=C.observationTags(tags);if(Object.keys(t).length)s.pendingTags=t;else delete s.pendingTags;
  updateRecordTagSummary(s);return persist();
}
function renderCategories(){
  buttonGroup('memoCategories',C.categories,category,v=>{category=v;for(const b of $('memoCategories').children)b.setAttribute('aria-pressed',String(b.textContent===v));});
  const s=cur();if(!s)return;
  const tags=C.observationTags(s.pendingTags),preset=C.observationTags(state.settings.recordPreset);
  updateRecordTagSummary(s);$('memoUnit').value=tags.unit||'';renderNamedPresetButtons(s);
  $('applyRecordPreset').hidden=!Object.keys(preset).length;
  $('applyRecordPreset').textContent='よく使う設定：'+C.tagLabel({tags:preset})+' を適用';
  const choose=(id,key,value)=>{
    const t=C.observationTags({...s.pendingTags,[key]:value});
    setRecordTags(s,t);
    for(const b of $(id).children)b.setAttribute('aria-pressed',String(b.textContent===value));
  };
  buttonGroup('memoSubjects',C.subjects,tags.subject||'未分類',v=>choose('memoSubjects','subject',v));
  buttonGroup('memoViewpoints',C.viewpoints,tags.viewpoint||'未分類',v=>choose('memoViewpoints','viewpoint',v));
}
$('memoUnit').oninput=()=>{
  const s=cur();if(!s)return;
  try{setRecordTags(s,{...s.pendingTags,unit:$('memoUnit').value});}catch(e){toast(e.message,true);}
};
function applyPreset(s,preset,replace=false){
  if(!s||!Object.keys(preset).length||locked||s.id!==cur()?.id)return;
  const current=C.observationTags(s.pendingTags),next=replace?C.observationTags(preset):{...current,...preset};
  if(Object.keys(current).some(k=>next[k]!==current[k])&&!confirm('現在入力中の教科・単元・観点を、保存した設定で変更しますか？'))return;
  const ok=setRecordTags(s,next);renderCategories();savedMessage('入力中の記録に設定を適用しました',ok);
}
$('applyRecordPreset').onclick=()=>applyPreset(cur(),C.observationTags(state.settings.recordPreset));
function renderNamedPresetButtons(s){const list=$('namedPresetButtons');list.replaceChildren();for(const p of state.settings.recordPresets||[]){const b=document.createElement('button');b.type='button';b.className='btn btn-green-outline';b.textContent=p.name+'：'+C.tagLabel({tags:p.tags});b.onclick=()=>applyPreset(s,p.tags,true);list.append(b);}list.hidden=!list.children.length;}
function closeTagEdit(){
  tagEdit=null;const d=$('tagEditDialog');if(d.open)d.close();$('tagEditText').textContent='';$('tagEditUnit').value='';
}
function openTagEdit(s,m){
  if(locked||cur()?.id!==s.id||!s.memos.includes(m)){toast('対象の記録を確認してください',true);return;}
  abortVoice();cancelAI();closePreview();closeTagEdit();
  tagEdit={context:archive.activeClassId+'|'+archive.activeTerm,sid:s.id,mid:m.id,original:JSON.stringify(m),category:m.category,tags:C.observationTags(m.tags)};
  $('tagEditContext').textContent=contextLabel()+' ／ '+studentLabel(s.id)+' ／ '+m.date;
  $('tagEditText').textContent=m.text;$('tagEditUnit').value=tagEdit.tags.unit||'';
  const select=(id,key,value)=>{if(!tagEdit)return;if(key==='category')tagEdit.category=value;else tagEdit.tags=C.observationTags({...tagEdit.tags,[key]:value});for(const b of $(id).children)b.setAttribute('aria-pressed',String(b.textContent===value));};
  buttonGroup('tagEditCategories',C.categories,m.category,v=>select('tagEditCategories','category',v));
  buttonGroup('tagEditSubjects',C.subjects,tagEdit.tags.subject||'未分類',v=>select('tagEditSubjects','subject',v));
  buttonGroup('tagEditViewpoints',C.viewpoints,tagEdit.tags.viewpoint||'未分類',v=>select('tagEditViewpoints','viewpoint',v));
  $('tagEditDialog').showModal();
}
$('tagEditCancel').onclick=closeTagEdit;
$('tagEditDialog').addEventListener('cancel',e=>{e.preventDefault();closeTagEdit();});
$('tagEditSave').onclick=()=>{
  const job=tagEdit,s=cur(),m=s?.memos.find(x=>x.id===job?.mid);
  if(!job||locked||!s||!m||job.sid!==s.id||job.context!==archive.activeClassId+'|'+archive.activeTerm||job.original!==JSON.stringify(m)){closeTagEdit();toast('対象が変わりました。再度記録を開いてください',true);return;}
  try{
    const next=C.recategorizeMemo(m,job.category,{...job.tags,unit:$('tagEditUnit').value});
    if(JSON.stringify(next)===job.original){closeTagEdit();return;}
    if(s.done&&!confirm('完成済みの所見があります。分類変更後は作業中に戻し、所見を再確認しますか？'))return;
    s.memos=s.memos.map(x=>x.id===m.id?next:x);markChanged(s);const ok=persist();closeTagEdit();renderEditor();renderProgress();renderChips();savedMessage('この記録の分類を更新しました（本文・日付は変更なし）',ok);
  }catch(e){toast(e.message||'分類を確認してください',true);}
};
function renderDone(){
  const s=cur();if(!s)return;const done=C.status(scopedStudent(s))==='done';
  $('doneBtn').classList.toggle('on',done);$('doneBtn').textContent=done?'完成 ✓':'作業中';$('doneBtn').setAttribute('aria-pressed',String(done));$('doneBtn').hidden=workMode==='record';$('doneBtn').disabled=!done;
  const reason=done?'確認済み。編集すると作業中に戻ります。':s.pending.trim()?'入力途中の記録を保存してから完成にしてください。':!s.shoken.trim()?'所見の下書きを入力してください。':voice?'音声認識を停止してください。':'事実・児童・表記・字数を確認してください。';
  $('finishReason').textContent=reason;$('completeDraft').textContent=done?'完成済み ✓':'確認して完成にする';$('completeDraft').disabled=done||!s.shoken.trim()||!!s.pending.trim()||!!voice;
}
function renderResult(){
  const s=cur(),r=s&&results.get(s.id);$('resultCard').hidden=!r;
  $('resultText').textContent=r||'';$('resultCount').textContent=C.count(r||'');$('undoRow').hidden=!(s&&undos.has(s.id));
}
function renderEditor(){
  const s=cur();$('editor').hidden=!s;if(!s)return;
  $('stuName').textContent=s.name;$('stuNum').textContent=s.num?s.num+'番':'';
  $('inputArea').value=s.pending;$('shokenDraft').value=s.shoken;$('interim').textContent='';
  const i=state.students.indexOf(s);$('prevStudent').disabled=i<=0;$('nextStudent').disabled=i>=state.students.length-1;
  renderDone();renderCategories();renderMemos();renderPreview();renderCount();renderMask();renderResult();updateMode();renderMic();renderMode();renderTimeline();
}
function renderMask(){
  const s=cur(),r=C.mask($('inputArea').value,C.knownStudents(archive,state),s?.id);
  $('maskInfo').textContent=r.count?'推敲前に自動マスク候補 '+r.count+'件（要確認）':'外部利用前に個人情報を確認';
}
function renderCount(){
  $('oneDraftIssues').replaceChildren();$('oneDraftIssues').hidden=true;
  const n=C.count($('shokenDraft').value),target=state.settings.targetChars,lo=Math.ceil(target*.85),hi=Math.floor(target*1.15);
  $('charNow').textContent=n;$('charTarget').textContent=target;$('draftKind').textContent=C.slotLabel(activeSlot)+' ／ '+effectiveSettings().kind+' ／ '+state.settings.tone+' ／ 目標 '+target+'字';
  const r=n===0?'empty':n<lo?'under':n>hi?'over':'ok';
  $('rangeLabel').textContent=r==='empty'?'未入力':r==='under'?'目安まであと '+(lo-n)+'字':r==='over'?'目安を '+(n-hi)+'字超過':'目安内';
  $('charNow').closest('.charcount').dataset.range=r;
}
function setPending(value){
  const s=cur();if(!s)return;s.pending=value;markChanged(s);persist();renderMask();renderDone();renderProgress();renderChips();renderResult();
}
$('inputArea').oninput=()=>setPending($('inputArea').value);
$('addMemoBtn').onclick=()=>{
  const s=cur();if(!s)return;
  if(voice){toast('音声認識を停止してからメモに追加してください',true);return;}
  const text=s.pending.trim();if(!text){toast('記録する内容を入力してください',true);return;}
  const set=selectedMemos(s),tags=C.observationTags(s.pendingTags),m={id:uid(),date:today(),text,category,...(Object.keys(tags).length?{tags}:{})};s.memos.push(m);if(C.slotMemos(s,activeSlot).includes(m))set.add(m.id);s.pending='';delete s.pendingTags;markChanged(s);
  const ok=persist();renderEditor();renderChips();renderProgress();savedMessage('メモに追加しました',ok);
};
function renderMemos(){
  const s=cur(),list=$('memoList');list.replaceChildren();if(!s)return;
  const set=selectedMemos(s),eligibleIds=new Set(C.slotMemos(s,activeSlot).map(m=>m.id));
  if(!s.memos.length){const d=document.createElement('div');d.className='memo-empty';d.textContent='音声または手入力で、気付いたことを記録しましょう。';list.append(d);}
  for(const m of [...s.memos].reverse()){
    const eligible=eligibleIds.has(m.id),d=document.createElement('div');d.className='memo-item'+(eligible&&set.has(m.id)?' checked':'');
    d.innerHTML='<div class="memo-header"><label><input type="checkbox" '+(eligible&&set.has(m.id)?'checked':'')+(eligible?'':' disabled')+'><span class="memo-date">'+esc(m.date)+'<br>'+esc(m.category)+(C.tagLabel(m)?'<br>'+esc(C.tagLabel(m)):'')+'</span><span class="memo-preview">'+esc(m.text.slice(0,70))+(m.text.length>70?'…':'')+'</span></label><button type="button" class="memo-del">削除</button></div><details><summary>全文・編集</summary><textarea aria-label="記録メモの編集">'+esc(m.text)+'</textarea><button type="button" class="memo-save">変更を保存</button><button type="button" class="memo-tags">教科・単元・観点を変更</button></details>';
    d.querySelector('input').onchange=e=>{if(e.target.checked)set.add(m.id);else set.delete(m.id);d.classList.toggle('checked',e.target.checked);invalidateSuggestion(s);renderPreview();};
    d.querySelector('.memo-tags').onclick=()=>openTagEdit(s,m);
    d.querySelector('.memo-del').onclick=()=>{if(!confirm('この記録を削除しますか？'))return;s.memos=s.memos.filter(x=>x.id!==m.id);set.delete(m.id);markChanged(s);const ok=persist();renderEditor();renderProgress();renderChips();savedMessage('記録を削除しました',ok);};
    d.querySelector('.memo-save').onclick=()=>{const value=d.querySelector('textarea').value.trim();if(!value){toast('空の記録は保存できません',true);return;}m.text=value;markChanged(s);const ok=persist();renderEditor();renderProgress();renderChips();savedMessage('記録を更新しました',ok);};
    list.append(d);
  }
}
function invalidateSuggestion(s){results.delete(s.id);cancelAI();renderResult();}
function chosen(s){const set=selectedMemos(s);return C.slotMemos(s,activeSlot).filter(m=>set.has(m.id));}
function renderPreview(){
  const s=cur();if(!s)return;const ms=chosen(s);$('selectHint').textContent=ms.length+'/'+C.slotMemos(s,activeSlot).length+'件選択';
  $('checkedMeta').textContent=ms.length?ms.length+'件の記録を選択中':'記録を選択、または下書きを直接入力';
  $('checkedPreview').textContent=ms.length?ms.map(m=>'【'+[m.date,m.category,C.tagLabel(m)].filter(Boolean).join('・')+'】\n'+m.text).join('\n\n'):'選択した記録がここに表示されます';
  $('checkedPreview').classList.toggle('empty',!ms.length);
}
function setAll(on){const s=cur();if(!s)return;checks.set(s.id,new Set(on?C.slotMemos(s,activeSlot).map(m=>m.id):[]));invalidateSuggestion(s);renderMemos();renderPreview();}
$('selectAllMemos').onclick=()=>setAll(true);$('clearMemos').onclick=()=>setAll(false);
function saveDraft(s,value){s.shoken=value;markChanged(s);const ok=persist();$('shokenDraft').value=value;renderDone();renderCount();renderResult();renderChips();renderProgress();return ok;}
$('useMemos').onclick=()=>{const s=cur();if(!s)return;const text=chosen(s).map(m=>m.text).join('\n');if(!text){toast('記録を選択してください',true);return;}if(s.shoken.trim()&&!confirm('現在の下書きを選択メモで置き換えますか？'))return;const previous=s.shoken,ok=saveDraft(s,text);undos.set(s.id,previous);renderResult();savedMessage('下書きに移しました',ok);};
$('shokenDraft').oninput=()=>{const s=cur();if(!s)return;s.shoken=$('shokenDraft').value;markChanged(s);persist();renderDone();renderCount();renderResult();renderProgress();renderChips();};
$('doneBtn').onclick=()=>{
  const s=cur();if(!s)return;
  if(s.done)s.done=false;
  else{if(!s.shoken.trim()){toast('完成文が空欄です',true);return;}if(s.pending.trim()||voice){toast('未記録の入力をメモに追加し、音声入力を停止してください',true);return;}if(!confirm('文章の事実・児童の取り違え・表記・字数を確認しましたか？'))return;s.done=true;}
  const ok=persist();renderDone();renderProgress();renderChips();savedMessage(s.done?'完成にしました':'作業中に戻しました',ok);
};
$('completeDraft').onclick=()=>$('doneBtn').onclick();
$('copyDraft').onclick=()=>{const s=cur();if(s?.shoken.trim())copyText(s.shoken,'完成文');else toast('所見が空欄です',true);};
const SR=window.SpeechRecognition||window.webkitSpeechRecognition;
function isOnline(){return navigator.onLine!==false;}
function renderMic(){
  $('micBtn').disabled=!SR||!cur()||!isOnline();$('micBtn').classList.toggle('rec',!!voice&&!voice.stopping);$('micBtn').setAttribute('aria-pressed',String(!!voice&&!voice.stopping));
  $('micLabel').textContent=!isOnline()?'オフライン：手入力で記録できます':!SR?'音声認識非対応・手入力できます':voice?(voice.stopping?'停止処理中…':'音声認識中… タップして停止'):'タップして話す';
  $('micLabel').classList.toggle('rec',!!voice&&!voice.stopping);$('micAction').textContent=voice?(voice.stopping?'停止処理中':'話すのを止める'):'話して記録する';renderDone();
}
function abortVoice(){
  const v=voice;voice=null;if(v){try{v.rec.abort();}catch(e){}}$('interim').textContent='';renderMic();
}
function startVoice(){
  const s=cur();if(!s||!SR||!isOnline())return;
  if(!voiceAllowed){if(!confirm('音声認識はブラウザ・OSにより外部サーバーに音声を送信する場合があります。実名や識別情報を話さず、学校の利用ルールに従って使用しますか？'))return;voiceAllowed=true;}
  try{
    const rec=new SR(),v={sid:s.id,rec,stopping:false};voice=v;
    rec.lang='ja-JP';rec.continuous=true;rec.interimResults=true;rec.maxAlternatives=1;
    rec.onresult=e=>{if(voice!==v||selectedId!==v.sid)return;let interim='',final='';for(let i=e.resultIndex;i<e.results.length;i++){const r=e.results[i];if(r.isFinal)final+=r[0].transcript;else interim+=r[0].transcript;}if(final.trim()){$('inputArea').value+=final;setPending($('inputArea').value);}$('interim').textContent=interim;};
    rec.onend=()=>{if(voice!==v)return;voice=null;$('interim').textContent='';renderMic();};
    rec.onerror=e=>{if(voice!==v)return;voice=null;$('interim').textContent='';renderMic();toast(e.error==='not-allowed'?'マイクの許可を確認してください':'音声認識を停止しました。手入力または再試行ができます。',true);};
    rec.start();renderMic();
  }catch(e){abortVoice();toast('音声認識を開始できません。手入力をご利用ください。',true);}
}
$('micBtn').onclick=()=>{if(!voice){startVoice();return;}if(voice.stopping)return;voice.stopping=true;renderMic();try{voice.rec.stop();}catch(e){abortVoice();}};
function closePreview(){externalAction=null;const d=$('externalDialog');if(d.open)d.close();$('externalText').value='';$('systemPreview').textContent='';$('externalConsent').checked=false;$('externalApprove').disabled=true;}
function preview(text,{title='外部利用前の確認',system='',action,label='確認してコピー'}){
  closePreview();$('externalTitle').textContent=title;$('externalText').value=text;$('systemPreview').textContent=system;$('systemDetails').hidden=!system;$('systemDetails').open=false;$('externalApprove').textContent=label;
  const d=$('externalDialog');if(typeof d.showModal!=='function'){toast('プレビューに対応したブラウザで利用してください',true);return;}
  externalAction=action;d.showModal();
}
$('externalConsent').onchange=()=>{$('externalApprove').disabled=!$('externalConsent').checked;};
$('externalText').oninput=()=>{$('externalConsent').checked=false;$('externalApprove').disabled=true;};
$('externalCancel').onclick=closePreview;$('externalDialog').addEventListener('cancel',e=>{e.preventDefault();closePreview();});
$('externalApprove').onclick=()=>{if(!$('externalConsent').checked||!externalAction)return;const t=$('externalText').value.trim(),fn=externalAction;if(!t){toast('内容が空欄です',true);return;}closePreview();fn(t);};
function maskedSource(s){
  const raw=chosen(s).map(m=>m.text).join('\n')||s.shoken.trim();
  if(!raw)return '';
  const extra=state.settings.extra.trim();
  return '【観察記録・下書き】\n'+C.mask(raw,C.knownStudents(archive,state),s.id).masked+(extra?'\n\n【学校の追加条件】\n'+C.mask(extra,C.knownStudents(archive,state),s.id).masked:'');
}
function updateMode(){
  $('refineBtn').hidden=!sessionKey;$('refineCopyBtn').hidden=false;$('refineCopyBtn').classList.toggle('copy-primary',!sessionKey);$('refineBtn').disabled=!!activeRequest||!isOnline();$('againBtn').disabled=!!activeRequest||!isOnline();$('testKeyBtn').disabled=!isOnline();
  $('refineBtn').classList.toggle('loading',!!activeRequest);$('refineLabel').textContent=activeRequest?'推敲中…':'AIで推敲する';
}
function cancelAI(){const r=activeRequest;activeRequest=null;if(r)r.controller.abort();updateMode();}
async function callApi(body,controller,key){
  const timer=setTimeout(()=>controller.abort(),45000);
  try{
    const res=await fetch('https://api.anthropic.com/v1/messages',{method:'POST',headers:{'content-type':'application/json','x-api-key':key,'anthropic-version':'2023-06-01','anthropic-dangerous-direct-browser-access':'true'},body:JSON.stringify(body),signal:controller.signal,cache:'no-store',referrerPolicy:'no-referrer'});
    if(!res.ok)throw Error(res.status===401?'APIキーを確認してください':res.status===429?'利用制限中です。時間をおいて再試行してください':'AIとの通信に失敗しました（HTTP '+res.status+'）');
    return await res.json();
  }finally{clearTimeout(timer);}
}
function refine(){
  const s=cur();if(!s||!sessionKey||activeRequest||!isOnline())return;
  if(voice){toast('音声認識を停止してから推敲してください',true);return;}
  const raw=maskedSource(s);if(!raw){toast('記録を選択するか下書きを入力してください',true);return;}
  const system=C.prompt(effectiveSettings())+(C.slotSubject(activeSlot)?' 対象教科：'+C.slotSubject(activeSlot)+'。他教科の評価を推測しない。':''),sid=s.id,key=sessionKey,model=state.settings.model;
  preview(raw,{title:'Anthropic APIへ送信する内容',system,label:'確認して送信',action:async text=>{
    if(selectedId!==sid||activeRequest||sessionKey!==key)return;
    const r={sid,controller:new AbortController()};activeRequest=r;updateMode();
    try{
      const data=await callApi({model,max_tokens:1200,system,messages:[{role:'user',content:text}]},r.controller,key);
      if(activeRequest!==r||selectedId!==sid)return;
      const out=(Array.isArray(data.content)?data.content:[]).filter(b=>b.type==='text').map(b=>b.text).join('').trim().replace(/^「|」$/g,'');
      if(!out)throw Error('推敲結果が空です');
      results.set(sid,out);renderResult();$('resultCard').scrollIntoView({block:'nearest'});
    }catch(e){if(activeRequest===r)toast(e.name==='AbortError'?'通信がタイムアウトしました':e.message||'推敲に失敗しました',true);}
    finally{if(activeRequest===r){activeRequest=null;updateMode();}}
  }});
}
$('refineBtn').onclick=refine;$('againBtn').onclick=refine;
$('refineCopyBtn').onclick=()=>{
  const s=cur();if(!s)return;const raw=maskedSource(s);if(!raw){toast('記録を選択するか下書きを入力してください',true);return;}
  preview(C.prompt(effectiveSettings())+(C.slotSubject(activeSlot)?' 対象教科：'+C.slotSubject(activeSlot)+'。':'')+'\n\n'+raw,{title:'外部AI用の文章を確認',action:t=>copyText(t,'確認済みの外部AI用文章')});
};
$('applyBtn').onclick=()=>{
  const s=cur(),r=s&&results.get(s.id);if(!r)return;
  if(s.shoken.trim()&&!confirm('現在の下書きを推敲案で置き換えますか？'))return;
  const previous=s.shoken,ok=saveDraft(s,r);undos.set(s.id,previous);renderResult();savedMessage('推敲案を反映しました。事実を確認してください。',ok);
};
$('undoBtn').onclick=()=>{const s=cur();if(!s||!undos.has(s.id))return;const prev=undos.get(s.id),ok=saveDraft(s,prev);savedMessage('反映を取り消しました',ok);};
function fillSettings(){
  presetDraft=C.observationTags(state.settings.recordPreset);$('presetUnit').value=presetDraft.unit||'';$('namedPresetName').value='';renderPresetChoices();renderNamedPresetList();
  $('schoolRules').value=(state.settings.schoolRules||[]).map(r=>r.from+' → '+r.to).join('\n');
  $('schoolRuleCount').textContent=(state.settings.schoolRules||[]).length+'件のルールを保存済み（全学級共通）';
  $('apiKey').value=sessionKey;$('apiKey').type='password';$('modelSel').value=state.settings.model;$('targetChars').value=state.settings.targetChars;$('toneSel').value=state.settings.tone;$('extraInst').value=state.settings.extra;
  buttonGroup('kindChoices',C.kinds,state.settings.kind,v=>{state.settings.kind=v;changeSettings();});
  buttonGroup('modelChoices',['高速・Haiku','高品質・Sonnet'],state.settings.model===C.models[0]?'高速・Haiku':'高品質・Sonnet',v=>{state.settings.model=C.models[v==='高速・Haiku'?0:1];changeSettings();});
  buttonGroup('toneChoices',['です・ます調','である調(常体)'],state.settings.tone,v=>{state.settings.tone=v;changeSettings();});
  buttonGroup('charChoices',[60,80,100,120,150,200,250,300],state.settings.targetChars,v=>{state.settings.targetChars=v;changeSettings();});updateMode();
}
function renderNamedPresetList(){
  const list=$('namedPresetList');list.replaceChildren();
  const rows=state.settings.recordPresets||[];
  $('namedPresetCount').textContent=rows.length+' / 12件';
  for(const p of rows){
    const row=document.createElement('div');row.className='named-preset-row';const title=document.createElement('strong'),load=document.createElement('button'),del=document.createElement('button');
    title.textContent=p.name+' ／ '+C.tagLabel({tags:p.tags});load.type='button';load.className='btn btn-ghost';load.textContent='編集欄に読み込む';
    load.onclick=()=>{presetDraft=C.observationTags(p.tags);$('presetUnit').value=presetDraft.unit||'';$('namedPresetName').value=p.name;renderPresetChoices();};
    del.type='button';del.className='btn btn-ghost';del.textContent='設定を削除';
    del.onclick=()=>{if(locked||!confirm('「'+p.name+'」のプリセットだけを削除しますか？ 記録は変わりません。'))return;state.settings.recordPresets=rows.filter(x=>x.name!==p.name);const ok=persist();clearBatch();renderNamedPresetList();renderCategories();savedMessage('プリセットを削除しました',ok);};
    row.append(title,load,del);list.append(row);
  }
}
$('saveNamedPreset').onclick=()=>{
  try{
    if(locked)throw Error('保存状態を確認してください');
    const name=$('namedPresetName').value.trim(),tags=C.observationTags({...presetDraft,unit:$('presetUnit').value});
    const rows=state.settings.recordPresets||[],existing=rows.findIndex(p=>p.name===name);
    if(existing>=0&&!confirm('同じ名前のプリセットを更新しますか？'))return;
    const next=rows.slice();if(existing>=0)next[existing]={name,tags};else next.push({name,tags});
    state.settings.recordPresets=C.namedPresets(next);const ok=persist();clearBatch();renderNamedPresetList();renderCategories();savedMessage('授業プリセットを保存しました',ok);
  }catch(e){toast(e.message,true);}
};
function renderPresetChoices(){
  const choose=(id,key,value)=>{presetDraft=C.observationTags({...presetDraft,[key]:value});for(const b of $(id).children)b.setAttribute('aria-pressed',String(b.textContent===value));};
  buttonGroup('presetSubjects',C.subjects,presetDraft.subject||'未分類',v=>choose('presetSubjects','subject',v));
  buttonGroup('presetViewpoints',C.viewpoints,presetDraft.viewpoint||'未分類',v=>choose('presetViewpoints','viewpoint',v));
  $('presetStatus').textContent=C.tagLabel({tags:state.settings.recordPreset})?'保存済み：'+C.tagLabel({tags:state.settings.recordPreset}):'よく使う設定は未登録です。';
}
$('savePreset').onclick=()=>{
  try{
    if(locked)throw Error('保存状態を確認してください');
    const next=C.observationTags({...presetDraft,unit:$('presetUnit').value});
    state.settings.recordPreset=next;cancelAI();clearBatch();results.clear();const ok=persist();presetDraft=next;renderPresetChoices();renderCategories();savedMessage('よく使う設定を保存しました',ok);
  }catch(e){toast(e.message,true);}
};
$('clearPreset').onclick=()=>{
  if(!confirm('よく使う設定を解除しますか？ 保存済みの観察記録・入力中の記録は変更しません。'))return;
  presetDraft={};$('presetUnit').value='';$('savePreset').onclick();
};
function changeSettings(){const draftKey=$('apiKey').value;cancelAI();clearBatch();results.clear();persist();fillSettings();$('apiKey').value=draftKey;renderCount();renderResult();}
$('keyToggle').onclick=()=>{$('apiKey').type=$('apiKey').type==='password'?'text':'password';};
$('saveKeyBtn').onclick=()=>{cancelAI();sessionKey=$('apiKey').value.trim();updateMode();toast(sessionKey?'このページ内でAPIキーを使用します':'APIキーを消去しました');};
$('testKeyBtn').onclick=async()=>{
  if(!isOnline()){toast('オフラインです。接続後に試してください',true);return;}const key=$('apiKey').value.trim();if(!key){toast('APIキーを入力してください',true);return;}
  if(!confirm('Anthropic APIに接続確認用の「OK」のみを送信します。児童データは送信しません。API利用料金が発生する場合があります。続けますか？'))return;
  $('testKeyBtn').disabled=true;
  try{await callApi({model:state.settings.model,max_tokens:16,messages:[{role:'user',content:'OK'}]},new AbortController(),key);toast('接続を確認しました。使用するにはキーを設定してください。');}
  catch(e){toast(e.name==='AbortError'?'接続がタイムアウトしました':e.message||'接続に失敗しました',true);}
  finally{$('testKeyBtn').disabled=false;}
};
$('modelSel').onchange=()=>{state.settings.model=$('modelSel').value;changeSettings();};
$('targetChars').onchange=()=>{state.settings.targetChars=Math.max(40,Math.min(400,Math.round(Number($('targetChars').value)||120)));changeSettings();};
$('toneSel').onchange=()=>{state.settings.tone=$('toneSel').value;changeSettings();};
$('extraInst').onchange=()=>{state.settings.extra=$('extraInst').value.slice(0,2000);changeSettings();};
$('saveSchoolRules').onclick=()=>{
  try{
    if(locked)throw Error('保存状態を確認してください');
    const rows=C.parseRules($('schoolRules').value);state.settings.schoolRules=rows;cancelAI();clearBatch();results.clear();
    const ok=persist();fillSettings();renderCount();renderResult();savedMessage(rows.length+'件の表記ルールを保存しました',ok);
  }catch(e){toast(e.message||'表記ルールを確認してください',true);}
};
$('clearSchoolRules').onclick=()=>{
  if(!confirm('学校の表記ルールをすべて削除しますか？ 所見本文は変更しません。'))return;
  $('schoolRules').value='';$('saveSchoolRules').onclick();
};
$('checkOneDraft').onclick=()=>{
  const s=cur();if(!s)return;
  const flags=C.proofText(s.shoken,state.settings,C.knownStudents(archive,state),s.id),list=$('oneDraftIssues');list.replaceChildren();
  for(const issue of flags.length?flags:['設定したルールでは確認候補がありません。事実と内容は先生が確認してください。']){const p=document.createElement('p');p.textContent=issue;list.append(p);}
  list.hidden=false;
};
function resetTransient(){closeTagEdit();closeBackup();abortVoice();cancelAI();closePreview();clearBatch();checks.clear();results.clear();undos.clear();}
$('clearAllBtn').onclick=()=>{
  if(!confirm('すべての名簿・メモ・完成文・APIキーを消去しますか？')||!confirm('この操作は取り消せません。本当に消去しますか？'))return;
  resetTransient();sessionKey='';voiceAllowed=false;activeSlot='legacy';archive=empty();state=C.project(archive,activeSlot);selectedId=null;locked=false;let ok=true;
  try{localStorage.removeItem(KEY);localStorage.removeItem(LEGACY);localStorage.removeItem(OLD);storedBaseline=[null,null,null];lockReason='';}catch(e){ok=false;locked=true;}
  saveFailed=!ok;storageMessage(ok?'端末内データを削除しました':'ブラウザの保存データを削除できません。サイトデータの削除を確認してください。',!ok);
  fillRoster();fillSettings();renderAll();savedMessage('ページ内データを消去しました',ok);
};
async function copyText(text,label){
  try{await navigator.clipboard.writeText(text);toast(label+'をコピーしました');return true;}
  catch(e){const ta=document.createElement('textarea');ta.value=text;ta.style.cssText='position:fixed;opacity:0';document.body.append(ta);ta.select();let ok=false;try{ok=document.execCommand('copy');}catch(e2){}ta.remove();toast(ok?label+'をコピーしました':'コピーできませんでした',!ok);return ok;}
}
function batchContext(){return archive.activeClassId+'|'+archive.activeTerm+'|'+activeSlot;}
function clearBatch(){
  batchEpoch++;batchSession=null;batchRows=[];batchMissing=0;$('batchPaste').value='';$('batchResult').replaceChildren();$('batchStatus').textContent='一括推敲用データをまだ作成していません。';
}
function renderBatch(){
  const list=$('batchResult');list.replaceChildren();
  const eligible=scopedView().students.filter(C.batchEligible).length;
  $('batchEligible').textContent=eligible+'名が対象（完成済み・未保存メモがある児童・空欄は除外。1回最大40名）';
  $('startBatch').disabled=eligible===0||locked;
  $('batchPaste').disabled=!batchSession||batchRows.some(r=>r.applied);$('readBatch').disabled=!batchSession||batchRows.some(r=>r.applied);$('discardBatch').disabled=!batchSession;
  if(!batchSession){$('batchStatus').textContent='先に一括推敲用データを作成・コピーしてください。';return;}
  $('batchStatus').textContent='今回 '+batchSession.items.length+'名分。'+(batchRows.length?'回答 '+batchRows.length+'件／未回答 '+batchMissing+'件':'AIのJSON回答を貼り付けてください。')+'（再読み込み・対象変更で終了）';
  for(const row of batchRows){
    const s=state.students.find(x=>x.id===row.sid),fresh=!locked&&!row.applied&&C.batchFresh(batchSession,row,scopedView(),batchContext());
    const box=document.createElement('article');box.className='review-item';
    const title=document.createElement('h3');title.textContent=row.token+' ／ '+(s?s.num+' '+s.name:'対象児童なし');box.append(title);
    const status=document.createElement('p');status.className='hint';status.textContent=row.applied?'反映済み（作業中）':fresh?'観察事実と児童の対応を確認してください。':'記録・所見・対象が変更されました。再度作成してください。';box.append(status);
    const source=document.createElement('details'),summary=document.createElement('summary'),sourceText=document.createElement('p');
    summary.textContent='照合用：現在の記録・下書き';sourceText.className='review-source';sourceText.textContent=s?[...C.slotMemos(s,activeSlot).map(m=>m.text),s.shoken?'【現在の下書き】\n'+s.shoken:''].filter(Boolean).join('\n\n'):'対象なし';source.open=!row.applied;source.append(summary,sourceText);box.append(source);
    const label=document.createElement('label');label.textContent='推敲案（編集可）';
    const ta=document.createElement('textarea');ta.value=row.text;ta.disabled=!fresh;ta.setAttribute('aria-label',row.token+'の推敲案');label.append(ta);box.append(label);
    const issues=document.createElement('p');issues.className='hint review-issues';
    function check(){const flags=C.proofText(ta.value,state.settings,C.knownStudents(archive,state),row.sid);issues.textContent=C.count(ta.value.trim())+'字'+(flags.length?' ／ '+flags.join('　'):' ／ 形式上の確認候補なし');}
    const consent=document.createElement('label');consent.className='review-consent';const cb=document.createElement('input');cb.type='checkbox';cb.disabled=!fresh;const words=document.createElement('span');words.textContent='この児童の記録と照合し、事実・表記・内容を確認した';consent.append(cb,words);
    const btn=document.createElement('button');btn.type='button';btn.className='btn btn-primary';btn.textContent='この児童の下書きに反映';btn.disabled=true;
    const update=()=>{btn.disabled=!fresh||!cb.checked||!ta.value.trim()||C.count(ta.value)>2000;};
    ta.oninput=()=>{row.text=ta.value;cb.checked=false;check();update();};cb.onchange=update;
    btn.onclick=()=>{
      if(!cb.checked||locked||row.applied||!C.batchFresh(batchSession,row,scopedView(),batchContext())||!ta.value.trim()||C.count(ta.value)>2000){toast('対象・記録・確認状態を見直してください',true);renderBatch();return;}
      const target=state.students.find(x=>x.id===row.sid);if(!target)return;
      if(target.shoken.trim()&&!confirm(target.name+'さんの現在の下書きを置き換えますか？'))return;
      target.shoken=ta.value.trim();row.text=target.shoken;markChanged(target);row.applied=true;
      const ok=persist();renderAll();renderBatch();renderQuality(false);savedMessage('確認した児童の下書きに反映しました',ok);
    };
    check();box.append(issues,consent,btn);list.append(box);
  }
}
$('startBatch').onclick=()=>{
  if(locked){toast('保存状態を確認してください',true);return;}
  if(batchSession&&!confirm('現在の一括推敲セッションを破棄して新しく作成しますか？'))return;
  const batch=C.makeBatch(scopedView(),batchContext(),uid(),C.knownStudents(archive,state)),epoch=++batchEpoch;
  if(!batch.items.length){toast('対象の記録または下書きがありません',true);return;}
  preview((C.slotSubject(activeSlot)?'対象教科：'+C.slotSubject(activeSlot)+'。\n':'')+C.batchPrompt(batch,effectiveSettings()),{title:'一括推敲：外部AI用データの確認',action:async text=>{
    if(locked||epoch!==batchEpoch||batch.context!==batchContext()||!batch.items.every(row=>C.batchFresh(batch,row,scopedView(),batchContext())))return;
    const ok=await copyText(text,'一括推敲用の文章');
    if(ok&&epoch===batchEpoch&&!locked&&activeTab==='review'&&batch.context===batchContext()&&batch.items.every(row=>C.batchFresh(batch,row,scopedView(),batchContext()))){
      batchSession=batch;batchRows=[];batchMissing=0;$('batchPaste').value='';renderBatch();
    }
  }});
};
$('discardBatch').onclick=()=>{if(confirm('今回の未反映の推敲案を破棄しますか？（保存済みの下書きは残ります）')){clearBatch();renderBatch();}};
$('readBatch').onclick=()=>{
  try{
    if(locked)throw Error('保存状態を確認してください');
    if(batchRows.some(r=>r.applied))throw Error('反映済みの回答があります。新しい処理を作成してください');
    const parsed=C.parseBatch($('batchPaste').value,batchSession);
    batchRows=parsed.rows;batchMissing=parsed.missing;renderBatch();toast('児童コードを照合しました。本文はまだ反映していません。');
  }catch(e){batchRows=batchRows.filter(r=>r.applied);renderBatch();toast(e.message||'回答の形式を確認してください',true);}
};
$('batchPaste').oninput=()=>{if(!batchRows.some(r=>r.applied)){batchRows=[];batchMissing=0;renderBatch();}};
function studentLabel(sid){const s=state.students.find(x=>x.id===sid);return s?(s.num?s.num+'番 ':'')+s.name:'対象なし';}
function reviewLink(sid,label){
  const b=document.createElement('button');b.type='button';b.className='btn btn-ghost';b.textContent=label;b.onclick=()=>{openWork('finish');selectStudent(sid);};return b;
}
function renderQuality(run){
  const list=$('qualityResults');list.replaceChildren();$('qualityStatus').textContent='現在の学級・学期だけを端末内で確認します。事実や評価を自動判定しません。';if(!run)return;
  const q=C.proofClass(state,C.knownStudents(archive,state)),flagged=q.rows.filter(r=>r.issues.length);
  $('qualityStatus').textContent='個別の確認候補 '+flagged.length+'名／'+state.students.length+'名。類似比較 '+q.nearScanned+'名（対象 '+q.nearEligible+'名）。';
  function section(title){const d=document.createElement('section'),h=document.createElement('h3');d.className='review-item';h.textContent=title;d.append(h);list.append(d);return d;}
  function line(parent,text){const p=document.createElement('p');p.textContent=text;parent.append(p);}
  if(!state.students.length){line(list,'先に名簿を登録してください。');return;}
  if(q.variations.length){const d=section('クラス内の表記ゆれ候補');for(const v of q.variations)line(d,'「'+v.a+'」 '+v.as+'名 ／ 「'+v.b+'」 '+v.bs+'名。学校の表記ルールに合わせてください。');}
  if(q.exact.length||q.near.length){const d=section('似ている文章の確認候補');
    for(const ids of q.exact){const row=document.createElement('div');row.className='review-pair';line(row,'正規化後の文章が一致（'+ids.length+'名）');for(const id of ids)row.append(reviewLink(id,studentLabel(id)+'を確認'));d.append(row);}
    for(const p of q.near){const row=document.createElement('div');row.className='review-pair';line(row,'文字の並びの類似度 約'+Math.round(p.score*100)+'%（意味の一致ではありません）');row.append(reviewLink(p.a,studentLabel(p.a)+'を確認'),reviewLink(p.b,studentLabel(p.b)+'を確認'));d.append(row);}
    if(q.nearTotal>q.near.length)line(d,'類似候補は上位100組まで表示しています。');
  }
  if(q.nearScanned<q.nearEligible)line(list,'類似比較は処理負荷を抑えるため先頭200名までです。');
  for(const r of flagged){const d=section(studentLabel(r.sid));for(const issue of r.issues)line(d,'・'+issue);d.append(reviewLink(r.sid,'この児童の所見を確認'));}
  if(!flagged.length&&!q.variations.length&&!q.exact.length&&!q.near.length)line(list,'設定したルールでは確認候補がありません。最後は先生が事実と内容を確認してください。');
}
$('runQuality').onclick=()=>renderQuality(true);
function renderExport(){
  const body=$('exportBody');body.replaceChildren();
  if(!state.students.length){body.innerHTML='<tr><td colspan="3">名簿が未登録です。</td></tr>';return;}
  state.students.forEach((s,i)=>{
    const tr=document.createElement('tr'),st=C.status(scopedStudent(s));
    tr.innerHTML='<td class="nm">'+esc(s.num+' '+s.name)+'<span class="st '+(st==='draft'?'has-memo':st)+'">'+labels[st]+'・'+C.token(i)+'</span></td><td>'+esc(s.shoken||'—')+'</td><td><button type="button" class="copy1">そのまま</button> <button type="button" class="copy1m">マスク確認</button></td>';
    tr.querySelector('.copy1').onclick=()=>s.shoken.trim()?copyText(s.shoken,'完成文'):toast('所見が空欄です',true);
    tr.querySelector('.copy1m').onclick=()=>s.shoken.trim()?preview(C.mask(s.shoken,C.knownStudents(archive,state),s.id).masked,{title:'外部利用用の完成文を確認',action:t=>copyText(t,'確認済みの文章')}):toast('所見が空欄です',true);
    body.append(tr);
  });
}
function exportRows(doneOnly){const rows=state.students.filter(s=>!doneOnly||C.status(scopedStudent(s))==='done');if(!rows.length){toast('対象の児童がいません',true);return;}if(!confirm(slotContext()+' の '+rows.length+'名分の氏名と所見をクリップボードにコピーします。学校の指定された保存先に貼り付けてください。'))return;copyText(C.tsv(rows),rows.length+'名分');}
$('copyAllBtn').onclick=()=>exportRows(false);$('copyDoneBtn').onclick=()=>exportRows(true);
function batch(withPrompt){
  const lines=scopedView().students.flatMap((s,i)=>s.memos.length?['【'+C.token(i)+'】\n'+C.mask(s.memos.map(m=>m.text).join('\n'),C.knownStudents(archive,state),s.id).masked]:[]);
  if(!lines.length){toast('記録のある児童がいません',true);return;}
  const extra=state.settings.extra.trim();
  const p=C.prompt(effectiveSettings())+(C.slotSubject(activeSlot)?' 対象教科：'+C.slotSubject(activeSlot)+'。':'')+'\n児童ごとに対応番号を付け、記録を混ぜずに一人ずつ出力してください。'+(extra?'\n追加条件：'+C.mask(extra,C.knownStudents(archive,state),null).masked:'');
  preview((withPrompt?p+'\n\n':'')+lines.join('\n\n'),{title:'一括コピーの内容を確認',action:t=>copyText(t,'確認済みの一括文章')});
}
$('copyMaskedAllBtn').onclick=()=>batch(false);$('copyMaskedWithPromptBtn').onclick=()=>batch(true);
function renderBackupAvailability(){
  const ready=!!B?.available();$('encryptedBackupBtn').disabled=!ready;
  $('backupAvailability').textContent=ready?'暗号化ファイルを推奨します。パスワードを忘れると復元できません。':'暗号化に対応したHTTPS環境・ブラウザを利用してください。従来のJSONは引き続き利用できます。';
}
function closeBackup(){
  backupEpoch++;backupJob=null;backupBusy=false;
  $('backupPassword').value='';$('backupRepeat').value='';$('backupError').textContent='';$('backupSubmit').disabled=false;
  const d=$('backupDialog');if(d.open)d.close();
}
function openBackup(job){
  if(!B?.available()){toast('暗号化にはHTTPS・対応ブラウザが必要です',true);return;}
  closeBackup();backupJob=job;
  const creating=job.mode==='create';$('backupTitle').textContent=creating?'暗号化バックアップを作る':'暗号化バックアップを開く';
  $('backupExplanation').textContent=creating?'全学級・全学期を暗号化します。12文字以上の推測されにくいパスワードを設定し、学校指定の安全な方法で別途保管してください。忘れると復元できません。':'作成時のパスワードを入力してください。復号・データ検証・置き換え確認の後にだけ復元します。';
  $('backupRepeatField').hidden=!creating;$('backupSubmit').textContent=creating?'暗号化して保存':'復号して確認';
  $('backupPassword').setAttribute('autocomplete',creating?'new-password':'current-password');$('backupDialog').showModal();
}
function payloadSnapshot(){
  C.commitView(archive,state);
  return JSON.parse(JSON.stringify({app:'shabette-shoken',version:5,exportedAt:new Date().toISOString(),...archive}));
}
function downloadJSON(value,name){
  const url=URL.createObjectURL(new Blob([JSON.stringify(value,null,2)],{type:'application/json'})),a=document.createElement('a');
  a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),3000);toast('ファイルのダウンロードを開始しました');
}
function currentStorage(){return [localStorage.getItem(KEY),localStorage.getItem(LEGACY),localStorage.getItem(OLD)];}
function ensureStorageUnchanged(baseline){
  if(!Array.isArray(baseline)||JSON.stringify(currentStorage())!==JSON.stringify(baseline))throw Error('読み込み中に端末の保存内容が変わりました。現在のデータを確認してから再試行してください');
}
function restorePayload(j,baseline){
  if(!j||typeof j!=='object'||Array.isArray(j))throw Error('バックアップの形式が不正です');
  if(j.app&&j.app!=='shabette-shoken')throw Error('このアプリのバックアップではありません');
  if(j.version!==undefined&&![1,2,3,4,5].includes(j.version))throw Error('未対応のバックアップバージョンです');
  if(j.version>=4&&j.schemaVersion!==j.version)throw Error('バックアップの保存形式が一致しません');
  const incoming=C.normalizeArchive(j,uid,today());
  ensureStorageUnchanged(baseline);
  if(!confirm('現在の全データを '+incoming.classes.length+'学級分のバックアップで置き換えます。必要なら先に現在のバックアップを保存してください。復元しますか？'))return false;
  ensureStorageUnchanged(baseline);
  // Validate and write first: a quota or access error must not replace the current in-memory archive.
  try{const raw=JSON.stringify(incoming);localStorage.setItem(KEY,raw);storedBaseline=[raw,baseline[1],baseline[2]];lockReason='';}catch(e){throw Error('保存領域に書き込めません。現在のデータは置き換えていません');}
  resetTransient();activeSlot='legacy';archive=incoming;state=C.project(archive,activeSlot);locked=false;saveFailed=false;selectedId=state.students[0]?.id??null;sessionKey='';voiceAllowed=false;
  storageMessage('端末内に保存済み（暗号化なし）');removeLegacy();
  fillRoster();fillSettings();renderAll();savedMessage(incoming.classes.length+'学級を復元しました',true);return true;
}
$('encryptedBackupBtn').onclick=()=>{
  if(locked&&!confirm('保存状態に問題があります。現在のページ内データだけをバックアップしますか？ 元の保存データ全体とは限りません。'))return;
  openBackup({mode:'create',payload:payloadSnapshot()});
};
$('backupCancel').onclick=closeBackup;$('backupDialog').addEventListener('cancel',e=>{e.preventDefault();closeBackup();});
$('backupSubmit').onclick=async()=>{
  const job=backupJob,epoch=backupEpoch;if(!job||backupBusy)return;
  let password=$('backupPassword').value;
  if(job.mode==='create'&&password!==$('backupRepeat').value){$('backupError').textContent='確認用パスワードが一致しません。';return;}
  $('backupPassword').value='';$('backupRepeat').value='';backupBusy=true;$('backupSubmit').disabled=true;$('backupError').textContent='処理中…';
  try{
    if(job.mode==='create'){
      const envelope=await B.encrypt(job.payload,password);password='';
      if(backupEpoch!==epoch||backupJob!==job)return;
      downloadJSON(envelope,'shoken_'+today().replace(/\//g,'')+'.encrypted.json');closeBackup();
    }else{
      const payload=await B.decrypt(job.envelope,password);password='';
      if(backupEpoch!==epoch||backupJob!==job)return;
      if(!restorePayload(payload,job.baseline))closeBackup();
    }
  }catch(e){if(backupEpoch===epoch&&backupJob===job)$('backupError').textContent=e.message||'処理に失敗しました。';}
  finally{password='';if(backupEpoch===epoch&&backupJob===job){backupBusy=false;$('backupSubmit').disabled=false;}}
};
$('downloadBtn').onclick=()=>{
  if(!confirm('暗号化されていないJSONに児童の氏名・記録・下書きを保存します。学校指定の安全な保存先に保管しますか？'+(locked?'（現在のページ内データのみ。元データ全体とは限りません）':'')))return;
  downloadJSON(payloadSnapshot(),'shoken_'+today().replace(/\//g,'')+'.json');
};
$('importBtn').onclick=()=>$('importFile').click();
$('importFile').onchange=async()=>{
  const f=$('importFile').files?.[0];if(!f)return;closeBackup();const epoch=backupEpoch;
  try{
    if(f.size>25*1024*1024)throw Error('25MiB以下のJSONを選択してください');
    const baseline=currentStorage(),j=JSON.parse(await f.text());
    if(epoch!==backupEpoch||activeTab!=='export')return;
    if(j?.format==='shabette-shoken-encrypted'){
      if(!B?.available())throw Error('暗号化に対応したHTTPS環境が必要です');
      B.validateEnvelope(j);openBackup({mode:'restore',envelope:j,baseline});
    }else restorePayload(j,baseline);
  }catch(e){if(epoch===backupEpoch)toast('読み込めません：'+(e.message||'形式が不正です'),true);}
  finally{$('importFile').value='';}
};
function networkChanged(){
  if(!isOnline()){abortVoice();cancelAI();closePreview();}
  renderMic();updateMode();
  $('networkStatus').textContent=isOnline()?'オンライン':'オフライン：手入力・保存・校正・書き出しが利用できます';
  $('networkStatus').dataset.offline=String(!isOnline());
}
window.addEventListener('online',networkChanged);window.addEventListener('offline',networkChanged);
window.addEventListener('beforeunload',e=>{if(saveFailed){e.preventDefault();e.returnValue='';}});
window.addEventListener('pagehide',()=>{closeTagEdit();closeBackup();abortVoice();cancelAI();clearBatch();sessionKey='';$('apiKey').value='';});
window.addEventListener('storage',e=>{if((e.key===KEY||e.key===LEGACY||e.key===OLD||e.key===null)&&!locked){try{ensureStorageUnchanged(storedBaseline);return;}catch(e){}locked=true;saveFailed=true;lockReason='別のタブで保存内容が変わりました。上書きを停止しました。必要ならJSONを保存してから再読み込みしてください。';storageMessage(lockReason,true);}});
function renderAll(){renderProgress();renderChips();renderEditor();renderExport();if(activeTab==='review'){renderBatch();renderQuality(false);}if(activeTab==='dashboard')renderCoverage(true);if(activeTab==='completion')renderCompletion(true);}
load();selectedId=state.students[0]?.id??null;fillRoster();fillSettings();renderAll();switchTab('home');networkChanged();
})();
