# 家計簿の記録プッシュ通知

`transactions` に記録が追加されると、登録した全端末（入力した本人を含む2人とも）に
「誰が・いつ・カテゴリ・金額・店名」が分かるプッシュ通知を送ります。

## 仕組み

- DBトリガー `transactions_notify_budget`（INSERT時）が pg_net で
  Edge Function `notify-budget` を呼び、記録内容をそのまま渡します
- `notify-budget` は `budget_push_subscriptions` の全購読へ Web Push を送信します
  - 認証は `x-cron-token` ヘッダー（チェックリストの `notify-push` と同じ
    プロジェクト共通シークレット VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY / CRON_TOKEN を使用）
  - 404/410 が返った購読（無効になった端末）は自動で削除します
  - 購読が0件のときは `{ "skipped": "no_subscriptions" }` で正常終了します
- フロントエンドは `sw.js` で通知を表示し、タップでこのアプリを開きます

## 関連ファイル

- `sw.js` / `manifest.json` — Service Worker とホーム画面追加用マニフェスト
- `index.html` — ホーム画面下部の「この端末への通知」カードから購読を登録
- `edge/notify-budget/index.ts` — Edge Function 本体
- `sql/notify-budget.sql` — 購読テーブルとトリガーの作成SQL（Supabase SQL Editor用）

## 受け取り方（端末ごと）

1. アプリをホーム画面に追加して、ホーム画面のアイコンから開きます（iPhone の Safari タブでは通知が使えません）
2. ログイン後、ホーム画面の「この端末への通知」カードで「通知をONにする」を押して、通知を許可します
3. その端末が `budget_push_subscriptions` に登録され、以降は記録のたびに両方の端末へ通知が届きます

## セットアップ（管理側・初回のみ）

1. Supabase SQL Editor で `sql/notify-budget.sql` の STEP 1 を実行する
2. Edge Function `notify-budget` をデプロイする（`edge/notify-budget/index.ts`。
   シークレットはプロジェクト共通のものをそのまま使うため追加設定は不要）
3. `sql/notify-budget.sql` の STEP 2 で既存ジョブから CRON_TOKEN を確認し、
   STEP 3 の `<CRON_TOKEN>` を置き換えて実行する
