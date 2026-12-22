# 別イベントアプリへの移植引き継ぎ

更新日：2026-12-22

## 決定した構成

- 現在のアプリは本業用として、そのまま残す。
- 別のイベントアプリにタスク管理・カンバンを移植する。
- 商談管理と原料・仕入先マスタ管理は移植しない。移植元の機能・データは削除しない。
- Supabase・Vercelはアプリごとに独立させる。業務データの相互同期は行わない。
- カレンダーだけGoogleカレンダーで一緒に見る。本業用・イベント用のカレンダーを分けて重ねる。
- まずタスク・カンバンを動かし、Googleカレンダー接続は後から行う。

この資料は移植の仕様・ファイル一覧・修正点をまとめたものです。移植先のリポジトリ・Supabase・Vercelの変更や、本番データの移動はまだ行っていません。

## 移植元

- リポジトリ：https://github.com/takahiroishioka/event_app
- カンバン追加時の基準コミット：`dd3aaf489b9290fdf436c0250940c34280739f18`。削除機能の拡張も含める場合は`main`の最新版を参照する。
- タスク画面：`/task-manager`
- カンバン：タスク画面の「カンバン」タブ
- カンバン追加コミット：`dd3aaf4`
- Google連携追加コミット：`78207ac`（コード実装済み。実Google接続・本番設定の完了は未確認）

移植元のローカルにある未コミット変更・`output/`・認証情報は移植対象にしない。上記コミットを参照することで、別PCでも同じ状態から作業できる。

## 引き継ぐ機能

| 項目 | 内容 |
| --- | --- |
| タスク | 名前、進捗、優先度、日程・時刻、時間管理の有無、タグ、プロジェクト、メモ |
| 子タスク | 親子関係、展開表示、完了チェック |
| 一覧 | 検索、進捗・タグ・プロジェクトによる絞り込み、完了非表示 |
| タイムライン | 期間表示、日付・期間のドラッグ変更、手動の行順 |
| バーチカル | 日次・週間、複数日の上部バー、時間管理しないタスクの非表示 |
| カンバン | タグ・進捗・優先度・プロジェクトによる列分け、対象タグ、列順・カード順の保存、複数ボード |
| 定期作業 | 月次タスクと子タスクの一括コピー |
| 共有 | 利用登録、タグ別の閲覧不可・閲覧のみ・編集可。ボード表示設定は利用者ごと |
| カレンダー（後工程） | 表示カレンダーの複数選択、登録先選択、タグ別登録先、日時・繰り返し同期、競合確認 |

カンバンの例：対象タグを「イベントA」にし、列タグを「準備」「告知」「当日」「振り返り」にする。別ボードでは同じタスクを「未着手」「進行中」「保留」「完了」の列にする。

## 先に移すファイル

### 画面・ロジック

```text
app/task-manager/page.tsx
components/task-manager/TaskManager.tsx
components/task-manager/task-manager.module.css
components/task-manager/DailyVertical.tsx
components/task-manager/KanbanBoard.tsx
components/task-manager/kanban.module.css
lib/task-manager.ts
lib/taskspace-kanban.ts
lib/taskspace-access.ts
lib/google-calendar.ts
```

`lib/google-calendar.ts`は現在の`DailyVertical.tsx`が表示用ヘルパーと型を参照しているため必要。これはGoogleへ接続するサーバー処理ではなく、このファイルを置くだけでカレンダー認証が有効になることはない。商談用の未使用ヘルパーは移植先で除去してよい。

### 認証・共有

```text
lib/supabase/client.ts
lib/supabase/server.ts
lib/taskspace-membership.ts
app/admin/taskspace/page.tsx
```

移植先にSupabaseクライアントがあれば統一し、二重に作らない。共有管理ページは移植先の管理者判定へ合わせる。

移植先に認証がある場合は、そのログインを使い、既存の認証コールバックへ利用登録を組み込む。専用ログインも必要な場合だけ、次を参考にする：

```text
app/taskspace/login/page.tsx
app/taskspace/auth/route.ts
app/taskspace/auth/callback/route.ts
components/task-manager/TaskSpaceLogin.tsx
```

専用URLを経由しただけではなく、`register_taskspace_member()`を実行して登録済みになることが条件。既存のイベント参加者・申込者を、無条件でタスクの編集者や管理者として扱わない。

### 依存パッケージ・スタイル

移植元はNext.js 16.2.10／React 19.2.4／TypeScript／Tailwind CSS 4。

必要な外部ライブラリは`@supabase/ssr`、`@supabase/supabase-js`、`lucide-react`。タスク・カンバンに`xlsx`は不要。移植先のバージョンとの互換性を確認して統合し、`package.json`全体は上書きしない。

CSS Modulesと、ログイン・共有管理画面用のTailwindが必要。移植元の`app/globals.css`にはイベント背景画像などの全体設定があるため、丸ごとコピーしない。`data-taskspace-admin`による管理画面の背景抑制など、必要なルールだけを確認する。移植先の`layout.tsx`・メタデータ・フォントを維持する。

## 移植先で先に直す箇所

