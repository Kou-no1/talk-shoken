'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),C=require('../core.js');
let i=0;const uid=()=> 'x'+ ++i,date='2026/12/09';
function fixture(){
 const a=C.newArchive(uid,date),v=C.project(a);const c=C.activeClass(a);c.label='5年1組';a.activeTerm='2学期';
 v.students=C.reconcile([],C.parseRoster('1 架空A\n2 架空B'),uid).students;
 v.students[0].memos=[{id:uid(),date,text:'=HYPERLINK("test")\n架空観察',category:'学習',tags:{subject:'理科',unit:'物のとけ方',viewpoint:'知識・技能'}}];
 v.students[1].pending='まだ未保存';C.commitView(a,v);
 const c2=C.newClass(c.year,'5年2組',uid),c3=C.newClass('2025','別年度',uid);
 c2.students=[{id:uid(),name:'架空A',num:'1',periods:{'2学期':{memos:[{id:uid(),date,text:'別学級の観察',category:'学習',tags:{subject:'理科',unit:'物のとけ方',viewpoint:'思考・判断・表現'}}],pending:'',shoken:'',done:false},'1学期':{memos:[{id:uid(),date,text:'旧学期の観察',category:'学習',tags:{subject:'理科'}}],pending:'',shoken:'',done:false}}}];
 a.classes.push(c2,c3);return {a,v,c,c2,c3};
}
test('同年度の選択学級と学期だけを集計、同名を分け未入力を除外',()=>{const {a,v,c,c2,c3}=fixture(),before=JSON.stringify(a);assert.deepEqual(C.comparisonClasses(a).map(x=>x.id),[c.id,c2.id]);const q=C.observationReport(a,v,{subject:'理科'},[c.id,c2.id]);assert.equal(q.total,2);assert.equal(q.recorded,2);assert.equal(q.unrecorded,1);assert.equal(q.rows.length,3);assert.notEqual(q.rows[0].cid,q.rows[2].cid);assert.equal(C.observationReport(a,v,{scope:'全学期',subject:'理科'},[c2.id]).total,2);assert.throws(()=>C.observationReport(a,v,{},[c3.id]));assert.equal(JSON.stringify(a),before);});
test('件数・記録TSVの範囲、ゼロ件・数式対策・改行処理',()=>{const {a,v,c,c2}=fixture();const ids=[c.id,c2.id],filters={subject:'理科',unit:'物のとけ方'};const counts=C.observationTSV(a,v,filters,ids,'counts'),records=C.observationTSV(a,v,filters,ids,'records');assert.equal(counts.rows,3);assert.equal(records.rows,2);assert.ok(counts.text.includes('架空B\t0'));assert.ok(records.text.includes("'=HYPERLINK"));assert.ok(records.text.includes('架空観察'));assert.equal(records.text.split('\r\n').length,3);assert.ok(!records.text.includes('まだ未保存'));assert.ok(!records.text.includes('旧学期の観察'));assert.equal(C.observationTSV(a,v,{subject:'国語'},ids,'records').rows,0);});
test('年度未設定の学級は横断しない',()=>{const {a,v,c,c2}=fixture();c.year='';c2.year='';assert.deepEqual(C.comparisonClasses(a).map(x=>x.id),[c.id]);assert.throws(()=>C.observationReport(a,v,{},[c2.id]));});

test('全学期TSVは学期名を明示し、別学級の現学期以外も漏らさない',()=>{const {a,v,c2}=fixture();const r=C.observationTSV(a,v,{scope:'全学期',subject:'理科'},[c2.id],'records');assert.equal(r.rows,2);assert.ok(r.text.includes('1学期'));assert.ok(r.text.includes('旧学期の観察'));assert.ok(r.text.includes('2学期'));assert.ok(!r.text.includes('HYPERLINK'));});
