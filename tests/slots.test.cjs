'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),C=require('../core.js');
let n=0;const uid=()=> 's'+ ++n,date='2026/12/09';
test('従来の所見・教科別所見・完成状態が独立して往復する',()=>{
 const a=C.migrateArchive({students:[{id:'A',name:'架空児童',memos:[{text:'旧記録'}],shoken:'従来欄',done:true}]},uid,date);
 const sci=C.project(a,'理科');assert.equal(sci.students[0].shoken,'');sci.students[0].shoken='理科所見';sci.students[0].done=true;C.commitView(a,sci);
 const eth=C.project(a,'道徳');eth.students[0].shoken='道徳所見';C.commitView(a,eth);
 const restored=C.normalizeArchive(JSON.parse(JSON.stringify(a)),uid,date);
 assert.equal(C.project(restored).students[0].shoken,'従来欄');assert.equal(C.project(restored).students[0].done,true);
 assert.equal(C.project(restored,'理科').students[0].shoken,'理科所見');assert.equal(C.project(restored,'理科').students[0].done,true);
 assert.equal(C.project(restored,'道徳').students[0].shoken,'道徳所見');assert.equal(C.project(restored,'道徳').students[0].done,false);
});
test('記録変更は完成を再確認対象にするが、本文は保持',()=>{
 const a=C.migrateArchive({students:[{name:'架空児童',shoken:'従来',done:true}]},uid,date);
 let v=C.project(a,'理科');v.students[0].shoken='理科';v.students[0].done=true;C.commitView(a,v);
 v.students[0].memos.push({id:uid(),date,text:'実験記録',category:'学習',tags:{subject:'理科'}});v.students[0].done=false;C.commitView(a,v);
 assert.equal(C.project(a).students[0].shoken,'従来');assert.equal(C.project(a).students[0].done,false);assert.equal(C.project(a,'理科').students[0].shoken,'理科');assert.equal(C.project(a,'理科').students[0].done,false);
 assert.equal(C.slotMemos(v.students[0],'道徳').length,0);assert.equal(C.slotMemos(v.students[0],'理科').length,1);
});
test('授業プリセットは任意・重複・上限を検証',()=>{
 assert.deepEqual(C.settings({}).recordPresets,[]);
 const r=C.namedPresets([{name:'5年理科',tags:{subject:'理科',unit:'物のとけ方'}},{name:'6年理科',tags:{subject:'理科',unit:'てこ'}}]);assert.equal(r.length,2);assert.equal(C.settings({recordPresets:r}).recordPresets[1].tags.unit,'てこ');
 assert.throws(()=>C.namedPresets([r[0],r[0]]));assert.throws(()=>C.namedPresets([{name:'空',tags:{}}]));assert.throws(()=>C.project(C.newArchive(uid,date),'不正'));
});
