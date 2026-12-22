# TaskSpaceとGoogleカレンダー

## 使い方

左メニューの「Googleカレンダー」で、自分のGoogleアカウントを接続します。

- 標準の登録先を1つ選び、バーチカルへ重ねるカレンダーを複数選択（8つまで）して保存します。
- 同じGoogleアカウント内の「仕事」「プライベート」、アクセス権のある共有カレンダーを選べます。登録先は編集権限が必要です。
- タスクごとに登録先を選べます。「TSタグ→仕事」「プライベートタグ→個人」の自動登録も設定できます。複数の対象タグがあればチェック順に優先します。
- タグ設定・標準登録先の変更は新規の自動登録に適用します。既存予定の移動は個別設定から行います。個別に停止したタスクはタグ自動登録で復活しません。
- 時間管理しない・日程未設定のタスクは登録対象外です。同期済みタスクをこの状態へ変更すると、書き出したGoogle予定を削除し、元のタスクを残します。
- 商談カードの「Google予定」で、商談日や次回確認日時を設定できます。商談の期限とは別の予定です。管理者だけが商談を扱えます。
- 日・週・月ごとの繰り返し、間隔、回数を設定できます。月末の日付はGoogleの繰り返し規則に従い、存在しない日は飛ばされます。
- Googleからは日時と繰り返しを取り込みます。タイトル・メモ・進捗はTaskSpaceを正とし、Google側でのタイトル・説明だけの変更ではTaskSpaceを上書きしません。
- Googleで個別回を移動・削除すると、バーチカルもその個別回を表示します。TaskSpaceの元タスクはシリーズの初回を保持し、回ごとの完了状態は作成しません。TaskSpaceで繰り返し設定を保存するとシリーズ全体へ適用します。
- 日付をまたぐタスクは期間の終日バーとしてGoogleへ登録します。Googleの終日予定・期間予定はバーチカル上部に表示します。
- Google側で時間付きタスクを1日だけの終日予定へ変更したり、タスクが対応しない深夜またぎ時間へ変更した場合は、上書きせず要確認になります。
- 両側で同時変更があると要確認になります。設定画面で「TaskSpace側を採用」「Google側の日時を採用」を選びます。Googleで削除した場合は元タスクを削除せず、再登録か同期停止を選びます。
- 同期停止では書き出したGoogle予定（繰り返し全体）を削除し、元タスク・商談を残します。接続解除ではGoogleに登録済みの予定を残します。再接続して再登録すると別の予定になるため、残した予定の整理はGoogleで行ってください。
- 元タスク・商談を削除した場合はGoogle予定を残します。先に同期停止すればGoogle予定も削除できます。

## 初期設定

1. タスク・TaskSpace利用登録・商談用SQLが適用済みのSupabaseで、`supabase/migrations/20261222090000_taskspace_google_calendar.sql`を実行。
2. Google CloudのプロジェクトでGoogle Calendar APIを有効化。
3. Google Auth Platformで同意画面と利用対象者を設定。テスト公開なら接続するGoogleアカウントをテストユーザーへ登録。
4. ウェブアプリのOAuthクライアントを作り、リダイレクトURIを登録：
   `https://event-app-three-green.vercel.app/api/taskspace/google/callback`
5. Vercelへ次の**サーバー専用**環境変数を設定して再デプロイ：

| 変数 | 内容 |
| --- | --- |
| `APP_URL` | `https://event-app-three-green.vercel.app`（末尾スラッシュ不要） |
| `GOOGLE_CALENDAR_CLIENT_ID` | 作成したOAuthクライアントID |
| `GOOGLE_CALENDAR_CLIENT_SECRET` | 同クライアントのシークレット |
| `GOOGLE_CALENDAR_TOKEN_KEY` | 32バイトの乱数をBase64化した暗号化キー |
| `SUPABASE_SERVICE_ROLE_KEY` | 対象Supabaseプロジェクトのサービスロールキー |
| `CRON_SECRET` | 定期同期エンドポイント用の推測困難な任意の秘密値 |

暗号化キーの生成例（生成した値はGitに登録しない）：

```sh
node -e "process.stdout.write(require('node:crypto').randomBytes(32).toString('base64'))"
```

既存の`NEXT_PUBLIC_SUPABASE_URL`と`NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`は引き続き使います。上記の秘密値に`NEXT_PUBLIC_`を付けないでください。暗号化キーを変更すると保存済みのGoogle接続を復号できなくなり、接続解除・再接続が必要になります。

OAuthスコープは`openid`、`email`、`calendar.events`、`calendar.calendarlist.readonly`です。Googleのアカウント・同意画面設定によって審査や再認証が必要になります。外部アプリのテスト公開では更新トークンが短期間で失効する場合があります。運用条件は[Google OAuth公式](https://developers.google.com/identity/protocols/oauth2/web-server)を確認してください。

## 自動同期

TaskSpaceの本人ワークスペースを開いている間は約60秒ごとに同期します。タブが非表示の間は停止し、戻ると再開します。Google連携画面の「今すぐ同期」でも実行できます。

画面を閉じている間も同期するには、スケジューラーから次のGETを定期実行します。

```text
GET https://event-app-three-green.vercel.app/api/taskspace/google/cron
Authorization: Bearer <CRON_SECRETの値>
```

Vercel Cronを使う場合は、利用プランで許可される頻度で`vercel.json`の`crons`へこのパスを登録します（Vercelが`CRON_SECRET`を送信）。複数利用者がいる場合は1〜5分間隔を想定しています。Vercelのプランによって実行頻度の制限があるため、既存サイトのデプロイが失敗しないよう、この変更では固定のスケジュールを強制しません。

各呼び出しは最も古く同期した1アカウントを処理します。1アカウントにつき最大20リンク・約35秒を目安に処理し、残りは次回へ回します。90秒の利用者単位リースで二重実行を防ぎ、GoogleのETagとTaskSpaceの更新日時で同時変更を検出します。Google予定の新規作成は事前保存した一意IDを使い、応答途中の失敗を再実行しても重複作成しません。

表示データは指定期間（最大31日）をGoogleから再取得します。シリーズを展開して例外も反映するため、変更通知用Webhookや失効するsyncTokenの管理は不要です。大量の予定・利用者には、ジョブ基盤や差分取得への拡張を検討します。

## 保護と確認範囲

接続情報・対応表はRLS有効で一般ログインユーザーには直接権限を付与しません。サーバーAPIでTaskSpaceの登録と本人所有を確認し、商談は管理者権限も確認します。Googleの更新トークン・アクセストークンはAES-256-GCMで暗号化し、ブラウザーへ返しません。OAuthはstate・PKCE・本人セッション照合を使用します。共有ワークスペースには個人のGoogle予定を重ねません。Googleカレンダー自体の共有設定はTaskSpaceのタグ権限と独立です。

自動テストは合成データとGoogle APIの模擬応答を使用します。本番のSQL実行、環境変数設定、実アカウントでのOAuth接続確認は別途必要です。

確認コマンド：

```powershell
$env:PGLITE_MODULE='../irodori/node_modules/@electric-sql/pglite/dist/index.js'
node --test tests/google-calendar.test.mjs tests/google-calendar-sync.test.mjs tests/task-manager.test.mjs
npm run build
```

`PGLITE_MODULE`は利用環境の`@electric-sql/pglite`の実際のモジュールパスへ変更してください。未指定だとSQL統合テストはスキップされます。
