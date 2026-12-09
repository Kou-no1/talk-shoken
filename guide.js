'use strict';
function createPractice(){
  const examples={
    A:{name:'練習児童A',records:[
      {record:'理科の実験で、友達に器具の使い方を説明し、一緒に片づけた。',good:'理科の実験では、友達に器具の使い方を説明し、片づけにも協力して取り組みました。',bad:'理科の学習が学年で最も得意で、いつも友達全員を指導していました。'},
      {record:'計算の間違いを見直し、別の解き方をノートに書いた。',good:'計算の間違いを見直し、別の解き方をノートにまとめる姿が見られました。',bad:'計算問題は一度も間違えず、どの問題にも正解しました。'}
    ]},
    B:{name:'練習児童B',records:[
      {record:'話し合いで友達の意見を聞き、自分の考えを伝えた。',good:'話し合いでは、友達の意見を聞きながら、自分の考えを伝える姿が見られました。',bad:'どの話し合いでも全員の意見をまとめ、必ず正しい結論を出しました。'},
      {record:'係活動で、使った道具を決められた場所に戻した。',good:'係活動では、使った道具を決められた場所に戻していました。',bad:'どんな仕事にも完璧に取り組み、困ったことは一度もありませんでした。'}
    ]}
  };
  function initial(){return {step:1,student:null,record:null,draft:null};}
  function selectStudent(s,key){if(s.step!==1||!Object.hasOwn(examples,key))return s;return {...s,student:key,record:null,draft:null};}
  function chooseRecord(s,index){if(s.step!==2||!Number.isInteger(index)||!examples[s.student]?.records[index])return s;return {...s,record:index,draft:null};}
  function chooseDraft(s,kind){if(s.step!==3||!['supported','unsupported'].includes(kind))return s;return {...s,draft:kind};}
  function next(s){
    if(s.step===1&&s.student)return {...s,step:2};
    if(s.step===2&&s.record!==null)return {...s,step:3,draft:null};
    if(s.step===3&&s.draft==='supported')return {...s,step:4};
    return s;
  }
  function back(s){return s.step===2?{...s,step:1,record:null,draft:null}:s.step===3?{...s,step:2,draft:null}:s;}
  return {examples,initial,selectStudent,chooseRecord,chooseDraft,next,back};
}
if(typeof module==='object'&&module.exports)module.exports=createPractice();
else (() => {
  const C=createPractice(),$=id=>document.getElementById(id);let state=C.initial();
  const message=t=>$('practiceMessage').textContent=t;
  function choices(parent,items,current,handler){
    parent.replaceChildren();
    for(const [value,label] of items){
      const b=document.createElement('button');b.type='button';b.className='choice';b.textContent=label;b.setAttribute('aria-pressed',String(value===current));
      b.addEventListener('click',()=>{handler(value);for(const child of parent.children)child.setAttribute('aria-pressed',String(child===b));});parent.append(b);
    }
  }
  function render(focus=false){
    for(let i=1;i<=4;i++){
      $('practice'+i).hidden=i!==state.step;const li=$('flow'+i);
      if(i===state.step)li.setAttribute('aria-current','step');else li.removeAttribute('aria-current');
      li.dataset.complete=String(i<state.step);
    }
    const person=C.examples[state.student];
    for(const b of $('studentChoices').querySelectorAll('button'))b.setAttribute('aria-pressed',String(b.dataset.student===state.student));
    $('practiceNext1').disabled=!person;
    if(state.step===2){
      $('practiceStudent').textContent=person.name+' の記録';
      choices($('recordChoices'),person.records.map((r,i)=>[i,r.record]),state.record,v=>{state=C.chooseRecord(state,v);$('practiceNext2').disabled=state.record===null;message('観察した行動を選択しました。保存を試せます。');});
      $('practiceNext2').disabled=state.record===null;
    }else if(state.step===3){
      const record=person.records[state.record];$('practiceEvidence').textContent=record.record;
      const items=state.record%2===0?[['unsupported',record.bad],['supported',record.good]]:[['supported',record.good],['unsupported',record.bad]];
      choices($('draftChoices'),items,state.draft,v=>{
        state=C.chooseDraft(state,v);$('practiceNext3').disabled=state.draft!=='supported';
        message(v==='supported'?'記録にある事実を使った文章です。':'記録にはない成果や断定が含まれています。もう一つの文章を確認してください。');
      });$('practiceNext3').disabled=state.draft!=='supported';
    }else if(state.step===4){
      $('exportStudent').textContent=person.name;$('exportDraft').textContent=person.records[state.record].good;
    }
    if(focus){const h=$('practice'+state.step).querySelector('h3');h.setAttribute('tabindex','-1');h.focus();}
  }
  $('studentChoices').querySelectorAll('button').forEach(b=>b.addEventListener('click',()=>{state=C.selectStudent(state,b.dataset.student);render();message('記録する児童を選択しました。');}));
  function advance(){const old=state;state=C.next(state);if(state===old)return;render(true);message(state.step===2?'観察記録を選んでください。':state.step===3?'記録に沿う所見を選んでください。':'練習が完了しました。実際のデータは変更していません。');}
  function goBack(){state=C.back(state);render(true);message('前の操作へ戻りました。');}
  for(const id of ['practiceNext1','practiceNext2','practiceNext3'])$(id).addEventListener('click',advance);
  for(const id of ['practiceBack2','practiceBack3'])$(id).addEventListener('click',goBack);
  $('practiceRestart').addEventListener('click',()=>{state=C.initial();render(true);message('架空の児童を選んでください。');});
  render();
})();
