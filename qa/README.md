# 公開候補の再現可能なQA
本番サイトや実データには接続しません。Node.js 22、Playwright 1.51.1、Chromiumを使います。
```sh
node --test tests/*.test.cjs
npm install --no-save --package-lock=false playwright@1.51.1
npx playwright install chromium
node qa/browser.cjs
```
ローカルHTTP（127.0.0.1）の静的サーバーと独立ブラウザコンテキストを使用。架空児童の記録のみ。外部APIは接続遮断し、マイク入力・外部送信・本番公開は行いません。画面幅・操作・暗号化・通信断を検証。スクリーンショットと結果はqa-output/に保存されます。テストコードを追加しただけでは合格扱いにせず、実行ログを確認してください。iOS/Safari、実Excel、学校の運用規程、実際の利用者による理解確認は別途必要です。

## 操作動画・追加QA
`node qa/demo-video.cjs`（ffmpeg・ffprobe・日本語フォントが必要）で実ブラウザの架空データ操作を録画し、無音・日本語テロップ付きMP4を qa-output/ に生成します。実際の児童情報・APIキー・外部AI・マイクは使いません。成果物はCIの開発用アーティファクトのみで、公開サイトやSNSには投稿しません。暗号化バックアップの実画面での作成・誤パスワード・置換取消・復元、およびキーボードによる主要操作もテストします。

専科向け操作紹介動画：`node qa/demo-video.cjs --specialist`。架空の5・6年学級で授業プリセット、理科所見、記録集計・完成状況を収録。`qa-output/talk-shoken-specialist-demo.mp4`（生成と映像確認はCI実行結果を参照）。本番・SNS公開なし。

ブラウザ互換性：`node qa/compat.cjs firefox` / `node qa/compat.cjs webkit`。Linux版Playwrightブラウザにて架空データとローカルHTTPだけで、画面幅、所見分離、直接移動、暗号化、オフラインを確認。実際のiOS/Safari・Android・Firefox利用端末を検証したことにはならない。結果はCIで確認。

互換性試験では、ブラウザのsetOfflineによる再読み込みがSW処理前に失敗する場合があるため、実ローカル配信元の応答停止によるキャッシュ起動を検証し、ブラウザofflineフラグ時の既存画面の手入力も別試験にした。
