# 公開候補の再現可能なQA
本番サイトや実データには接続しません。Node.js 22、Playwright 1.51.1、Chromiumを使います。
```sh
node --test tests/*.test.cjs
npm install --no-save --package-lock=false playwright@1.51.1
npx playwright install chromium
node qa/browser.cjs
```
ローカルHTTP（127.0.0.1）の静的サーバーと独立ブラウザコンテキストを使用。架空児童の記録のみ。外部APIは接続遮断し、マイク入力・外部送信・本番公開は行いません。画面幅・操作・暗号化・通信断を検証。スクリーンショットと結果はqa-output/に保存されます。テストコードを追加しただけでは合格扱いにせず、実行ログを確認してください。iOS/Safari、実Excel、学校の運用規程、実際の利用者による理解確認は別途必要です。
