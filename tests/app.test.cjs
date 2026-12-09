'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
function makeHarness(app,core,html){
  const ids=[...html.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);
  class E{
    constructor(){this.value='';this.textContent='';this.dataset={};this.hidden=false;this.disabled=false;this.checked=false;this.open=false;this.type='';this.children=[];this.nodes={};this.classList={toggle(){},add(){},remove(){}};}
    set innerHTML(s){this._html=s;this.nodes={};}
    get innerHTML(){return this._html||'';}
    replaceChildren(...xs){this.children=xs;}
    append(...xs){this.children.push(...xs);}
    appendChild(x){this.append(x);}
    setAttribute(k,v){this[k]=v;}
    querySelector(k){return this.nodes[k]??(this.nodes[k]=new E());}
    closest(k){return this.querySelector(k);}
    addEventListener(k,fn){this['on'+k]=fn;}
    scrollIntoView(){}
    showModal(){this.open=true;}
    close(){this.open=false;}
  }
  const els=Object.fromEntries(ids.map(id=>[id,new E()]));
  const tabs=['home','create','roster','settings','export','review'].map(t=>{const e=new E();e.dataset.tab=t;return e;});
  const doc={getElementById:id=>els[id],querySelectorAll:s=>s==='.tabbtn'?tabs:[],createElement:()=>new E(),body:new E()};
  const m={exports:{}};new Function('module','window',core)(m,{});
  const recs=[];
  class Recognition{constructor(){recs.push(this);}start(){}stop(){}abort(){this.aborted=true;}}
  const events={};const win={ShokenCore:m.exports,SpeechRecognition:Recognition,addEventListener(k,fn){events[k]=fn;}};
  const data=new Map([['shabetteShoken_v2',JSON.stringify({students:[{id:'A',name:'架空 甲',num:'1',memos:[{id:'M1',date:'2026/12/08',text:'Aの学習記録'}],shoken:'Aの完成文'},{id:'B',name:'架空 乙',num:'2',memos:[{id:'M2',date:'2026/12/08',text:'Bの学習記録'}],shoken:'Bの完成文'}],settings:{apiKey:'old-secret'}})]]);
  const storage={getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};
  const pending=[];
  const fakeFetch=(url,opts)=>new Promise(resolve=>pending.push({opts,resolve:out=>resolve({ok:true,json:async()=>({content:[{type:'text',text:out}]})})}));
  class Controller{constructor(){this.signal={aborted:false};}abort(){this.signal.aborted=true;}}
  const copied=[],nav={onLine:true,clipboard:{writeText:async t=>{copied.push(t);}}};
  new Function('window','document','localStorage','confirm','fetch','navigator','setTimeout','clearTimeout','AbortController',app)(win,doc,storage,()=>true,fakeFetch,nav,()=>1,()=>{},Controller);
  const archive=()=>JSON.parse(storage.getItem('shabetteShoken_v4'));const st=()=>m.exports.project(archive());
  const approve=()=>{els.externalConsent.checked=true;els.externalConsent.onchange();els.externalApprove.onclick();};
  const speech=(r,t)=>r.onresult({resultIndex:0,results:[{isFinal:true,0:{transcript:t}}]});
  return {els,tabs,recs,st,archive,pending,copied,approve,speech,storage,win,nav,events};
}
async function checkWorkflow(h,assert){
  const {els:e,recs,st,pending,copied,approve,speech}=h;
  assert(st().settings.apiKey===undefined,'legacy key removed');
  assert(!e['tab-home'].hidden&&e['tab-create'].hidden,'home is initial screen');
  assert(e.homeActions.children[0]===e.homeRecord,'existing class has record-first entry');
  e.homeRecord.onclick();assert(!e['tab-create'].hidden&&!e.recordPanel.hidden&&e.shokenPanel.hidden,'record destination');
  e.finishMode.onclick();assert(e.recordPanel.hidden&&!e.shokenPanel.hidden,'finish destination');
  e.recordMode.onclick();assert(!e.recordPanel.hidden&&e.shokenPanel.hidden,'return to recording');
  e.micBtn.onclick();speech(recs[0],'甲の観察');e.nextStudent.onclick();
  assert(recs[0].aborted,'previous recognition aborted');
  speech(recs[0],'遅延した甲の発言');
  assert(e.inputArea.value===''&&st().students[1].pending==='','late voice ignored');
  e.inputArea.value='乙の入力途中';e.inputArea.oninput();e.prevStudent.onclick();
  assert(e.inputArea.value==='甲の観察','A draft retained');e.nextStudent.onclick();
  assert(e.inputArea.value==='乙の入力途中','B draft retained');
  e.apiKey.value='session-key';e.saveKeyBtn.onclick();e.refineBtn.onclick();
  assert(pending.length===0&&e.externalDialog.open,'no API before consent');
  e.externalCancel.onclick();assert(pending.length===0,'cancel does not send');
  e.refineBtn.onclick();approve();assert(pending.length===1,'approved API send');
  e.prevStudent.onclick();assert(pending[0].opts.signal.aborted,'old request aborted');
  pending[0].resolve('Bに属する遅延応答');for(let i=0;i<8;i++)await Promise.resolve();
  assert(e.resultCard.hidden&&e.stuName.textContent==='架空 甲','late AI result ignored');
  e.refineBtn.onclick();approve();pending[1].resolve('甲の推敲案');for(let i=0;i<8;i++)await Promise.resolve();
  assert(!e.resultCard.hidden&&e.resultText.textContent==='甲の推敲案','current response displayed');
  e.applyBtn.onclick();assert(st().students[0].shoken==='甲の推敲案'&&st().students[1].shoken==='Bの完成文','apply isolated by student');
  e.undoBtn.onclick();assert(st().students[0].shoken==='Aの完成文','undo restores');
  e.refineCopyBtn.onclick();assert(copied.length===0&&e.externalDialog.open,'copy gated');
  e.externalText.value='確認後の文章';e.externalText.oninput();assert(e.externalApprove.disabled,'edit requires consent again');
  approve();for(let i=0;i<4;i++)await Promise.resolve();
  assert(copied[0]==='確認後の文章','approved edited copy');
  assert(st().settings.apiKey===undefined,'session key never persisted');
  assert(h.archive().activeTerm==='未分類','migration does not guess term');
  e.contextButton.onclick();e.termChoices.children[1].onclick();
  assert(h.archive().activeTerm==='1学期'&&st().students[0].shoken===''&&st().students[0].pending==='','new term is empty with shared roster');
  e.homeRecord.onclick();e.inputArea.value='新学期の観察';e.inputArea.oninput();e.addMemoBtn.onclick();
  assert(st().students[0].memos[0].text==='新学期の観察','new term memo saved');
  e.contextButton.onclick();e.termChoices.children[0].onclick();
  assert(st().students[0].shoken==='Aの完成文'&&st().students[0].pending==='甲の観察','old term preserved');
  e.homeRecord.onclick();assert(e.timelineCount.textContent.includes('2件'),'annual timeline includes both periods');
  e.contextButton.onclick();e.classYear.value='2026';e.classLabel.value='5年2組';e.addClass.onclick();
  assert(h.archive().classes.length===2&&st().students.length===0,'new class does not copy students');
  e.rosterInput.value='1 架空 甲';e.rosterSaveBtn.onclick();e.inputArea.value='別学級の観察';e.inputArea.oninput();
  assert(st().students[0].pending==='別学級の観察','separate class draft saved');
  e.contextButton.onclick();e.classChoices.children[0].onclick();
  assert(st().students.length===2&&st().students[0].pending==='甲の観察','same name in different class never merges');
  e.homeRecord.onclick();e.addMemoBtn.onclick();e.nextStudent.onclick();e.addMemoBtn.onclick();
  e.homeReview.onclick();assert(!e['tab-review'].hidden,'review route');
  e.startBatch.onclick();const beforeCopy=copied.length;assert(e.externalDialog.open,'batch external preview');
  approve();for(let i=0;i<8;i++)await Promise.resolve();
  assert(copied.length===beforeCopy+1&&!e.batchPaste.disabled,'approved batch clipboard');
  const payload=JSON.parse(copied[copied.length-1].split('\n入力：\n')[1]);
  assert(payload.items.length===2,'two eligible students');
  e.batchPaste.value=JSON.stringify({batchId:'old-batch',items:[{code:'P001',text:'不正な案'}]});e.readBatch.onclick();
  assert(e.batchResult.children.length===0,'wrong batch rejected');
  e.batchPaste.value=JSON.stringify({batchId:payload.batchId,items:[{code:'P001',text:'甲の新しい所見。'}]});e.readBatch.onclick();
  assert(e.batchResult.children.length===1&&st().students[0].shoken==='Aの完成文','parse never overwrites');
  const item=e.batchResult.children[0],btn=item.children[item.children.length-1],label=item.children[item.children.length-2],cb=label.children[0];
  assert(btn.disabled,'per-child review required');
  cb.checked=true;cb.onchange();assert(!btn.disabled,'confirmed apply enabled');
  btn.onclick();assert(st().students[0].shoken==='甲の新しい所見。'&&st().students[1].shoken==='Bの完成文'&&!st().students[0].done,'one student only, not completed');
  e.runQuality.onclick();assert(e.qualityResults.children.length>0,'local checks displayed');
  e.contextButton.onclick();e.termChoices.children[1].onclick();e.homeReview.onclick();
  assert(e.batchPaste.disabled&&e.batchResult.children.length===0,'batch erased across term switch');
  const old=h.archive(),oldId=old.activeClassId,oldClass=old.classes.find(c=>c.id===oldId);
  e.contextButton.onclick();e.classYear.value='2027';e.classLabel.value='6年1組';e.cloneRoster.onclick();
  const next=h.archive(),newClass=next.classes.find(c=>c.id===next.activeClassId);
  assert(next.classes.length===old.classes.length+1&&newClass.year==='2027','new year class created');
  assert(newClass.students.length===oldClass.students.length&&newClass.students[0].id!==oldClass.students[0].id,'new IDs for roster only');
  assert(st().students.every(s=>!s.shoken&&!s.pending&&!s.memos.length&&!s.done),'new class data blank');
  assert(JSON.stringify(next.classes.find(c=>c.id===oldId))===JSON.stringify(oldClass),'previous class preserved');
  // The real crypto code is independently tested with Node Web Crypto; here verify restore persistence guards.
  e.homeExport.onclick();assert(e.encryptedBackupBtn.disabled,'no crypto API means encrypted button disabled');
  const before=h.storage.getItem('shabetteShoken_v4'),originalSet=h.storage.setItem;
  e.importFile.files=[{size:10,text:async()=>JSON.stringify({app:'shabette-shoken',version:5,...next})}];
  h.storage.setItem=()=>{throw Error('quota');};await e.importFile.onchange();h.storage.setItem=originalSet;
  assert(h.storage.getItem('shabetteShoken_v4')===before&&st().students.length===newClass.students.length,'quota failure leaves previous data');
  e.importFile.files=[{size:10,text:async()=>JSON.stringify({app:'shabette-shoken',version:4,schemaVersion:4,classes:[]})}];await e.importFile.onchange();
  assert(h.storage.getItem('shabetteShoken_v4')===before,'malformed restore leaves storage');
  e.importFile.files=[{size:10,text:async()=>JSON.stringify({app:'shabette-shoken',version:5,...old})}];await e.importFile.onchange();
  assert(h.archive().classes.length===old.classes.length&&h.archive().activeClassId===oldId,'verified restore replaces full archive');
  e.homeSettings.onclick();e.schoolRules.value='友だち → 友達';e.saveSchoolRules.onclick();
  assert(st().settings.schoolRules[0].to==='友達','school rules persist');
  e.homeFinish.onclick();e.shokenDraft.value='友だちと協力しました。';e.shokenDraft.oninput();e.checkOneDraft.onclick();
  assert(e.oneDraftIssues.children.some(x=>x.textContent.includes('学校の表記ルール')),'individual local proof');
  e.shokenDraft.value='友達と協力しました。';e.shokenDraft.oninput();assert(e.oneDraftIssues.hidden,'editing invalidates old proofreading');
  h.nav.onLine=false;h.events.offline();
  assert(e.micBtn.disabled&&e.refineBtn.disabled&&e.testKeyBtn.disabled&&e.networkStatus.dataset.offline==='true','offline remote operations disabled');
  e.homeRecord.onclick();e.inputArea.value='オフラインで保存する記録';e.inputArea.oninput();e.addMemoBtn.onclick();
  assert(st().students[0].memos.some(m=>m.text==='オフラインで保存する記録'),'offline manual memo persists');
  h.nav.onLine=true;h.events.online();assert(!e.micBtn.disabled&&e.networkStatus.dataset.offline==='false','online mode restored');
  const timelineBefore=h.storage.getItem('shabetteShoken_v4');
  e.timelineSearch.value='オフラインで保存する記録';e.timelineSearch.oninput();
  assert(e.timelineList.children.length===1&&e.timelineMatches.textContent.startsWith('1件 /'),'annual memo search');
  e.timelineSearch.value='存在しない検索語';e.timelineSearch.oninput();assert(e.timelineMatches.textContent.startsWith('0件 /'),'timeline empty result');
  e.timelineClear.onclick();assert(e.timelineSearch.value===''&&!e.timelineMatches.textContent.startsWith('0件 /'),'timeline reset');
  assert(h.storage.getItem('shabetteShoken_v4')===timelineBefore,'timeline filtering never saves');
  e.memoSubjects.children.find(b=>b.textContent==='理科').onclick();e.memoViewpoints.children.find(b=>b.textContent==='知識・技能').onclick();
  e.inputArea.value='タグ付きの観察';e.inputArea.oninput();e.nextStudent.onclick();
  assert(!st().students[1].pendingTags,'tags do not cross students');
  e.prevStudent.onclick();assert(st().students[0].pendingTags.subject==='理科','draft tags retained');
  e.addMemoBtn.onclick();assert(st().students[0].memos.some(m=>m.text==='タグ付きの観察'&&m.tags.subject==='理科'&&m.tags.viewpoint==='知識・技能'),'tagged memo persisted');
  assert(!st().students[0].pendingTags,'draft tags cleared after save');
  const dashboardBefore=h.storage.getItem('shabetteShoken_v4');e.homeCoverage.onclick();assert(!e['tab-dashboard'].hidden,'dashboard opens');
  e.coverageSubjects.children.find(b=>b.textContent==='理科').onclick();
  assert(e.coverageTotal.textContent==='1件'&&e.coverageRecorded.textContent==='1 / 2名','subject coverage counts');
  assert(h.storage.getItem('shabetteShoken_v4')===dashboardBefore,'coverage does not save');
  e.homeSettings.onclick();e.presetSubjects.children.find(b=>b.textContent==='理科').onclick();e.presetUnit.value='物のとけ方';e.savePreset.onclick();
  assert(st().settings.recordPreset.unit==='物のとけ方','preset saved');
  e.homeRecord.onclick();e.applyRecordPreset.onclick();assert(st().students[0].pendingTags.unit==='物のとけ方','preset explicitly applied');
  e.inputArea.value='単元付きの観察';e.inputArea.oninput();e.addMemoBtn.onclick();
  const saved=st().students[0].memos.find(m=>m.text==='単元付きの観察');
  assert(saved.tags.unit==='物のとけ方','unit saved');
  const row=e.memoList.children[0];row.querySelector('.memo-tags').onclick();e.tagEditUnit.value='別単元';e.tagEditSave.onclick();
  const edited=st().students[0].memos.find(m=>m.id===saved.id);
  assert(edited.tags.unit==='別単元'&&edited.text===saved.text&&edited.date===saved.date,'single reclassification preserves source');
  e.homeCoverage.onclick();e.coverageUnit.value='別単元';e.coverageUnit.oninput();assert(e.coverageTotal.textContent==='1件','unit coverage');
  e.coverageUnit.value='ない単元';e.coverageUnit.oninput();assert(e.coverageTotal.textContent==='0件','unit coverage no match');
  e.coverageClear.onclick();const beforeReport=h.storage.getItem('shabetteShoken_v4');
  assert(e.coverageClassRows.children.length===1,'current class report');
  e.coverageCopy.onclick();await Promise.resolve();assert(copied[copied.length-1].includes('該当記録数'),'counts copy TSV');
  e.coverageExportModes.children[1].onclick();e.coverageCopy.onclick();await Promise.resolve();
  assert(copied[copied.length-1].includes('観察記録')&&copied[copied.length-1].includes('単元付きの観察'),'records copy TSV');
  assert(h.storage.getItem('shabetteShoken_v4')===beforeReport,'report export leaves storage unchanged');
  e.homeSettings.onclick();e.namedPresetName.value='5年理科';e.presetUnit.value='物のとけ方';e.saveNamedPreset.onclick();
  e.namedPresetName.value='6年理科';e.presetUnit.value='てこ';e.saveNamedPreset.onclick();
  assert(st().settings.recordPresets.length===2,'two named presets');
  e.homeRecord.onclick();e.namedPresetButtons.children[1].onclick();assert(st().students[0].pendingTags.unit==='てこ','named preset explicit');
  e.homeFinish.onclick();const legacy=st().students[0].shoken;
  e.slotButton.onclick();e.slotChoices.children.find(b=>b.textContent==='理科の所見').onclick();
  assert(e.shokenDraft.value==='','new slot begins blank');
  e.shokenDraft.value='架空の理科所見';e.shokenDraft.oninput();
  const c=h.archive().classes.find(c=>c.id===h.archive().activeClassId),p=c.students[0].periods[h.archive().activeTerm];
  assert(p.shoken===legacy&&p.comments['理科'].shoken==='架空の理科所見','legacy and science independent');
  e.slotButton.onclick();e.slotChoices.children.find(b=>b.textContent==='道徳の所見').onclick();
  e.shokenDraft.value='架空の道徳所見';e.shokenDraft.oninput();
  e.slotButton.onclick();e.slotChoices.children.find(b=>b.textContent==='理科の所見').onclick();
  assert(e.shokenDraft.value==='架空の理科所見','switch returns science');
  e.refineCopyBtn.onclick();assert(e.externalDialog.open&&e.externalText.value.includes('対象教科：理科')&&!e.externalText.value.includes('オフラインで保存する記録'),'science source excludes unclassified observation');
  e.externalCancel.onclick();
  e.homeExport.onclick();e.copyAllBtn.onclick();await Promise.resolve();
  assert(copied[copied.length-1].includes('架空の理科所見')&&!copied[copied.length-1].includes('架空の道徳所見'),'export only active slot');
  e.homeFinish.onclick();
  e.slotButton.onclick();e.slotChoices.children.find(b=>b.textContent==='従来の所見（共通欄）').onclick();
  assert(e.shokenDraft.value===legacy,'switch returns legacy');
  const beforeCompletion=h.storage.getItem('shabetteShoken_v4');e.homeCompletion.onclick();
  assert(!e['tab-completion'].hidden&&e.completionNone.textContent.endsWith('件'),'completion dashboard opens');
  e.completionSlots.children.find(b=>b.textContent==='理科の所見').onclick();e.completionModes.children[2].onclick();
  e.completionCopy.onclick();await Promise.resolve();
  assert(copied[copied.length-1].includes('架空の理科所見')&&!copied[copied.length-1].includes('架空の道徳所見'),'selected-slot completion export');
  assert(h.storage.getItem('shabetteShoken_v4')===beforeCompletion,'completion report leaves storage unchanged');
  const direct=e.completionRows.children.find(row=>row.children?.[2]?.textContent?.includes('理科の所見')&&row.children?.[0]?.textContent?.includes('架空 甲'));
  assert(!!direct,'science completion row exists');direct.children[3].onclick();
  assert(!e.shokenPanel.hidden&&e.slotCurrent.textContent==='理科の所見'&&e.shokenDraft.value==='架空の理科所見','completion shortcut exact slot and student');
  assert(h.archive().schemaVersion===5,'v5 schema persisted');
  const changed={...h.archive(),settings:{...h.archive().settings,targetChars:150}},raw=JSON.stringify(changed);
  h.storage.setItem('shabetteShoken_v4',raw);
  e.homeRecord.onclick();e.inputArea.value='別タブと競合する入力';e.inputArea.oninput();
  assert(h.storage.getItem('shabetteShoken_v4')===raw&&e.storageStatus.dataset.error==='true','pre-write conflict protection without storage event');
}
test('児童切替・遅延音声・遅延AI・外部送信承認・キー非永続化（DOM模擬）',async()=>{const load=n=>fs.readFileSync(path.join(__dirname,'..',n),'utf8');await checkWorkflow(makeHarness(load('app.js'),load('core.js'),load('index.html')),(ok,label)=>assert.ok(ok,label));});
