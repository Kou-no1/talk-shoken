'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),{webcrypto}=require('node:crypto'),B=require('../backup.js')(webcrypto);
const pass='架空テスト用の長いパスワード1234',data={app:'shabette-shoken',classes:[{students:[{name:'架空児童',shoken:'学習記録'}]}]};
test('Web Cryptoで暗号化・復号、毎回異なるsaltとIV',async()=>{const a=await B.encrypt(data,pass),b=await B.encrypt(data,pass);assert.notEqual(a.salt,b.salt);assert.notEqual(a.iv,b.iv);assert.notEqual(a.data,b.data);assert(!JSON.stringify(a).includes('架空児童'));assert.deepEqual(await B.decrypt(a,pass),data);});
test('誤パスワード・改ざん・不正ヘッダー・短いパスワード・不正IVを拒否',async()=>{const a=await B.encrypt(data,pass);await assert.rejects(B.decrypt(a,'違うパスワードです'));const raw=Buffer.from(a.data,'base64');raw[0]^=1;await assert.rejects(B.decrypt({...a,data:raw.toString('base64')},pass));await assert.rejects(B.decrypt({...a,iterations:1},pass));await assert.rejects(B.encrypt(data,'short'));await assert.rejects(B.decrypt({...a,iv:'AAAA'},pass));});
