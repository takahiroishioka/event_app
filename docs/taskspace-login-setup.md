# TaskSpace専用ログインの初期設定

専用ログイン： https://event-app-three-green.vercel.app/taskspace/login

TaskSpace専用ログインで認証と利用開始が完了したアカウントだけを `taskspace_members` に登録します。旧イベントサイトのアカウントが存在するだけでは登録しません。管理者は登録の有無にかかわらず利用できます。

## 1. Supabaseで追加SQLを実行

これまでのTaskSpaceの追加SQLが適用済みのSupabaseで、次の全文を実行します。

`supabase/migrations/20261216090000_taskspace_dedicated_members.sql`

最後の結果に `TASKSPACE_REGISTRATION_KEY` が1件表示されます。この値を次の手順で使用します。キーはSQLの実行時に生成され、SQLファイルやブラウザーには含まれません。再実行してもキーと登録済み利用者は保持します。

## 2. Vercelにサーバー専用の環境変数を追加

イベントアプリと同じVercelプロジェクトの Settings → Environment Variables に追加します。

| 名前 | 値 |
| --- | --- |
| `TASKSPACE_REGISTRATION_KEY` | 手順1のSQL実行結果 |

Productionに設定し、再デプロイします。Previewやローカルで利用する場合は、それぞれの環境にも同じ名前で設定します。名前に `NEXT_PUBLIC_` を付けないでください。公開用のキーではありません。

## 3. Supabaseの認証後の戻り先を追加

Supabaseの Authentication → URL Configuration → Redirect URLs に次を追加します。

`https://event-app-three-green.vercel.app/taskspace/auth/callback`

Googleログインとメール確認後に、このURLへ戻ってTaskSpaceの利用者登録を完了します。既存の認証用URLは他の機能でも使用するため保持してください。

## 利用と制限

- 新しい利用者は専用ページからGoogleログイン、またはメールアドレスで利用登録します。
- 旧サイトにアカウントがある人も、専用ページからログインしてTaskSpaceの利用を開始します。
- 未登録の既存ログイン状態で `/task-manager` を開いても、専用ログインへ転送します。単にログイン画面を開くだけでは登録しません。
- 利用者登録のAPIにはサーバー専用キーが必要です。既存の認証トークンだけでAPIを直接呼んでも利用者を作れません。
- 管理画面のアカウント候補・共有相手・共有元はTaskSpace登録済み利用者と管理者だけです。TaskSpaceの利用者名・メールは専用テーブルに保持するため、旧サイトのプロフィールがなくても登録できます。
- タスクのRLSにも利用者制限を加えます。未登録なら本人の過去タスクや既存の共有権限があっても読み書きできません。専用ログインを完了すると、保持されているデータを引き続き使えます。
- 利用開始の登録はアカウント単位で保持します。以後のセッションでも利用者として扱います。共有タスクの閲覧・編集可否は、従来どおりタグ権限で制限します。
- キーやSQLが未設定の間、一般アカウントは入れません。管理者は従来のログインでも利用できます。

今回の開発では本番SQLの実行・Vercelの環境変数変更・SupabaseのRedirect URLs変更は行っていません。設定完了後に実アカウントで確認してください。開発時の検証は仮の認証サービスとインメモリPostgreSQLで行っています。