1. `TaskManager.tsx`から商談・原料仕入先マスタへのリンクと不要なアイコンを除去する。共有管理リンクは移植先のURLへ合わせる。
2. Google連携を後工程にするため、同ファイルの`useGoogleCalendar`のimport・呼び出し・連携設定リンクを外す。`DailyVertical`へ渡す`calendarEvents`・`calendarError`も省略できる（既定値あり）。タスク編集ダイアログ内のGoogle設定リンクも外す。
3. `/task-manager`、`/admin/taskspace`、ログイン・ログアウト先を移植先のルーティングへ合わせる。
4. `is_global_admin`、`is_taskspace_member`、`get_my_taskspace_context`などの権限RPCを、移植先の認証・権限モデルと整合させる。画面上だけで許可せず、SQLのRLSでも制限する。
5. 移植元の`proxy.ts`を丸ごとコピーしない。移植先のセッション更新とルート保護へ、必要な認証条件だけを組み込む。
6. SQL未適用時の案内リンクは現在移植元GitHubを指す。移植先で実行する修正版SQLの案内へ変更する。
7. 「TS」や本業向けのラベルはイベント向けに変更する。ただし既存データを読み取って自動コピーしない。

## SQLの順序と前提

次の順で適用する。**新しいSupabaseへ無条件で一括実行するのではなく、先に移植先の認証・権限テーブルを確認する。**

```text
20261215090000_create_personal_task_manager.sql
20261215093000_add_task_manager_tags.sql
20261215100000_add_task_manager_monthly_copy.sql
20261215110000_add_task_manager_vertical_and_order.sql
20261215120000_taskspace_sharing.sql
20261215130000_taskspace_accounts_and_untimed_tasks.sql
20261216100000_taskspace_members_without_key.sql
20261222100000_taskspace_kanban.sql
20261222110000_taskspace_delete_tasks.sql
```

主な新規テーブル：

- `task_manager_tasks`：タスクと子タスク。本人所有・タグ共有。
- `taskspace_shares`：利用者間のタグ別権限。
- `taskspace_members`：利用登録。
- `taskspace_kanban_boards`：利用者・ワークスペース別のボード定義とカード順。

既存SQLは移植元イベントアプリの`public.users`、`public.roles`、`public.user_roles`、`is_global_admin()`を前提にする箇所がある。移植先に同じ名前・意味のものがなければ、移植先のプロフィール・管理者判定へ書き換える。権限を通すためだけに全員管理者にしたり、RLSを無効にしない。

`20261216090000_taskspace_dedicated_members.sql`は旧キー方式なので移植しない。`20261216100000_taskspace_members_without_key.sql`を使う。

## イベントへの紐付けは別途実装が必要

現在のタスクはユーザー所有が基準。`project`は自由入力テキストであり、イベントテーブルへの外部キーではない。タグで「イベントA」を付けるだけでは、イベントとの厳密なデータ連携にはならない。

最初は移植先のユーザー用タスク管理として動かせる。イベント詳細に組み込む段階では、移植先のイベントIDに対応した`event_id`等の外部キーと、イベント管理者・スタッフの権限に基づくRLSを設計する。

既存の`owner_id`へイベントIDを代入しない。これは認証ユーザーIDであり、親子タスクの所有者制約・共有・並べ替えのRPCも前提にしている。参加者の一覧閲覧権限と、運営タスクの閲覧権限も分ける。

## 後から移すGoogleカレンダー

Google連携の参照ファイル：

```text
app/task-manager/calendar/page.tsx
components/task-manager/CalendarSettings.tsx
components/task-manager/calendar-settings.module.css
components/task-manager/useGoogleCalendar.ts
lib/google-calendar.ts
lib/google-calendar-server.ts
app/api/taskspace/google/route.ts
app/api/taskspace/google/connect/route.ts
app/api/taskspace/google/callback/route.ts
app/api/taskspace/google/events/route.ts
app/api/taskspace/google/sync/route.ts
app/api/taskspace/google/cron/route.ts
supabase/migrations/20261222090000_taskspace_google_calendar.sql
docs/google-calendar.md
```

### 商談依存の除去が必須

現状のGoogle連携は、タスクと商談の両方に対応している。そのままコピーすると商談テーブルがない環境で失敗するため、移植先で次を変更する：

- Google用SQL：`taskspace_google_links.negotiation_id`の外部キー、商談IDの一意制約、`num_nonnulls(task_id,negotiation_id)=1`を除去し、タスク専用なら`task_id not null`にする。商談予定専用の`booking`列も不要。
- `lib/google-calendar-server.ts`：商談型のimport、`sourceEvent()`の商談取得分岐、商談予定の日時取り込み分岐を除去する。同期元は本人所有のタスクだけに制限する。
- `app/api/taskspace/google/route.ts`：商談一覧の取得とレスポンスの`cases`、`kind=negotiation`、商談の予定設定を除去する。画面を隠すだけでなく、APIもタスク以外を拒否する。
- `CalendarSettings.tsx`：商談タブ・商談予定入力・商談へのリンクを除去する。
- 型・ヘルパー：`CalendarLink`の商談・booking関連項目、`Booking`、`bookingEvent()`、`validateBooking()`などをタスク専用へ整理する。
- `taskspace_google_access()`などの管理者・利用登録の確認を、移植先の権限モデルへ合わせる。
- 管理者向けのSQLリンク・OAuthコールバックURLを移植先のものへ置き換える。

