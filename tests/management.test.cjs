'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),C=require('../core.js');
let i=0;const id=()=> 'id'+ ++i,date='2026/12/08';
test('進級名簿は独立ID、記録をコピーしない',()=>{const a=C.migrateArchive({students:[{id:'student1',name:'架空 甲',num:'1',memos:[{id:'oldmemo',text:'過年度の観察'}],shoken:'完成文',done:true}]},id,date),original=JSON.stringify(a);const c=C.cloneRosterClass(a,'2027','6年1組',id);assert.equal(c.students[0].name,'架空 甲');assert.equal(c.students[0].num,'1');assert.notEqual(c.students[0].id,'student1');assert.deepEqual(c.students[0].periods,{});assert.equal(JSON.stringify(a),original);assert.equal(C.project(a).students[0].shoken,'完成文');});
test('複製先の年度・重複名を検証',()=>{const a=C.migrateArchive({students:[{name:'架空 甲'}]},id,date);assert.throws(()=>C.cloneRosterClass(a,'','新学級',id));const c=C.cloneRosterClass(a,'2027','新学級',id);a.classes.push(c);assert.throws(()=>C.cloneRosterClass(a,'2027','新学級',id));});
