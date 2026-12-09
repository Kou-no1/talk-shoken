'use strict';
// Local synthetic-data smoke tests. Linux WebKit is not an actual iOS device.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),http=require('node:http'),pw=require('playwright');
const engine=process.argv[2];if(!['firefox','webkit'].includes(engine))throw Error('Use firefox or webkit');
const root=path.join(__dirname,'..'),out=path.join(root,'qa-compat-'+engine);
const files=new Set(['index.html','app.js','core.js','backup.js','pwa.js','sw.js','manifest.webmanifest','guide.html','guide.js','icons/icon-48.png','icons/icon-192.png','icons/icon-512.png']);
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.png':'image/png','.webmanifest':'application/manifest+json'};
let originDown=false,served=0;
const server=http.createServer((req,res)=>{
  if(originDown){req.socket.destroy();return;}
  served++;
  const p=new URL(req.url,'http://127.0.0.1').pathname,rel=p==='/'?'index.html':p.slice(1);
  if(!files.has(rel)){res.writeHead(404);res.end();return;}
  res.writeHead(200,{'Content-Type':mime[path.extname(rel)]||'application/octet-stream','Cache-Control':'no-store'});res.end(fs.readFileSync(path.join(root,rel)));
});
const results=[];
async function run(label,fn){try{await fn();results.push({label,passed:true});console.log('PASS '+engine+' '+label);}catch(e){results.push({label,passed:false,error:e.message});console.error('FAIL '+engine+' '+label+': '+e.message);}}
async function click(p,id){await p.locator('#'+id).click();}
async function show(p,id){await p.locator('#'+id).waitFor({state:'visible'});}
async function archive(p){return p.evaluate(()=>JSON.parse(localStorage.getItem('shabetteShoken_v4')));}
async function shot(p,name){await p.screenshot({path:path.join(out,name+'.png'),fullPage:true,animations:'disabled'});}
async function main(){
  fs.mkdirSync(out,{recursive:true});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const origin='http://127.0.0.1:'+server.address().port;let browser,context;const errors=[];
  try{
    browser=await pw[engine].launch({headless:true});context=await browser.newContext({viewport:{width:390,height:844},reducedMotion:'reduce',acceptDownloads:true});
    await context.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());
    const p=await context.newPage();p.setDefaultTimeout(12000);p.on('pageerror',e=>errors.push(e.message));p.on('dialog',d=>d.accept());
    await p.goto(origin+'/');await show(p,'tab-home');
    await run('初回表示・主要CTA・横はみ出し',async()=>{
      for(const [width,height] of [[320,700],[390,844],[768,1024]]){
        await p.setViewportSize({width,height});
        const x=await p.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth}));assert(x.scroll<=x.width+2);
        const b=await p.locator('#homeRoster').boundingBox();assert(b&&b.width>=48&&b.height>=48&&b.y+b.height<=height,'roster CTA must be visible and touchable');await shot(p,'home-'+width);
      }
    });
    await run('名簿・記録・教科別所見・再読み込み',async()=>{
      await p.setViewportSize({width:390,height:844});await click(p,'homeRoster');await p.locator('#rosterInput').fill('1 練習児童A\n2 練習児童B');await click(p,'rosterSaveBtn');await show(p,'recordPanel');
      await p.locator('#inputArea').fill('器具の使い方を説明した。');await click(p,'addMemoBtn');await click(p,'toFinish');await p.locator('#shokenDraft').fill('共通欄の架空所見。');
      await click(p,'slotButton');await p.locator('#slotChoices button').filter({hasText:/^理科の所見$/}).click();assert.equal(await p.locator('#shokenDraft').inputValue(),'');
      await p.locator('#shokenDraft').fill('理科の架空所見。');await click(p,'completeDraft');
      const saved=await archive(p),period=saved.classes[0].students[0].periods[saved.activeTerm];
      assert.equal(period.shoken,'共通欄の架空所見。');assert.equal(period.comments['理科'].shoken,'理科の架空所見。');assert.equal(period.comments['理科'].done,true);
      await p.reload();await show(p,'tab-home');await click(p,'homeFinish');await click(p,'slotButton');await p.locator('#slotChoices button').filter({hasText:/^理科の所見$/}).click();
      assert.equal(await p.locator('#shokenDraft').inputValue(),'理科の架空所見。');await shot(p,'subject-comment');
    });
    await run('完成状況・対象所見への直接移動',async()=>{
      await p.locator('[data-tab=home]').click();await click(p,'homeCompletion');await show(p,'tab-completion');assert.equal(await p.locator('#completionDone').textContent(),'1 / 2');
      await p.locator('#completionRows article').filter({hasText:'練習児童A'}).first().locator('button').click();await show(p,'shokenPanel');assert.equal(await p.locator('#slotCurrent').textContent(),'理科の所見');assert.equal(await p.locator('#shokenDraft').inputValue(),'理科の架空所見。');
    });
    await run('実Web Crypto・改ざん拒否',async()=>{
      assert(await p.evaluate(async()=>{const b=window.ShokenBackup,pw='架空互換性テスト専用12345',v={schemaVersion:5,sample:'練習記録'};if(!b?.available())return false;
        const e=await b.encrypt(v,pw),r=await b.decrypt(e,pw);let refused=false;const raw=atob(e.data);
        try{await b.decrypt({...e,data:btoa(String.fromCharCode(raw.charCodeAt(0)^1)+raw.slice(1))},pw);}catch(e){refused=true;}
        return refused&&JSON.stringify(r)===JSON.stringify(v)&&!JSON.stringify(e).includes('練習記録');
      }));
    });
    await run('Service Worker・オフライン再起動・手入力',async()=>{
      await p.waitForFunction(async()=>!!(await navigator.serviceWorker.getRegistration())?.active,null,{timeout:20000});
      await p.reload();await p.waitForFunction(()=>!!navigator.serviceWorker.controller,null,{timeout:20000});
      const cacheOK=await p.evaluate(async()=>{const keys=await caches.keys(),key=keys.find(k=>k.startsWith('talk-shoken-shell:'));if(!key)return false;const c=await caches.open(key);return (await c.keys()).length===11;});
      assert(cacheOK,'static shell must be cached before interruption');
      // Playwright setOffline can short-circuit navigation before the service worker in some engines.
      // Instead make the real local origin unreachable, keeping the browser's SW network path intact.
      // No successful HTTP responses can come from the origin during this test.
      const baseline=served;originDown=true;server.closeAllConnections();
      try{
        await p.goto(origin+'/index.html');await show(p,'tab-home');
        assert(await p.evaluate(()=>!!navigator.serviceWorker.controller));
        await click(p,'homeRecord');await p.locator('#inputArea').fill('通信断での架空観察');await click(p,'addMemoBtn');
        const saved=await archive(p);assert(saved.classes[0].students[0].periods[saved.activeTerm].memos.some(m=>m.text==='通信断での架空観察'));
        assert.equal(served,baseline,'origin must not serve anything during outage');
      }finally{originDown=false;}
    });
    await run('ブラウザ通信断状態で開いている画面から手入力',async()=>{
      await context.setOffline(true);
      try{
        await p.waitForFunction(()=>navigator.onLine===false,null,{timeout:10000});
        await p.locator('#inputArea').fill('オフライン状態で追記');await click(p,'addMemoBtn');
        const saved=await archive(p);assert(saved.classes[0].students[0].periods[saved.activeTerm].memos.some(m=>m.text==='オフライン状態で追記'));
        assert(await p.locator('#micBtn').isDisabled());
      }finally{await context.setOffline(false);}
    });
    await run('JavaScriptエラーなし',async()=>assert.deepEqual(errors,[]));
  }finally{if(context)await context.close();if(browser)await browser.close();await new Promise(resolve=>server.close(resolve));fs.writeFileSync(path.join(out,'results.json'),JSON.stringify(results,null,2));}
  if(results.some(x=>!x.passed))process.exitCode=1;
}
main().catch(e=>{console.error(e);server.close();process.exitCode=1;});
