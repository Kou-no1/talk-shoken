'use strict';
(() => {
  const $=id=>document.getElementById(id),status=$('pwaStatus'),install=$('installApp'),update=$('checkAppUpdate');
  let reg=null,deferred=null;
  const message=t=>{status.textContent=t;};
  window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();deferred=e;install.hidden=false;});
  window.addEventListener('appinstalled',()=>{deferred=null;install.hidden=true;message('ホーム画面への追加を確認しました。保存領域を確認してください。');});
  install.onclick=async()=>{
    if(!deferred)return;const p=deferred;deferred=null;install.hidden=true;
    try{await p.prompt();const result=await p.userChoice;if(result?.outcome==='accepted')message('追加が承認されました。ホーム画面から開いてください。');}catch(e){message('追加できませんでした。ブラウザの追加メニューを確認してください。');}
  };
  function reflect(){
    if(!reg)return;
    if(reg.waiting){message('新しい版の準備ができました。記録を保存して全タブを閉じ、開き直してください。');return;}
    if(navigator.serviceWorker.controller)message('オフライン用アプリを利用できます（キャッシュの保持は端末に依存します）。');
    else if(reg.active)message('初回準備ができました。記録を保存して開き直すとオフライン対応になります。');
    else message('オフライン用アプリを準備しています。');
  }
  function observe(worker){
    if(!worker)return;
    worker.addEventListener('statechange',()=>{
      if(worker.state==='redundant')message('オフライン準備または更新に失敗しました。オンラインで再試行してください。');
      else if(worker.state==='installed'||worker.state==='activated')reflect();
    });
  }
  if(!('serviceWorker' in navigator)||!window.isSecureContext){message('このブラウザ・接続ではオフライン用アプリを準備できません。HTTPSで開いてください。');return;}
  navigator.serviceWorker.addEventListener('controllerchange',reflect);
  navigator.serviceWorker.register('./sw.js',{scope:'./',updateViaCache:'none'}).then(r=>{
    reg=r;update.disabled=false;observe(reg.installing);reg.addEventListener('updatefound',()=>observe(reg.installing));reflect();
  }).catch(()=>message('オフライン用アプリの登録に失敗しました。オンラインで開き直してください。'));
  update.onclick=async()=>{
    if(!reg)return;
    if(navigator.onLine===false){message('オフラインです。接続してから更新してください。');return;}
    update.disabled=true;
    try{await reg.update();reflect();}catch(e){message('更新の確認ができませんでした。接続を確認してください。');}finally{update.disabled=false;}
  };
})();
