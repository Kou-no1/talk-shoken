'use strict';
(() => {
const C=window.ShokenCore,$=id=>document.getElementById(id);
const KEY='shabetteShoken_v4',LEGACY='shabetteShoken_v2',OLD='shabetteShoken_v1';
const uid=()=>globalThis.crypto?.randomUUID?.()||'id'+Date.now().toString(36)+Math.random().toString(36).slice(2);
const today=()=>{const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('/');};
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const empty=()=>C.newArchive(uid,today());
let archive=empty(),state=C.project(archive),locked=false,saveFailed=false,sessionKey='',selectedId=null,filter='all',category='その他';
let activeRequest=null,voice=null,voiceAllowed=false,externalAction=null,toastTimer,workMode='record',activeTab='home';
const checks=new Map(),results=new Map(),undos=new Map();
const cur=()=>state.students.find(s=>s.id===selectedId)||null;
function toast(msg,error=false){$('toast').textContent=msg;$('toast').className=error?'show error':'show';clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').className='',3800);}
function storageMessage(msg,error=false){$('storageStatus').textContent=msg;$('storageStatus').dataset.error=String(error);}
function persist(){
  C.commitView(archive,state);
  if(locked){saveFailed=true;storageMessage('保存停止中：既存データの読み込みに失敗しました。上書きせず、バックアップの読み込みまたは明示的な全削除で復旧してください。',true);return false;}
  try{localStorage.setItem(KEY,JSON.stringify(archive));saveFailed=false;storageMessage('端末内に保存済み（暗号化なし）');return true;}
  catch(e){saveFailed=true;storageMessage('保存できません。現在の変更はページ内のみです。閉じる前にJSONを保存してください。',true);return false;}
}
function load(){
  try{
    const raw=localStorage.getItem(KEY)??localStorage.getItem(LEGACY)??localStorage.getItem(OLD);
    if(raw!==null){archive=C.normalizeArchive(JSON.parse(raw),uid,today());state=C.project(archive);if(persist())removeLegacy();}
    else storageMessage('端末内保存（暗号化なし）');
  }catch(e){locked=true;saveFailed=true;storageMessage('既存データを読み込めません。元の保存データは上書きしていません。',true);}
}
function removeLegacy(){try{localStorage.removeItem(LEGACY);localStorage.removeItem(OLD);}catch(e){storageMessage('旧版データの削除に失敗しました。共有端末ではブラウザのサイトデータを確認してください。',true);}}
function savedMessage(msg,ok){toast(ok?msg:msg+'（端末への保存に失敗しました）',!ok);}
function buttonGroup(id,values,current,onClick){
  const box=$(id);box.replaceChildren();
  for(const val of values){const b=document.createElement('button');b.type='button';b.textContent=typeof val==='number'?val+'字':val;b.setAttribute('aria-pressed',String(val===current));b.addEventListener('click',()=>onClick(val));box.append(b);}
}
function switchTab(name){
  abortVoice();cancelAI();closePreview();
  activeTab=name;document.querySelectorAll('.tabbtn').forEach(b=>b.setAttribute('aria-current',b.dataset.tab===name?'page':'false'));
  ['home','create','roster','settings','export'].forEach(t=>{$('tab-'+t).hidden=t!==name;});
  if(name==='home')renderHome();
  if(name==='create')renderMode();
  if(name==='export')renderExport();
  if(name==='settings')fillSettings();
}
document.querySelectorAll('.tabbtn').forEach(b=>b.addEventListener('click',()=>switchTab(b.dataset.tab)));
$('goRoster').onclick=()=>switchTab('roster');
function contextLabel(){return C.className(C.activeClass(archive))+' ／ '+archive.activeTerm;}
function renderContext(){
  $('activeContext').textContent=contextLabel();
  $('exportContext').textContent='書き出し対象：'+contextLabel()+'（JSONは全学級・全学期）';
  $('rosterContext').textContent='名簿の対象：'+C.className(C.activeClass(archive))+'（学期共通）';
  $('editorContext').textContent=contextLabel();
}
function rosterChanged(){return activeTab==='roster'&&$('rosterInput').value!==state.students.map(s=>(s.num?s.num+' ':'')+s.name).join('\n');}
function changeContext(classId,term){
  if(classId===archive.activeClassId&&term===archive.activeTerm){closeContexts();return;}
  if(!archive.classes.some(c=>c.id===classId)||!C.terms.includes(term))return;
  if(rosterChanged()&&!confirm('未登録の名簿編集を破棄して切り替えますか？'))return;
  resetTransient();C.commitView(archive,state);
  const same=classId===archive.activeClassId,oldId=selectedId;
  archive.activeClassId=classId;archive.activeTerm=term;state=C.project(archive);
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
$('contextButton').onclick=()=>{abortVoice();cancelAI();closePreview();renderContextChoices();$('contextDialog').showModal();};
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
function renderTimeline(){
  const s=cur(),list=$('timelineList');list.replaceChildren();
  if(!s)return;
  C.commitView(archive,state);
  const rows=C.timeline(archive,s.id);$('timelineCount').textContent='年間観察記録（全学期・'+rows.length+'件）';
  if(!rows.length){const p=document.createElement('p');p.className='hint';p.textContent='まだ記録がありません。';list.append(p);return;}
  for(const m of rows){
    const item=document.createElement('div');item.className='timeline-entry';const header=document.createElement('strong'),body=document.createElement('p');
    header.textContent=m.date+' ／ '+m.term+' ／ '+m.category;body.textContent=m.text;item.append(header,body);list.append(item);
  }
}
function renderHome(){
  renderContext();const total=state.students.length,done=state.students.filter(s=>C.status(s)==='done').length;
  $('homeProgress').textContent=total?'完成 '+done+' / '+total+'名':'名簿未登録';
  $('homeProgressBar').max=total||1;$('homeProgressBar').value=done;
  $('homeNext').textContent=total?(done===total?'全員の所見が完成しました':'あと '+(total-done)+'名。記録・所見を続けられます。'):'初めての利用は名簿登録から';
  for(const id of ['homeRecord','homeFinish','homeRoster','homeExport'])$(id).dataset.primary=String(id===(total?(done===total?'homeExport':'homeRecord'):'homeRoster'));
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
$('homeRoster').onclick=()=>switchTab('roster');$('homeExport').onclick=()=>switchTab('export');$('homeSettings').onclick=()=>switchTab('settings');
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
function selectedMemos(s){if(!checks.has(s.id))checks.set(s.id,new Set(s.memos.map(m=>m.id)));return checks.get(s.id);}
function markChanged(s){s.done=false;results.delete(s.id);undos.delete(s.id);if(activeRequest?.sid===s.id)cancelAI();}
function renderProgress(){$('totalCount').textContent=state.students.length;$('doneCount').textContent=state.students.filter(s=>C.status(s)==='done').length;renderHome();}
const labels={done:'完成',draft:'作業中',none:'未記録'};
function renderChips(){
  const list=$('chips');list.replaceChildren();$('emptyRoster').hidden=state.students.length>0;
  const q=$('studentSearch').value.normalize('NFKC').replace(/\s+/g,'').toLowerCase();
  const shown=state.students.filter(s=>(filter==='all'||C.status(s)===filter)&&(!q||(s.num+' '+s.name).normalize('NFKC').replace(/\s+/g,'').toLowerCase().includes(q)));
  $('filterCount').textContent=state.students.length?shown.length+' / '+state.students.length+'名':''; 
  for(const s of shown){
    const st=C.status(s),b=document.createElement('button');b.type='button';b.className='chip'+(s.id===selectedId?' sel':'')+(st==='done'?' done':st==='draft'?' has-memo':'');
    b.setAttribute('aria-pressed',String(s.id===selectedId));
    b.innerHTML=(s.num?'<span class="num">'+esc(s.num)+'</span>':'')+'<span>'+esc(s.name)+'</span><span class="chip-status">'+labels[st]+'</span>';
    b.onclick=()=>selectStudent(s.id);list.append(b);
  }
}
$('studentSearch').oninput=renderChips;
$('studentFilters').addEventListener('click',e=>{const b=e.target.closest('[data-filter]');if(!b)return;filter=b.dataset.filter;document.querySelectorAll('[data-filter]').forEach(x=>x.setAttribute('aria-pressed',String(x===b)));renderChips();});
function selectStudent(id){
  if(id===selectedId)return;
  abortVoice();cancelAI();closePreview();selectedId=id;category='その他';renderChips();renderEditor();
}
function adjacent(delta){const i=state.students.findIndex(s=>s.id===selectedId),s=state.students[i+delta];if(s)selectStudent(s.id);}
$('prevStudent').onclick=()=>adjacent(-1);$('nextStudent').onclick=()=>adjacent(1);
$('nextUnfinished').onclick=()=>{
  const i=state.students.findIndex(s=>s.id===selectedId);
  const ordered=[...state.students.slice(i+1),...state.students.slice(0,i)];
  const s=ordered.find(s=>C.status(s)!=='done');if(s)selectStudent(s.id);else toast('ほかに未完成の児童はいません');
};
function renderCategories(){buttonGroup('memoCategories',C.categories,category,v=>{category=v;renderCategories();});}
function renderDone(){
  const s=cur();if(!s)return;const done=C.status(s)==='done';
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
  const n=C.count($('shokenDraft').value),target=state.settings.targetChars,lo=Math.ceil(target*.85),hi=Math.floor(target*1.15);
  $('charNow').textContent=n;$('charTarget').textContent=target;$('draftKind').textContent=state.settings.kind+' ／ '+state.settings.tone+' ／ 目標 '+target+'字';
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
  const set=selectedMemos(s),m={id:uid(),date:today(),text,category};s.memos.push(m);set.add(m.id);s.pending='';markChanged(s);
  const ok=persist();renderEditor();renderChips();renderProgress();savedMessage('メモに追加しました',ok);
};
function renderMemos(){
  const s=cur(),list=$('memoList');list.replaceChildren();if(!s)return;
  const set=selectedMemos(s);
  if(!s.memos.length){const d=document.createElement('div');d.className='memo-empty';d.textContent='音声または手入力で、気付いたことを記録しましょう。';list.append(d);}
  for(const m of [...s.memos].reverse()){
    const d=document.createElement('div');d.className='memo-item'+(set.has(m.id)?' checked':'');
    d.innerHTML='<div class="memo-header"><label><input type="checkbox" '+(set.has(m.id)?'checked':'')+'><span class="memo-date">'+esc(m.date)+'<br>'+esc(m.category)+'</span><span class="memo-preview">'+esc(m.text.slice(0,70))+(m.text.length>70?'…':'')+'</span></label><button type="button" class="memo-del">削除</button></div><details><summary>全文・編集</summary><textarea aria-label="記録メモの編集">'+esc(m.text)+'</textarea><button type="button" class="memo-save">変更を保存</button></details>';
    d.querySelector('input').onchange=e=>{if(e.target.checked)set.add(m.id);else set.delete(m.id);d.classList.toggle('checked',e.target.checked);invalidateSuggestion(s);renderPreview();};
    d.querySelector('.memo-del').onclick=()=>{if(!confirm('この記録を削除しますか？'))return;s.memos=s.memos.filter(x=>x.id!==m.id);set.delete(m.id);markChanged(s);const ok=persist();renderEditor();renderProgress();renderChips();savedMessage('記録を削除しました',ok);};
    d.querySelector('.memo-save').onclick=()=>{const value=d.querySelector('textarea').value.trim();if(!value){toast('空の記録は保存できません',true);return;}m.text=value;markChanged(s);const ok=persist();renderEditor();renderProgress();renderChips();savedMessage('記録を更新しました',ok);};
    list.append(d);
  }
}
function invalidateSuggestion(s){results.delete(s.id);cancelAI();renderResult();}
function chosen(s){const set=selectedMemos(s);return s.memos.filter(m=>set.has(m.id));}
function renderPreview(){
  const s=cur();if(!s)return;const ms=chosen(s);$('selectHint').textContent=ms.length+'/'+s.memos.length+'件選択';
  $('checkedMeta').textContent=ms.length?ms.length+'件の記録を選択中':'記録を選択、または下書きを直接入力';
  $('checkedPreview').textContent=ms.length?ms.map(m=>'【'+m.date+'・'+m.category+'】\n'+m.text).join('\n\n'):'選択した記録がここに表示されます';
  $('checkedPreview').classList.toggle('empty',!ms.length);
}
function setAll(on){const s=cur();if(!s)return;checks.set(s.id,new Set(on?s.memos.map(m=>m.id):[]));invalidateSuggestion(s);renderMemos();renderPreview();}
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
function renderMic(){
  $('micBtn').disabled=!SR||!cur();$('micBtn').classList.toggle('rec',!!voice&&!voice.stopping);$('micBtn').setAttribute('aria-pressed',String(!!voice&&!voice.stopping));
  $('micLabel').textContent=!SR?'音声認識非対応・手入力できます':voice?(voice.stopping?'停止処理中…':'音声認識中… タップして停止'):'タップして話す';
  $('micLabel').classList.toggle('rec',!!voice&&!voice.stopping);$('micAction').textContent=voice?(voice.stopping?'停止処理中':'話すのを止める'):'話して記録する';renderDone();
}
function abortVoice(){
  const v=voice;voice=null;if(v){try{v.rec.abort();}catch(e){}}$('interim').textContent='';renderMic();
}
function startVoice(){
  const s=cur();if(!s||!SR)return;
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
  $('refineBtn').hidden=!sessionKey;$('refineCopyBtn').hidden=false;$('refineCopyBtn').classList.toggle('copy-primary',!sessionKey);$('refineBtn').disabled=!!activeRequest;$('againBtn').disabled=!!activeRequest;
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
  const s=cur();if(!s||!sessionKey||activeRequest)return;
  if(voice){toast('音声認識を停止してから推敲してください',true);return;}
  const raw=maskedSource(s);if(!raw){toast('記録を選択するか下書きを入力してください',true);return;}
  const system=C.prompt(state.settings),sid=s.id,key=sessionKey,model=state.settings.model;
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
  preview(C.prompt(state.settings)+'\n\n'+raw,{title:'外部AI用の文章を確認',action:t=>copyText(t,'確認済みの外部AI用文章')});
};
$('applyBtn').onclick=()=>{
  const s=cur(),r=s&&results.get(s.id);if(!r)return;
  if(s.shoken.trim()&&!confirm('現在の下書きを推敲案で置き換えますか？'))return;
  const previous=s.shoken,ok=saveDraft(s,r);undos.set(s.id,previous);renderResult();savedMessage('推敲案を反映しました。事実を確認してください。',ok);
};
$('undoBtn').onclick=()=>{const s=cur();if(!s||!undos.has(s.id))return;const prev=undos.get(s.id),ok=saveDraft(s,prev);savedMessage('反映を取り消しました',ok);};
function fillSettings(){
  $('apiKey').value=sessionKey;$('apiKey').type='password';$('modelSel').value=state.settings.model;$('targetChars').value=state.settings.targetChars;$('toneSel').value=state.settings.tone;$('extraInst').value=state.settings.extra;
  buttonGroup('kindChoices',C.kinds,state.settings.kind,v=>{state.settings.kind=v;changeSettings();});
  buttonGroup('modelChoices',['高速・Haiku','高品質・Sonnet'],state.settings.model===C.models[0]?'高速・Haiku':'高品質・Sonnet',v=>{state.settings.model=C.models[v==='高速・Haiku'?0:1];changeSettings();});
  buttonGroup('toneChoices',['です・ます調','である調(常体)'],state.settings.tone,v=>{state.settings.tone=v;changeSettings();});
  buttonGroup('charChoices',[60,80,100,120,150,200,250,300],state.settings.targetChars,v=>{state.settings.targetChars=v;changeSettings();});updateMode();
}
function changeSettings(){const draftKey=$('apiKey').value;cancelAI();results.clear();persist();fillSettings();$('apiKey').value=draftKey;renderCount();renderResult();}
$('keyToggle').onclick=()=>{$('apiKey').type=$('apiKey').type==='password'?'text':'password';};
$('saveKeyBtn').onclick=()=>{cancelAI();sessionKey=$('apiKey').value.trim();updateMode();toast(sessionKey?'このページ内でAPIキーを使用します':'APIキーを消去しました');};
$('testKeyBtn').onclick=async()=>{
  const key=$('apiKey').value.trim();if(!key){toast('APIキーを入力してください',true);return;}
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
function resetTransient(){abortVoice();cancelAI();closePreview();checks.clear();results.clear();undos.clear();}
$('clearAllBtn').onclick=()=>{
  if(!confirm('すべての名簿・メモ・完成文・APIキーを消去しますか？')||!confirm('この操作は取り消せません。本当に消去しますか？'))return;
  resetTransient();sessionKey='';voiceAllowed=false;archive=empty();state=C.project(archive);selectedId=null;locked=false;let ok=true;
  try{localStorage.removeItem(KEY);localStorage.removeItem(LEGACY);localStorage.removeItem(OLD);}catch(e){ok=false;locked=true;}
  saveFailed=!ok;storageMessage(ok?'端末内データを削除しました':'ブラウザの保存データを削除できません。サイトデータの削除を確認してください。',!ok);
  fillRoster();fillSettings();renderAll();savedMessage('ページ内データを消去しました',ok);
};
async function copyText(text,label){
  try{await navigator.clipboard.writeText(text);toast(label+'をコピーしました');}
  catch(e){const ta=document.createElement('textarea');ta.value=text;ta.style.cssText='position:fixed;opacity:0';document.body.append(ta);ta.select();let ok=false;try{ok=document.execCommand('copy');}catch(e2){}ta.remove();toast(ok?label+'をコピーしました':'コピーできませんでした',!ok);}
}
function renderExport(){
  const body=$('exportBody');body.replaceChildren();
  if(!state.students.length){body.innerHTML='<tr><td colspan="3">名簿が未登録です。</td></tr>';return;}
  state.students.forEach((s,i)=>{
    const tr=document.createElement('tr'),st=C.status(s);
    tr.innerHTML='<td class="nm">'+esc(s.num+' '+s.name)+'<span class="st '+(st==='draft'?'has-memo':st)+'">'+labels[st]+'・'+C.token(i)+'</span></td><td>'+esc(s.shoken||'—')+'</td><td><button type="button" class="copy1">そのまま</button> <button type="button" class="copy1m">マスク確認</button></td>';
    tr.querySelector('.copy1').onclick=()=>s.shoken.trim()?copyText(s.shoken,'完成文'):toast('所見が空欄です',true);
    tr.querySelector('.copy1m').onclick=()=>s.shoken.trim()?preview(C.mask(s.shoken,C.knownStudents(archive,state),s.id).masked,{title:'外部利用用の完成文を確認',action:t=>copyText(t,'確認済みの文章')}):toast('所見が空欄です',true);
    body.append(tr);
  });
}
function exportRows(doneOnly){const rows=state.students.filter(s=>!doneOnly||C.status(s)==='done');if(!rows.length){toast('対象の児童がいません',true);return;}if(!confirm(contextLabel()+' の '+rows.length+'名分の氏名と所見をクリップボードにコピーします。学校の指定された保存先に貼り付けてください。'))return;copyText(C.tsv(rows),rows.length+'名分');}
$('copyAllBtn').onclick=()=>exportRows(false);$('copyDoneBtn').onclick=()=>exportRows(true);
function batch(withPrompt){
  const lines=state.students.flatMap((s,i)=>s.memos.length?['【'+C.token(i)+'】\n'+C.mask(s.memos.map(m=>m.text).join('\n'),C.knownStudents(archive,state),s.id).masked]:[]);
  if(!lines.length){toast('記録のある児童がいません',true);return;}
  const extra=state.settings.extra.trim();
  const p=C.prompt(state.settings)+'\n児童ごとに対応番号を付け、記録を混ぜずに一人ずつ出力してください。'+(extra?'\n追加条件：'+C.mask(extra,C.knownStudents(archive,state),null).masked:'');
  preview((withPrompt?p+'\n\n':'')+lines.join('\n\n'),{title:'一括コピーの内容を確認',action:t=>copyText(t,'確認済みの一括文章')});
}
$('copyMaskedAllBtn').onclick=()=>batch(false);$('copyMaskedWithPromptBtn').onclick=()=>batch(true);
$('downloadBtn').onclick=()=>{
  if(!confirm('JSONは児童の氏名・記録・下書きが含まれる暗号化されていないファイルです。学校指定の安全な保存先に保管しますか？'))return;
  C.commitView(archive,state);const payload={app:'shabette-shoken',version:4,exportedAt:new Date().toISOString(),...archive};
  const url=URL.createObjectURL(new Blob([JSON.stringify(payload,null,2)],{type:'application/json'})),a=document.createElement('a');
  a.href=url;a.download='shoken_'+today().replace(/\//g,'')+'.json';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),3000);toast('JSONのダウンロードを開始しました');
};
$('importBtn').onclick=()=>$('importFile').click();
$('importFile').onchange=async()=>{
  const f=$('importFile').files?.[0];if(!f)return;
  try{
    if(f.size>25*1024*1024)throw Error('25MB以下のJSONを選択してください');
    const j=JSON.parse(await f.text());
    if(j.app&&j.app!=='shabette-shoken')throw Error('このアプリのバックアップではありません');
    if(j.version!==undefined&&![1,2,3,4].includes(j.version))throw Error('未対応のバックアップバージョンです');
    const incoming=C.normalizeArchive(j,uid,today());
    if(!confirm('読み込み先の全データを '+incoming.classes.length+'学級分のバックアップで置き換えます。必要なら先に現在のJSONを保存してください。続けますか？'))return;
    resetTransient();archive=incoming;state=C.project(archive);locked=false;selectedId=state.students[0]?.id??null;sessionKey='';voiceAllowed=false;
    const ok=persist();if(ok)removeLegacy();
    fillRoster();fillSettings();renderAll();savedMessage(incoming.classes.length+'学級を読み込みました',ok);
  }catch(e){toast('読み込めません：'+(e.message||'形式が不正です'),true);}
  finally{$('importFile').value='';}
};
window.addEventListener('beforeunload',e=>{if(saveFailed){e.preventDefault();e.returnValue='';}});
window.addEventListener('pagehide',()=>{abortVoice();cancelAI();sessionKey='';$('apiKey').value='';});
window.addEventListener('storage',e=>{if((e.key===KEY||e.key===LEGACY||e.key===OLD||e.key===null)&&!locked){locked=true;saveFailed=true;storageMessage('別のタブで保存内容が変わりました。上書きを停止しました。必要ならJSONを保存してから再読み込みしてください。',true);}});
function renderAll(){renderProgress();renderChips();renderEditor();renderExport();}
load();selectedId=state.students[0]?.id??null;fillRoster();fillSettings();renderAll();switchTab('home');
})();
