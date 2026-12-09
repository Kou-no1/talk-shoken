'use strict';
// Real-browser QA: local HTTP on loopback, fictional records only, no deployment.
const assert=require('node:assert/strict'),http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright');
const root=path.join(__dirname,'..'),output=path.join(root,'qa-output');
const allowed=new Set(['index.html','core.js','backup.js','app.js','pwa.js','sw.js','manifest.webmanifest','guide.html','guide.js','icons/icon-48.png','icons/icon-192.png','icons/icon-512.png']);
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.png':'image/png','.webmanifest':'application/manifest+json'};
const server=http.createServer((req,res)=>{
  const u=new URL(req.url,'http://127.0.0.1'),file=u.pathname==='/'?'index.html':u.pathname.slice(1);
  if(!allowed.has(file)){res.writeHead(404);res.end();return;}
  res.writeHead(200,{'Content-Type':mime[path.extname(file)]||'application/octet-stream','Cache-Control':'no-store'});res.end(fs.readFileSync(path.join(root,file)));
});
const results=[];
async function run(label,fn){try{await fn();results.push({label,passed:true});console.log('PASS '+label);}catch(e){results.push({label,passed:false,error:e.message});console.error('FAIL '+label+': '+e.message);}}
async function visible(p,id){await p.locator('#'+id).waitFor({state:'visible'});}
async function click(p,id){await p.locator('#'+id).click();}
async function noOverflow(p,label){
  const x=await p.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth}));
  assert(x.scroll<=x.width+2,label+': horizontal overflow '+x.scroll+' > '+x.width);
}
async function primarySize(p,ids){
  for(const id of ids){
    const e=p.locator('#'+id),b=await e.boundingBox();assert(b&&b.width>=48&&b.height>=48,id+' touch target '+JSON.stringify(b));
  }
}
async function snapshot(p,name){await p.screenshot({path:path.join(output,name+'.png'),fullPage:true,animations:'disabled'});}
async function getArchive(p){return p.evaluate(()=>JSON.parse(localStorage.getItem('shabetteShoken_v4')));}
async function main(){
  fs.mkdirSync(output,{recursive:true});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const origin='http://127.0.0.1:'+server.address().port;
  const browser=await chromium.launch({headless:true,args:['--no-sandbox']});
  try{
    const context=await browser.newContext({viewport:{width:1024,height:768},reducedMotion:'reduce'});
    await context.route('**/*',route=>route.request().url().startsWith(origin+'/')?route.continue():route.abort());
    const p=await context.newPage(),errors=[];p.on('pageerror',e=>errors.push(e.message));
    let acceptDialogs=true;p.on('dialog',d=>acceptDialogs?d.accept():d.dismiss());
    await p.goto(origin+'/');await visible(p,'tab-home');
    await run('ホーム6幅・横画面・主要CTAタッチ領域',async()=>{
      for(const [w,h] of [[320,700],[375,812],[390,844],[768,1024],[1024,768],[1440,900],[844,390]]){
        await p.setViewportSize({width:w,height:h});
        await noOverflow(p,'home '+w+'x'+h);
        await primarySize(p,['homeRecord','homeFinish','homeRoster','homeExport','homeReview','contextButton']);
        const first=await p.locator('#homeActions > button').first().getAttribute('id');
        assert.equal(first,'homeRoster');
        if(w<=390&&h>=700){
          const b=await p.locator('#homeRoster').boundingBox();assert(b&&b.y+b.height<=h,'initial roster CTA not fully visible '+w+'x'+h);
        }
        await snapshot(p,'home-'+w+'x'+h);
      }
    });
    await run('名簿登録・児童別入力保持・所見の完成・再読み込み',async()=>{
      await p.setViewportSize({width:390,height:844});
      await click(p,'homeRoster');await p.locator('#rosterInput').fill('1 架空 甲\n2 架空 乙');await click(p,'rosterSaveBtn');await visible(p,'recordPanel');
      await p.locator('#inputArea').fill('実験で友達に器具の使い方を説明した。');
      await click(p,'nextStudent');assert.equal(await p.locator('#inputArea').inputValue(),'');
      await p.locator('#inputArea').fill('係活動で道具を片づけた。');
      await click(p,'prevStudent');assert.equal(await p.locator('#inputArea').inputValue(),'実験で友達に器具の使い方を説明した。');
      await click(p,'addMemoBtn');await click(p,'toFinish');await visible(p,'shokenPanel');
      await p.locator('#shokenDraft').fill('理科の実験では、友達に器具の使い方を説明しました。');
      await click(p,'checkOneDraft');await visible(p,'oneDraftIssues');
      await click(p,'completeDraft');
      let a=await getArchive(p),s=a.classes.find(c=>c.id===a.activeClassId).students[0];assert.equal(s.periods[a.activeTerm].done,true);
      await noOverflow(p,'finish');await snapshot(p,'finish-390');
      await p.reload();await visible(p,'tab-home');await click(p,'homeFinish');await visible(p,'shokenPanel');
      assert.equal(await p.locator('#shokenDraft').inputValue(),'理科の実験では、友達に器具の使い方を説明しました。');
    });
    await run('学期切替と旧学期の保持',async()=>{
      await click(p,'contextButton');await p.locator('#termChoices button').filter({hasText:'1学期'}).click();
      await click(p,'homeFinish');assert.equal(await p.locator('#shokenDraft').inputValue(),'');
      await click(p,'contextButton');await p.locator('#termChoices button').filter({hasText:'未分類'}).click();
      await click(p,'homeFinish');assert.equal(await p.locator('#shokenDraft').inputValue(),'理科の実験では、友達に器具の使い方を説明しました。');
    });
    await run('年間観察記録の検索・学期・分類・閲覧のみ',async()=>{
      await click(p,'recordMode');await visible(p,'recordPanel');
      await p.locator('#inputArea').fill('年間記録テスト：理科の協力');await click(p,'addMemoBtn');
      await p.locator('#timelineCount').click();await visible(p,'timelineSearch');
      const before=await getArchive(p);
      await p.locator('#timelineSearch').fill('理科 協力');
      assert((await p.locator('#timelineMatches').textContent()).startsWith('1件 /'));
      assert((await p.locator('#timelineList').textContent()).includes('年間記録テスト'));
      await p.locator('#timelineTerms button').filter({hasText:'1学期'}).click();
      assert((await p.locator('#timelineMatches').textContent()).startsWith('0件 /'));
      await click(p,'timelineClear');await p.locator('#timelineCategories button').filter({hasText:'学習'}).click();
      await click(p,'timelineClear');await noOverflow(p,'timeline filters');await snapshot(p,'annual-search-390');
      assert.deepEqual(await getArchive(p),before);
      await p.locator('#timelineCount').click();
      await p.locator('[data-tab=home]').click();assert.equal(await p.locator('#homeActions > button').first().getAttribute('id'),'homeRecord');
    });
    await run('教科・観点タグの保存・児童分離・観察記録集計',async()=>{
      await click(p,'homeRecord');await visible(p,'recordPanel');
      await p.locator('#recordTagsSummary').click();await visible(p,'memoSubjects');
      await p.locator('#memoSubjects button').filter({hasText:/^理科$/}).click();
      await p.locator('#memoViewpoints button').filter({hasText:/^知識・技能$/}).click();
      await p.locator('#inputArea').fill('架空の教科別記録');await click(p,'nextStudent');
      assert(!(await p.locator('#recordTagsSummary').textContent()).includes('理科'));
      await click(p,'prevStudent');assert((await p.locator('#recordTagsSummary').textContent()).includes('理科'));
      await click(p,'addMemoBtn');
      const before=await getArchive(p);
      const s=before.classes.find(c=>c.id===before.activeClassId).students[0];
      assert(s.periods[before.activeTerm].memos.some(m=>m.text==='架空の教科別記録'&&m.tags.subject==='理科'&&m.tags.viewpoint==='知識・技能'));
      await p.locator('[data-tab=home]').click();await click(p,'homeCoverage');await visible(p,'tab-dashboard');
      await p.locator('#coverageSubjects button').filter({hasText:/^理科$/}).click();
      assert.equal(await p.locator('#coverageTotal').textContent(),'1件');
      assert.equal(await p.locator('#coverageRecorded').textContent(),'1 / 2名');
      assert.equal(await p.locator('#coverageBlank').textContent(),'1名');
      await p.locator('#coverageViewpoints button').filter({hasText:/^知識・技能$/}).click();
      assert.equal(await p.locator('#coverageTotal').textContent(),'1件');
      await noOverflow(p,'coverage');await snapshot(p,'observation-coverage-390');assert.deepEqual(await getArchive(p),before);
      await click(p,'coverageBack');
    });
    await run('単元・専科設定・1件の再分類',async()=>{
      await p.locator('[data-tab=settings]').click();
      await p.locator('#presetSubjects button').filter({hasText:/^理科$/}).click();
      await p.locator('#presetUnit').fill('物のとけ方');await click(p,'savePreset');
      await p.locator('[data-tab=home]').click();await click(p,'homeRecord');await visible(p,'recordPanel');
      if(await p.locator('#recordTags').evaluate(e=>e.open))await p.locator('#recordTagsSummary').click();
      await visible(p,'applyRecordPreset');await click(p,'applyRecordPreset');assert.equal(await p.locator('#memoUnit').inputValue(),'物のとけ方');
      await p.locator('#inputArea').fill('架空の単元別観察');await click(p,'addMemoBtn');
      const a=await getArchive(p),s=a.classes.find(c=>c.id===a.activeClassId).students[0],m=s.periods[a.activeTerm].memos.find(m=>m.text==='架空の単元別観察');
      assert.equal(m.tags.unit,'物のとけ方');
      const row=p.locator('#memoList .memo-item').first();await row.locator('summary').click();await row.locator('.memo-tags').click();await visible(p,'tagEditDialog');
      await p.locator('#tagEditUnit').fill('変更した単元');await click(p,'tagEditSave');await p.locator('#tagEditDialog').waitFor({state:'hidden'});
      const b=await getArchive(p),newMemo=b.classes.find(c=>c.id===b.activeClassId).students[0].periods[b.activeTerm].memos.find(x=>x.id===m.id);
      assert.equal(newMemo.tags.unit,'変更した単元');assert.equal(newMemo.text,m.text);assert.equal(newMemo.date,m.date);
      await p.locator('[data-tab=home]').click();await click(p,'homeCoverage');await click(p,'coverageClear');await p.locator('#coverageUnit').fill('変更した単元');
      assert.equal(await p.locator('#coverageTotal').textContent(),'1件');await noOverflow(p,'unit coverage');await snapshot(p,'unit-coverage-390');
      await click(p,'coverageBack');
    });
    await run('同年度の複数学級・観察記録TSV・閲覧データ不変',async()=>{
      await p.locator('[data-tab=home]').click();await click(p,'contextButton');
      await p.locator('#classYear').evaluate(e=>{const d=e.closest('details');if(d)d.open=true;});
      await p.locator('#classYear').fill('2026');await p.locator('#classLabel').fill('5年1組');await click(p,'renameClass');await click(p,'contextClose');
      await click(p,'contextButton');await p.locator('#classYear').evaluate(e=>{const d=e.closest('details');if(d)d.open=true;});await p.locator('#classYear').fill('2026');await p.locator('#classLabel').fill('5年2組');await click(p,'addClass');
      await click(p,'homeRoster');await p.locator('#rosterInput').fill('1 架空 丙');await click(p,'rosterSaveBtn');
      await p.locator('#inputArea').fill('別学級の観察記録');await click(p,'addMemoBtn');
      await p.locator('[data-tab=home]').click();await click(p,'homeCoverage');await click(p,'coverageAllClasses');
      assert.equal(await p.locator('#coverageClassRows > div').count(),2);
      assert.equal(await p.locator('#coverageRecorded').textContent(),'2 / 3名');
      const before=await getArchive(p);
      await p.locator('details').filter({has:p.locator('#coverageExportModes')}).locator('summary').click();
      await p.locator('#coverageExportModes button').filter({hasText:'観察記録一覧'}).click();
      acceptDialogs=false;
      try{await click(p,'coverageCopy');assert.deepEqual(await getArchive(p),before);}finally{acceptDialogs=true;}
      const downloadPromise=p.waitForEvent('download');await click(p,'coverageDownload');const download=await downloadPromise;
      const raw=fs.readFileSync(await download.path(),'utf8');
      assert(download.suggestedFilename().endsWith('.tsv'));assert(raw.includes('5年1組')&&raw.includes('5年2組')&&raw.includes('別学級の観察記録'));
      assert.equal(raw.charCodeAt(0),0xfeff);
      await noOverflow(p,'cross-class coverage');await snapshot(p,'class-coverage-390');
      assert.deepEqual(await getArchive(p),before);
      await click(p,'coverageBack');await click(p,'contextButton');await p.locator('#classChoices button').filter({hasText:'5年1組'}).click();
    });
    await run('複数授業プリセット・教科別所見の独立保存',async()=>{
      await p.locator('[data-tab=settings]').click();
      await p.locator('#presetSubjects button').filter({hasText:/^理科$/}).click();
      await p.locator('#namedPresetName').fill('5年理科');await p.locator('#presetUnit').fill('物のとけ方');await click(p,'saveNamedPreset');
      await p.locator('#namedPresetName').fill('6年理科');await p.locator('#presetUnit').fill('てこ');await click(p,'saveNamedPreset');
      await p.locator('[data-tab=home]').click();await click(p,'homeRecord');
      await p.locator('#namedPresetButtons button').filter({hasText:'6年理科'}).click();
      assert.equal(await p.locator('#memoUnit').inputValue(),'てこ');
      await click(p,'toFinish');const original=await p.locator('#shokenDraft').inputValue();
      const slot=async label=>{await click(p,'slotButton');await p.locator('#slotChoices button').filter({hasText:label}).click();};
      await slot(/^理科の所見$/);assert.equal(await p.locator('#shokenDraft').inputValue(),'');
      await p.locator('#shokenDraft').fill('架空の理科所見です。');await click(p,'completeDraft');
      await slot(/^道徳の所見$/);assert.equal(await p.locator('#shokenDraft').inputValue(),'');
      await p.locator('#shokenDraft').fill('架空の道徳所見です。');
      await slot(/^理科の所見$/);assert.equal(await p.locator('#shokenDraft').inputValue(),'架空の理科所見です。');
      await noOverflow(p,'subject comments');await snapshot(p,'subject-comments-390');
      await slot(/^従来の所見（共通欄）$/);assert.equal(await p.locator('#shokenDraft').inputValue(),original);
      await p.reload();await visible(p,'tab-home');await click(p,'homeFinish');await slot(/^理科の所見$/);
      assert.equal(await p.locator('#shokenDraft').inputValue(),'架空の理科所見です。');
      await slot(/^従来の所見（共通欄）$/);
    });
    await run('学級・教科別完成状況と所見TSV',async()=>{
      await p.locator('[data-tab=home]').click();await click(p,'homeCompletion');await visible(p,'tab-completion');await click(p,'completionAllClasses');
      await p.locator('#completionSlots button').filter({hasText:/^理科の所見$/}).click();
      await p.locator('#completionModes button').filter({hasText:/^すべて$/}).click();
      const before=await getArchive(p),pending=p.waitForEvent('download');await click(p,'completionDownload');const file=await pending;
      const raw=fs.readFileSync(await file.path(),'utf8');assert(raw.includes('理科の所見')&&raw.includes('架空の理科所見')&&!raw.includes('架空の道徳所見'));
      assert(raw.includes('5年1組')&&raw.includes('5年2組'));assert.equal(raw.charCodeAt(0),0xfeff);assert.deepEqual(await getArchive(p),before);assert.equal(before.schemaVersion,5);
      await noOverflow(p,'completion report');await snapshot(p,'completion-report-390');
      const row=p.locator('#completionRows article').filter({hasText:'5年2組'}).filter({hasText:'理科の所見'}).first();
      await row.locator('button').click();await visible(p,'shokenPanel');
      assert((await p.locator('#activeContext').textContent()).includes('5年2組'));assert.equal(await p.locator('#slotCurrent').textContent(),'理科の所見');
      assert((await p.locator('#stuName').textContent()).includes('架空 丙'));
      const after=await getArchive(p);assert.deepEqual(after.classes,before.classes);
      await click(p,'contextButton');await p.locator('#classChoices button').filter({hasText:'5年1組'}).click();
      await click(p,'slotButton');await p.locator('#slotChoices button').filter({hasText:/^従来の所見（共通欄）$/}).click();
    });
    await run('学校ルール・端末内校正',async()=>{
      await p.locator('[data-tab=settings]').click();await p.locator('#schoolRules').fill('友だち → 友達');await click(p,'saveSchoolRules');
      await p.locator('[data-tab=create]').click();await click(p,'finishMode');
      await p.locator('#shokenDraft').fill('友だちと協力しました。');await click(p,'checkOneDraft');
      assert((await p.locator('#oneDraftIssues').textContent()).includes('学校の表記ルール'));
      await p.locator('[data-tab=review]').click();await click(p,'runQuality');assert((await p.locator('#qualityResults').textContent()).includes('学校の表記ルール'));
      await snapshot(p,'review-390');
    });
    await run('実Web Crypto・誤パスワード・改ざん検出',async()=>{
      const ok=await p.evaluate(async()=>{
        const b=window.ShokenBackup,pw='架空データのテスト専用パスワード123',payload={students:[{name:'練習児童',text:'記録'}]};
        if(!b.available())return false;
        const a=await b.encrypt(payload,pw),x=await b.decrypt(a,pw),other=await b.encrypt(payload,pw);
        let wrong=false,changed=false;
        try{await b.decrypt(a,'incorrect password');}catch(e){wrong=true;}
        const raw=atob(a.data),tampered=btoa(String.fromCharCode(raw.charCodeAt(0)^1)+raw.slice(1));
        try{await b.decrypt({...a,data:tampered},pw);}catch(e){changed=true;}
        return JSON.stringify(x)===JSON.stringify(payload)&&a.salt!==other.salt&&a.iv!==other.iv&&wrong&&changed&&!JSON.stringify(a).includes('練習児童');
      });assert.equal(ok,true);
    });
    await run('暗号化バックアップの画面操作・誤パスワード・取消・完全復元',async()=>{
      await p.locator('[data-tab=export]').click();
      const original=await getArchive(p),pw='架空データ専用パスワード2026';
      await click(p,'encryptedBackupBtn');await visible(p,'backupDialog');
      await p.locator('#backupPassword').fill(pw);await p.locator('#backupRepeat').fill('別のパスワード');
      await click(p,'backupSubmit');await p.locator('#backupError').filter({hasText:'一致しません'}).waitFor();
      await p.locator('#backupRepeat').fill(pw);
      const downloaded=p.waitForEvent('download');await click(p,'backupSubmit');const download=await downloaded;
      const raw=fs.readFileSync(await download.path(),'utf8');
      assert(!raw.includes('架空 甲'));assert.equal(JSON.parse(raw).cipher,'AES-256-GCM');
      await p.locator('#backupDialog').waitFor({state:'hidden'});
      await p.locator('[data-tab=create]').click();await click(p,'recordMode');await visible(p,'recordPanel');
      // Add an unsaved synthetic change after exporting, then verify refusal paths keep it.
      await p.locator('#inputArea').fill('バックアップ作成後の架空メモ');
      const changed=await getArchive(p);assert.notDeepEqual(changed,original);
      await p.locator('[data-tab=export]').click();
      const restoreFile={name:'synthetic.encrypted.json',mimeType:'application/json',buffer:Buffer.from(raw)};
      await p.locator('#importFile').setInputFiles(restoreFile);await visible(p,'backupDialog');
      await p.locator('#backupPassword').fill('wrong-password');await click(p,'backupSubmit');
      await p.locator('#backupError').filter({hasText:'復号できません'}).waitFor();
      assert.deepEqual(await getArchive(p),changed);
      acceptDialogs=false;
      try{
        await p.locator('#backupPassword').fill(pw);await click(p,'backupSubmit');await p.locator('#backupDialog').waitFor({state:'hidden'});
        assert.deepEqual(await getArchive(p),changed);
      }finally{acceptDialogs=true;}
      await p.locator('#importFile').setInputFiles(restoreFile);await visible(p,'backupDialog');
      await p.locator('#backupPassword').fill(pw);await click(p,'backupSubmit');await p.locator('#backupDialog').waitFor({state:'hidden'});
      assert.deepEqual(await getArchive(p),original);
      assert.equal(await p.locator('#backupPassword').inputValue(),'');
      await p.reload();await visible(p,'tab-home');assert.deepEqual(await getArchive(p),original);
    });
    await run('キーボードで主要入口・記録と仕上げを移動',async()=>{
      await p.locator('[data-tab=home]').click();await p.locator('#homeRecord').focus();
      assert.equal(await p.evaluate(()=>document.activeElement.id),'homeRecord');
      await p.keyboard.press('Enter');await visible(p,'recordPanel');
      await p.locator('#finishMode').focus();await p.keyboard.press('Space');await visible(p,'shokenPanel');
      await p.locator('[data-tab=home]').focus();await p.keyboard.press('Enter');await visible(p,'tab-home');
    });
    await run('練習ページを完了しても実データを変えない',async()=>{
      const before=JSON.stringify(await getArchive(p));
      const g=await context.newPage();g.on('pageerror',e=>errors.push(e.message));await g.goto(origin+'/guide.html');await g.setViewportSize({width:320,height:700});
      await noOverflow(g,'guide');assert(await g.locator('#practiceNext1').isDisabled());
      await g.locator('[data-student=A]').click();await click(g,'practiceNext1');await g.locator('#recordChoices button').first().click();await click(g,'practiceNext2');
      await g.locator('#draftChoices button').first().click();assert(await g.locator('#practiceNext3').isDisabled());
      await g.locator('#draftChoices button').last().click();await click(g,'practiceNext3');await visible(g,'practice4');assert((await g.locator('#exportStudent').textContent()).includes('練習児童A'));
      await snapshot(g,'guide-320');await click(g,'practiceRestart');await visible(g,'practice1');await g.close();
      assert.equal(JSON.stringify(await getArchive(p)),before);
    });
    await run('Service Worker・通信断・再起動・手入力',async()=>{
      await p.evaluate(async()=>{await navigator.serviceWorker.ready;});
      await p.reload();await p.waitForFunction(()=>!!navigator.serviceWorker.controller);
      await p.evaluate(async()=>{const names=await caches.keys();const name=names.find(k=>k.startsWith('talk-shoken-shell:'));if(!name)throw Error('cache missing');const cache=await caches.open(name);const entries=await cache.keys();if(entries.length!==11||entries.some(r=>r.url.includes('anthropic')))throw Error('cache contents');});
      await context.setOffline(true);
      try{
        await p.reload();await visible(p,'tab-home');await click(p,'homeRecord');assert(await p.locator('#micBtn').isDisabled());
        await p.locator('#inputArea').fill('通信断でも記録できる。');await click(p,'addMemoBtn');
        const a=await getArchive(p),s=a.classes.find(c=>c.id===a.activeClassId).students[0];assert(s.periods[a.activeTerm].memos.some(m=>m.text==='通信断でも記録できる。'));
        const g=await context.newPage();await g.goto(origin+'/guide.html');await visible(g,'practice1');await g.close();
      }finally{await context.setOffline(false);}
    });
    await run('v4移行の取消・承認・未来版拒否・保存競合の保護',async()=>{
      const previous=await getArchive(p);previous.schemaVersion=4;const seed=JSON.stringify(previous);
      const isolated=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block'});
      await isolated.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());
      await isolated.addInitScript(raw=>{if(location.origin!=='null'&&localStorage.getItem('shabetteShoken_v4')===null)localStorage.setItem('shabetteShoken_v4',raw);},seed);
      const g=await isolated.newPage();let allowMigration=false;
      g.on('dialog',d=>d.type()==='beforeunload'||allowMigration?d.accept():d.dismiss());
      const read=()=>g.evaluate(()=>localStorage.getItem('shabetteShoken_v4'));
      try{
        await g.goto(origin+'/');await visible(g,'tab-home');
        assert.equal(await read(),seed);assert((await g.locator('#storageStatus').textContent()).includes('移行未承認'));
        await click(g,'homeRecord');await g.locator('#inputArea').fill('移行取消中の入力');assert.equal(await read(),seed);
        allowMigration=true;await g.reload();await visible(g,'tab-home');
        const migrated=JSON.parse(await read());assert.equal(migrated.schemaVersion,5);
        assert.deepEqual(migrated.classes,previous.classes);
        const future=JSON.stringify({...migrated,schemaVersion:99});
        await g.evaluate(raw=>localStorage.setItem('shabetteShoken_v4',raw),future);
        await g.reload();await visible(g,'tab-home');assert.equal(await read(),future);assert((await g.locator('#storageStatus').textContent()).includes('読み込めません'));
        await g.evaluate(raw=>localStorage.setItem('shabetteShoken_v4',raw),JSON.stringify(migrated));
        await g.reload();await visible(g,'tab-home');
        const competing=JSON.stringify({...migrated,settings:{...migrated.settings,targetChars:222}});
        await g.evaluate(raw=>localStorage.setItem('shabetteShoken_v4',raw),competing);
        await click(g,'homeRecord');await g.locator('#inputArea').fill('競合時の入力');
        assert.equal(await read(),competing);assert((await g.locator('#storageStatus').textContent()).includes('上書きを停止'));
      }finally{await isolated.close();}
    });
    await run('JavaScript実行エラーなし',async()=>assert.deepEqual(errors,[]));
    await context.close();
  }finally{await browser.close();await new Promise(resolve=>server.close(resolve));fs.writeFileSync(path.join(output,'results.json'),JSON.stringify(results,null,2));}
  if(results.some(r=>!r.passed))process.exitCode=1;
}
main().catch(e=>{console.error(e);server.close();process.exitCode=1;});
