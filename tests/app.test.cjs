'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
function makeHarness(app,core,html){
  const ids=[...html.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);
  class E{
    constructor(){this.value='';this.textContent='';this.dataset={};this.hidden=false;this.disabled=false;this.checked=false;this.open=false;this.type='';this.children=[];this.nodes={};this.classList={toggle(){},add(){},remove(){}};}
    set innerHTML(s){this._html=s;this.nodes={};}
    get innerHTML(){return this._html||'';}
    replaceChildren(){this.children=[];}
    append(x){this.children.push(x);}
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
  const tabs=['home','create','roster','settings','export'].map(t=>{const e=new E();e.dataset.tab=t;return e;});
  const doc={getElementById:id=>els[id],querySelectorAll:s=>s==='.tabbtn'?tabs:[],createElement:()=>new E(),body:new E()};
  const m={exports:{}};new Function('module','window',core)(m,{});
  const recs=[];
  class Recognition{constructor(){recs.push(this);}start(){}stop(){}abort(){this.aborted=true;}}
  const win={ShokenCore:m.exports,SpeechRecognition:Recognition,addEventListener(){}};
  const data=new Map([['shabetteShoken_v2',JSON.stringify({students:[{id:'A',name:'架空 甲',num:'1',memos:[{id:'M1',date:'2026/12/08',text:'Aの学習記録'}],shoken:'Aの完成文'},{id:'B',name:'架空 乙',num:'2',memos:[{id:'M2',date:'2026/12/08',text:'Bの学習記録'}],shoken:'Bの完成文'}],settings:{apiKey:'old-secret'}})]]);
  const storage={getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};
  const pending=[];
  const fakeFetch=(url,opts)=>new Promise(resolve=>pending.push({opts,resolve:out=>resolve({ok:true,json:async()=>({content:[{type:'text',text:out}]})})}));
  class Controller{constructor(){this.signal={aborted:false};}abort(){this.signal.aborted=true;}}
  const copied=[],nav={clipboard:{writeText:async t=>{copied.push(t);}}};
  new Function('window','document','localStorage','confirm','fetch','navigator','setTimeout','clearTimeout','AbortController',app)(win,doc,storage,()=>true,fakeFetch,nav,()=>1,()=>{},Controller);
  const archive=()=>JSON.parse(storage.getItem('shabetteShoken_v4'));const st=()=>m.exports.project(archive());
  const approve=()=>{els.externalConsent.checked=true;els.externalConsent.onchange();els.externalApprove.onclick();};
  const speech=(r,t)=>r.onresult({resultIndex:0,results:[{isFinal:true,0:{transcript:t}}]});
  return {els,tabs,recs,st,archive,pending,copied,approve,speech};
}
async function checkWorkflow(h,assert){
  const {els:e,recs,st,pending,copied,approve,speech}=h;
  assert(st().settings.apiKey===undefined,'legacy key removed');
  assert(!e['tab-home'].hidden&&e['tab-create'].hidden,'home is initial screen');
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
}
test('児童切替・遅延音声・遅延AI・外部送信承認・キー非永続化（DOM模擬）',async()=>{const load=n=>fs.readFileSync(path.join(__dirname,'..',n),'utf8');await checkWorkflow(makeHarness(load('app.js'),load('core.js'),load('index.html')),(ok,label)=>assert.ok(ok,label));});
