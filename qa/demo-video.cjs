'use strict';
// Produce a silent, captioned operation video from a local fictional-data browser only.
const http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {spawnSync}=require('node:child_process'),{chromium}=require('playwright');
const specialist=process.argv.includes('--specialist');
const root=path.join(__dirname,'..'),out=path.join(root,'qa-output'),videoDir=path.join(out,specialist?'video-specialist-temp':'video-temp');
const files=new Set(['index.html','app.js','core.js','backup.js','pwa.js','sw.js','manifest.webmanifest','guide.html','guide.js','icons/icon-48.png','icons/icon-192.png','icons/icon-512.png']);
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.png':'image/png','.webmanifest':'application/manifest+json'};
const server=http.createServer((req,res)=>{
  const p=new URL(req.url,'http://127.0.0.1').pathname,rel=p==='/'?'index.html':p.slice(1);
  if(!files.has(rel)){res.writeHead(404);res.end();return;}
  res.writeHead(200,{'Content-Type':mime[path.extname(rel)]||'application/octet-stream','Cache-Control':'no-store'});res.end(fs.readFileSync(path.join(root,rel)));
});
async function main(){
  fs.mkdirSync(videoDir,{recursive:true});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const origin='http://127.0.0.1:'+server.address().port;
  const browser=await chromium.launch({headless:true,args:['--no-sandbox']});
  let ctx,p,raw,errors=[];
  try{
    ctx=await browser.newContext({viewport:{width:1280,height:800},deviceScaleFactor:1,reducedMotion:'reduce',recordVideo:{dir:videoDir,size:{width:1280,height:800}},serviceWorkers:'block'});
    await ctx.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());
    p=await ctx.newPage();p.on('pageerror',e=>errors.push(e.message));p.on('dialog',d=>d.accept());
    await p.goto(origin+'/');await p.locator('#tab-home').waitFor();
    if(specialist){
      await p.evaluate(()=>{
        const C=window.ShokenCore,id=()=>crypto.randomUUID(),a=C.newArchive(id,'2026/12/09');
        a.activeTerm='2学期';a.classes[0].label='5年1組';const v=C.project(a);
        v.students=C.reconcile([],C.parseRoster('1 練習児童A\n2 練習児童B'),id).students;
        v.settings.recordPresets=[{name:'5年理科',tags:{subject:'理科',unit:'物のとけ方',viewpoint:'思考・判断・表現'}},{name:'6年理科',tags:{subject:'理科',unit:'てこのきまり',viewpoint:'知識・技能'}}];
        C.commitView(a,v);
        const other=C.newClass(a.classes[0].year,'6年1組',id);
        other.students=[{id:id(),name:'練習児童C',num:'1',periods:{'2学期':{memos:[{id:id(),date:'2026/12/09',text:'支点と力点を変えて比較した。',category:'学習',tags:{subject:'理科',unit:'てこのきまり',viewpoint:'知識・技能'}}],shoken:'',pending:'',done:false,comments:{理科:{shoken:'てこの実験で、支点と力点を変えて結果を比較しました。',done:true}}}}}];
        a.classes.push(other);localStorage.setItem('shabetteShoken_v4',JSON.stringify(a));
      });await p.reload();await p.locator('#tab-home').waitFor();
    }
    // The caption rail reserves screen space; no app files or actual data are altered.
    await p.evaluate(()=>{
      const rail=document.createElement('div');rail.id='demo-caption';rail.setAttribute('aria-hidden','true');
      rail.style.cssText='position:fixed;left:0;right:0;bottom:0;height:94px;background:#102e40;color:#fff;z-index:999999;display:flex;align-items:center;padding:10px 26px;gap:18px;pointer-events:none;box-sizing:border-box;box-shadow:0 -3px 14px #0002;font-family:system-ui,sans-serif';
      const tag=document.createElement('span');tag.id='demo-step';tag.style.cssText='flex:none;background:#dbeaf2;color:#17465d;font-weight:800;border-radius:8px;padding:7px 13px;font-size:18px;min-width:140px;text-align:center';
      const box=document.createElement('div');box.style.cssText='min-width:0;flex:1;line-height:1.4';
      const text=document.createElement('div');text.id='demo-text';text.style.cssText='font-size:24px;font-weight:700;white-space:pre-line';
      const foot=document.createElement('div');foot.textContent='しゃべって所見　｜　架空データによる操作例・音声なし';foot.style.cssText='font-size:14px;color:#c2d9e6;margin-top:4px';
      box.append(text,foot);rail.append(tag,box);document.body.append(rail);document.body.style.paddingBottom='104px';
      const dot=document.createElement('div');dot.id='demo-pointer';dot.style.cssText='position:fixed;width:26px;height:26px;border:3px solid #c94b2e;border-radius:50%;background:#fff3;box-shadow:0 0 0 3px #fff9;transform:translate(-50%,-50%);pointer-events:none;z-index:999998;display:none';document.body.append(dot);
    });
    async function caption(step,text){await p.evaluate(({step,text})=>{document.getElementById('demo-step').textContent=step;document.getElementById('demo-text').textContent=text;},{step,text});}
    async function focus(target){
      const l=typeof target==='string'?p.locator(target):target;
      await l.evaluate(e=>e.scrollIntoView({block:'center',inline:'nearest'}));
      const b=await l.boundingBox();if(!b)throw Error('demo target not visible');
      await p.evaluate(({x,y})=>{const d=document.getElementById('demo-pointer');d.style.display='block';d.style.left=x+'px';d.style.top=y+'px';},{x:b.x+b.width/2,y:b.y+b.height/2});
      return l;
    }
    async function click(target){const l=await focus(target);await p.waitForTimeout(500);await l.click();await p.waitForTimeout(450);}
    async function type(target,text){const l=await focus(target);await l.fill(text);await p.waitForTimeout(600);}
    async function hold(ms){await p.waitForTimeout(ms);}
    async function top(){await p.evaluate(()=>scrollTo(0,0));}
    if(specialist){
      await caption('専科教員向け','複数学級・教科・単元の観察と所見を一つのアプリで管理。');await hold(2200);
      await caption('1　授業','登録済みの授業プリセットから、今日の教科・単元・観点を選びます。');await click('#homeRecord');
      await click(p.locator('#namedPresetButtons button').filter({hasText:'5年理科'}));await hold(1800);
      await caption('2　観察','実際に見た行動を記録。教科・単元・観点は記録の分類ラベルです。');
      await type('#inputArea','水の量をそろえ、食塩のとけ方を比較して結果を説明した。');await click('#addMemoBtn');await hold(1600);
      await caption('3　理科所見','所見欄を理科に切り替えます。従来の所見は別欄に残ります。');
      await click('#toFinish');await click('#slotButton');await click(p.locator('#slotChoices button').filter({hasText:/^理科の所見$/}));
      await type('#shokenDraft','物のとけ方の実験では、水の量をそろえて結果を比較し、考えを説明しました。');await click('#completeDraft');await hold(1700);
      await caption('4　記録集計','同年度の学級を横断して、理科の記録件数を確認できます。');
      await click('[data-tab=home]');await click('#homeCoverage');await click('#coverageAllClasses');await click(p.locator('#coverageSubjects button').filter({hasText:/^理科$/}));await focus('#coverageRecorded');await hold(2300);
      await caption('5　完成状況','複数の学級・所見欄を選び、作成状況とExcel用出力を確認します。');await click('#coverageBack');await click('#homeCompletion');await click('#completionAllClasses');await focus('#completionDone');await hold(2400);
      await caption('注意','件数は評価ではありません。所見の事実確認と、学校指定の保存・転記先を守りましょう。');await hold(3000);
      const a=await p.evaluate(()=>JSON.parse(localStorage.getItem('shabetteShoken_v4')));assert(a.classes[0].students[0].periods[a.activeTerm].comments['理科'].done);
    }else{
    await caption('はじめに','気づいたその日に、成長を残す。先生の観察記録手帳');await hold(2500);
    await caption('1　名簿','年度・学級・学期を確認し、名簿を登録します。');await click('#homeRoster');
    await type('#rosterInput','1 練習児童A\n2 練習児童B');await hold(1200);await click('#rosterSaveBtn');
    await caption('2　記録','児童を選び、実際に見た行動を入力して記録します。');await type('#inputArea','理科の実験で、友達に器具の使い方を説明し、一緒に片づけた。');await click('#addMemoBtn');await hold(1800);
    await caption('3　所見','記録を確認し、事実に沿った所見を手入力します。');await click('#toFinish');
    await type('#shokenDraft','理科の実験では、友達に器具の使い方を説明し、片づけにも協力して取り組みました。');await hold(1700);
    await caption('4　確認','字数・表記・事実を確認。AIを使わなくても仕上げられます。');await click('#checkOneDraft');await hold(1600);await click('#completeDraft');await hold(1200);
    await caption('5　書き出し','完成した所見を確認し、Excel用のコピーができます。');await top();await click('[data-tab=export]');await hold(2600);
    await caption('6　バックアップ','全学級・全学期をパスワード付きファイルで保存できます。');await focus('#encryptedBackupBtn');await hold(2000);
    await caption('注意','ブラウザ内保存は暗号化されません。学校の利用ルールを守りましょう。');await hold(3000);
    await top();await click('[data-tab=home]');await caption('まなびたね','しゃべって所見　｜　日々の観察を、学期末の所見につなげる。');await hold(3000);
    const a=await p.evaluate(()=>JSON.parse(localStorage.getItem('shabetteShoken_v4')));assert(a.classes[0].students[0].periods[a.activeTerm].done);
    }
    assert.deepEqual(errors,[]);
    const v=p.video();await p.close();await ctx.close();ctx=null;raw=await v.path();
  }finally{if(ctx)await ctx.close();await browser.close();await new Promise(resolve=>server.close(resolve));}
  const final=path.join(out,specialist?'talk-shoken-specialist-demo.mp4':'talk-shoken-demo.mp4');
  const ff=spawnSync('ffmpeg',['-hide_banner','-loglevel','error','-y','-i',raw,'-an','-vf','fps=30,format=yuv420p','-c:v','libx264','-preset','fast','-crf','20','-movflags','+faststart',final],{encoding:'utf8'});
  if(ff.status!==0)throw Error('MP4変換失敗：'+(ff.stderr||ff.error||ff.status));
  const probe=spawnSync('ffprobe',['-v','error','-show_entries','format=duration,size:stream=codec_name,width,height','-of','json',final],{encoding:'utf8'});
  if(probe.status!==0)throw Error('動画検証失敗');
  const meta=JSON.parse(probe.stdout),duration=Number(meta.format.duration);
  assert(duration>=20&&duration<=90,'想定外の動画時間 '+duration);assert(meta.streams.some(s=>s.codec_name==='h264'&&s.width===1280&&s.height===800));
  fs.writeFileSync(path.join(out,specialist?'specialist-demo-metadata.json':'demo-metadata.json'),JSON.stringify(meta,null,2));fs.rmSync(videoDir,{recursive:true,force:true});
  console.log((specialist?'SPECIALIST_MP4 ':'DEMO_MP4 ')+JSON.stringify(meta));
}
main().catch(e=>{console.error(e);server.close();process.exitCode=1;});
