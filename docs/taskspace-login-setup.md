# TaskSpace専用ログインの初期設定

専用ログイン： https://event-app-three-green.vercel.app/taskspace/login

既存のSupabase Authを共用し、本人によるTaskSpaceの利用登録を taskspace_members に記録します。この登録があるかで利用者を判定します。旧サイトの認証アカウントがあるだけ・以前からログイン済み・専用ページを開いただけでは登録しません。管理者は例外です。

## SupabaseでSQLを実行

TaskSpaceの20261215系SQLが適用済みのSupabaseで、次の全文を実行してください。

supabase/migrations/20261216100000_taskspace_members_without_key.sql

この1本で専用利用者テーブル・本人の利用登録処理・管理者例外・ユーザー一覧の絞り込み・タスクのRLSを設定します。前回の20261216090000_taskspace_dedicated_members.sqlは実行不要です。実行済みの場合も今回のSQLで移行でき、利用者とタスクを保持します。再実行も可能です。

**登録用の追加キーやVercelの追加環境変数は不要です。** 前回のTASKSPACE_REGISTRATION_KEYが設定済みでも使用しません。

## Googleログイン・確認メールの戻り先

SupabaseのAuthentication → URL Configuration → Redirect URLsで、次のURLが許可されていることを確認してください。

https://event-app-three-green.vercel.app/taskspace/auth/callback

既に許可済みなら変更不要です。既存の認証用URLも保持してください。

## 利用者登録と制限

- 専用ページでGoogle認証またはメール認証を完了すると、ログイン中の本人だけをTaskSpaceの利用者として登録します。確認メールが必要な場合は確認後に登録します。
- 利用登録は認証済み本人が行う処理です。本人IDはauth.uid()から取得します。他人のIDを指定して登録できません。登録APIにも追加キーを使用しません。
- 一般の既存アカウントは、利用登録を完了するまでTaskSpaceを利用できません。
- 管理画面の候補はTaskSpace登録済み利用者と管理者だけです。旧サイトのプロフィールがなくても登録できます。
- タスクのRLSでも利用者登録を確認します。未登録なら過去の本人タスクや共有権限があってもアクセスを拒否します。タスクは削除しません。
- 登録後も他人のタスクは、タグ権限で許可されたものだけを表示・編集します。
- 利用登録はアカウント単位で保持します。
- SQL未適用時は管理者以外の入場を止めます。

本番SQLと認証URLの設定は、この開発作業では変更していません。検証は仮の認証サービスとインメモリPostgreSQLで行っています。