イベント自体の開催予定を書き出す場合は、商談処理を流用するのではなく、移植先のイベントテーブルと運営権限に沿った同期元を別途追加する。

### 環境変数と接続

基本：`NEXT_PUBLIC_SUPABASE_URL`、`NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`。移植先のSupabaseを指定する。

Google接続時：`APP_URL`、`GOOGLE_CALENDAR_CLIENT_ID`、`GOOGLE_CALENDAR_CLIENT_SECRET`、`GOOGLE_CALENDAR_TOKEN_KEY`、`SUPABASE_SERVICE_ROLE_KEY`。定期同期を使うなら`CRON_SECRET`とスケジューラーも設定する。

`APP_URL`とOAuthリダイレクト先は移植先の公開URLを使う。Supabase Authの認証コールバックと、Googleカレンダー権限を取得するOAuthコールバックは別物。両方を必要に応じて設定する。

秘密値はチャット・Git・移植用ファイルへコピーしない。移植先のサービスロールキー・暗号化キー・Google接続は移植先で設定する。元アプリの暗号化済みトークンや同期対応表を移植せず、各利用者が新アプリで接続し直す。

### カレンダーだけを統一する方法

- 本業アプリは「本業用」カレンダーへ書き出す。
- イベントアプリは「イベント用」カレンダーへ書き出す。
- Googleカレンダーで両方を重ねて表示する。各アプリからも、本人に閲覧権限のあるカレンダーを選択して重ねられる。
- Googleアカウントが異なる場合は、Googleカレンダー側で必要な共有を設定する。
- 他アプリから来たGoogle予定は参照用表示にとどめ、自動でタスク・イベントへ再取り込みして再書き出ししない。
- 同じイベントを両アプリからそれぞれ登録しない。どちらが登録元かを1つに決める。
- 参加者名簿・個人情報はカレンダーの説明へ載せず、必要な予定情報と詳細ページへのリンクにする。

これにより本業・イベントの業務データを二重保存せず、予定の見通しだけを統一できる。

## データの扱い

初回移植は空の業務データで開始する。本業のタスク・商談・仕入先情報・共有相手をイベント用へ持ち込まない。

将来データ移行が必要になった場合は、認証ユーザーIDが別Supabase間で一致するとは限らないため、利用者の対応付けを行ってから`owner_id`・`user_id`・`workspace_id`・共有先ID・親子IDを移す。メールが一致するだけで勝手に権限を引き継がせない。

ボードにはタスクIDを含む`card_order`もある。タスクIDを変える場合はこの対応表も変換するか、表示順だけ初期化する。

## 確認に使うテスト

```text
tests/task-manager.test.mjs
tests/taskspace-sharing.test.mjs
tests/taskspace-key-free-membership.test.mjs
tests/taskspace-kanban.test.mjs
tests/taskspace-kanban-sql.test.mjs
tests/taskspace-delete.test.mjs
tests/google-calendar.test.mjs            # Google接続を追加する工程でタスク専用へ修正
tests/google-calendar-sync.test.mjs       # 同上。現状は商談用のケースを含む
```

SQLテストは`PGLITE_MODULE`で`@electric-sql/pglite`のモジュールパスを指定する。未指定ではSQLテストがスキップされるため、テスト結果のスキップ数を確認する。

受け入れ確認：

1. 移植先のログイン・利用登録後だけタスクを利用できる。
2. 一覧・タイムライン・日次・週間・カンバンで同じタスクを表示する。
3. 子タスク・月次コピー・タグ・進捗・日時の保存ができる。
4. ボードを複数保存でき、再読み込み・別PCでも復元できる。
5. タグの列移動で関係ないタグを消さず、親子関係を変えない。
6. 別利用者・未登録者・閲覧のみの相手からの変更をRLSで拒否する。
7. 商談・マスタの画面リンク、クエリ、テーブルの依存が残っていない。
8. 移植元の本業データ・接続先を変更していない。
9. 後工程ではGoogle接続・更新トークン・日時の双方向同期・競合・削除・カレンダー選択も確認する。

## 別チャットへの依頼文

> `docs/taskspace-event-migration.md`を読んで、この移植先イベントアプリにタスク管理とカンバンを組み込んでください。移植元は`takahiroishioka/event_app`の`main`最新版です（カンバンの基準コミットは`dd3aaf489b9290fdf436c0250940c34280739f18`）。商談管理・原料仕入先マスタは不要です。移植元は本業用として残し、データや機能を削除しないでください。最初に移植先の認証・イベント権限・Supabase構成を確認し、タスク・カンバンから実装してください。Googleカレンダー連携は後工程で、商談依存を取り除いてから追加します。別Supabase間の業務データの同期はせず、本業用とイベント用の予定をGoogleカレンダーで重ねて見る方針です。
