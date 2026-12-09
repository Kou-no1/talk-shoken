'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'..','sw.js'),'utf8');
function setup(){
 const events={},scope='https://example.test/talk-shoken/',entries=new Map(),deleted=[],added=[],fetched=[];
 const self={registration:{scope},addEventListener:(k,fn)=>events[k]=fn};
 const caches={open:async()=>({addAll:async reqs=>{for(const r of reqs){added.push(r.url);entries.set(r.url,'cached:'+r.url);}},match:async key=>entries.get(key)}),keys:async()=>['talk-shoken-shell:'+scope+':5.0.0','talk-shoken-shell:'+scope+':5.0.1','unrelated-cache'],delete:async k=>{deleted.push(k);}};
 new Function('self','caches','fetch','URL','Request',source)(self,caches,async req=>{fetched.push(req.url);return 'network';},URL,Request);
 const lifecycle=async k=>{let p;events[k]({waitUntil:x=>p=x});await p;};
 const request=(url,method='GET',mode='cors')=>{let p;events.fetch({request:{url,method,mode},respondWith:x=>p=x});return p;};
 return {scope,added,deleted,fetched,lifecycle,request};
}
test('固定アプリシェルのみをキャッシュし、自分の旧版だけを削除',async()=>{const h=setup();await h.lifecycle('install');assert.equal(h.added.length,11);assert.ok(h.added.every(x=>x.startsWith(h.scope)));await h.lifecycle('activate');assert.deepEqual(h.deleted,['talk-shoken-shell:'+h.scope+':5.0.0']);});
test('オフライン用ナビゲーション・静的JS、外部API・POST・他サイト・不明なURLを除外',async()=>{const h=setup();await h.lifecycle('install');assert.equal(await h.request(h.scope,'GET','navigate'),'cached:'+h.scope+'index.html');assert.equal(await h.request(h.scope+'app.js'),'cached:'+h.scope+'app.js');assert.equal(await h.request(h.scope+'guide.html','GET','navigate'),'cached:'+h.scope+'guide.html');assert.equal(h.request('https://api.anthropic.com/v1/messages','POST'),undefined);assert.equal(h.request(h.scope+'index.html','POST'),undefined);assert.equal(h.request('https://example.test/another/app.js'),undefined);assert.equal(h.request(h.scope+'records.json'),undefined);assert.equal(h.request(h.scope+'app.js?private=1'),undefined);assert.equal(h.fetched.length,0);});
