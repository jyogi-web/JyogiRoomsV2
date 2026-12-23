# 運用手順（本番環境）

本番環境の構成、作業環境、初回の構築、旧システムからの切り替え、障害時の復旧手順をまとめています。
本番 DB には部員の滞在履歴・学生証の紐付け・個人情報が含まれるため、手順を飛ばさずに実施してください。

## 1. 本番環境の構成

| 対象 | 内容 |
| --- | --- |
| Worker `jyogi-rooms` | Web・API・Discord Bot・施錠アナウンス。カスタムドメイン `rooms.jyogi.net` |
| PostgreSQL（Neon） | 旧システムから引き継いだ DB。Worker からは Hyperdrive 経由で接続する |
| Hyperdrive | Worker と Neon の間の接続プール。**クエリのキャッシュは無効にする**（有効だと部室状況が最大60秒古くなるため） |
| D1 `jyogi-view-logs` | 閲覧ログ（旧 `view-log-worker` が使っていたものを引き継ぐ）と、部室の Wi-Fi の接続元 |
| KV | 施錠アナウンス設定のキャッシュ（Cron が毎分 DB に接続して Neon が休止できなくなるのを防ぐ） |
| Cron Trigger | 毎分起動し、設定した時刻に施錠アナウンスを送る |

### 設定値とシークレット

| 名前 | 設定場所 | 内容 |
| --- | --- | --- |
| `account_id` | `apps/server/wrangler.jsonc` | じょぎの Cloudflare アカウントの ID。設定済み |
| `hyperdrive[].id` | `apps/server/wrangler.jsonc` | Hyperdrive（`jyogi-rooms`）の ID。設定済み |
| `kv_namespaces[].id` | `apps/server/wrangler.jsonc` | KV（`JYOGI_ROOMS_CACHE`）の ID。設定済み |
| `d1_databases[].database_id` | `apps/server/wrangler.jsonc` | 閲覧ログ D1 の ID（旧 view-log-worker と同じ）。設定済み |
| `DISCORD_CLIENT_ID` | `wrangler.jsonc` の `vars` | Discord アプリケーションの ID。設定済み |
| `DISCORD_GUILD_ID` | `wrangler.jsonc` の `vars` | じょぎ Discord サーバーの ID。設定済み |
| `ANNOUNCE_CHANNEL_ID` | `wrangler.jsonc` の `vars` | 予約・鍵・開閉室の通知と施錠アナウンスを送るチャンネル。設定済み |
| `ENTRY_CHANNEL_ID` | `wrangler.jsonc` の `vars` | 入退室の通知を送るチャンネル。設定済み |
| `GAME_CHANNEL_ID` | `wrangler.jsonc` の `vars` | ゲームの開始・募集・参加などの通知を送るチャンネル。設定済み。空なら入退室と同じチャンネルに送る。Bot に「チャンネルを見る」「メッセージを送信」「埋め込みリンク」の権限が必要 |
| `GAME_THREAD_IDS` | `wrangler.jsonc` の `vars` | ゲームごとの通知先のスレッド。`モンスト=<スレッドID>` のように「ゲーム名=スレッドID」をカンマ区切りで書く。書いていないゲームは `GAME_CHANNEL_ID` に送る。Bot に、そのスレッドの「スレッドでメッセージを送信」の権限が必要 |
| `WIFI_ENTRY_ENABLED` | `wrangler.jsonc` の `vars` | `true` にすると、部室の Wi-Fi に接続中の部員が Web から入室できる（6章「Wi-Fi による入室」）。既定は `false`。設定済み（`true`） |
| `WIFI_ENTRY_BLOCKED_IPS` | `wrangler.jsonc` の `vars` | Wi-Fi による入室を許可しないグローバル IP アドレス（学内 Wi-Fi。カンマ区切り）。eduroam・FITNeS.1X（部室で確認）の値を設定済み |
| `WIFI_ENTRY_FIXED_IPS` | `wrangler.jsonc` の `vars` | Raspberry Pi の報告がなくても、常に部室の Wi-Fi とみなすグローバル IP アドレス（カンマ区切り）。JYOGI_NET・JYOGI_NET_5G・NewJyogiNet の値を設定済み |
| `DISCORD_CLIENT_SECRET` | Worker のシークレット | OAuth2 のクライアントシークレット。設定済み |
| `DISCORD_BOT_TOKEN` | Worker のシークレット | Bot トークン（通知の送信・サーバー所属の確認）。設定済み |
| `DISCORD_PUBLIC_KEY` | Worker のシークレット | Interactions の署名検証用の公開鍵。設定済み |
| `READER_API_KEY` | Worker のシークレット | 学生証リーダーの API キー（リーダーの `.env` の `API_KEY` と同じ値）。切り替え当日に設定する。未設定の間、リーダーからのリクエストはすべて拒否される |
| `ADMIN_DISCORD_IDS` | Worker のシークレット | admin にする Discord ユーザーID（カンマ区切り）。ログイン時に admin になる。設定済み |
| `CLOUDFLARE_API_TOKEN` | GitHub の Secrets | CI からのデプロイ用。Worker `jyogi-rooms` だけの Editor 権限（3章の手順6）。設定済み |
| `DISCORD_BOT_TOKEN` | GitHub の Secrets | CI からのスラッシュコマンド登録用。設定済み |
| `DEPLOY_ENABLED` | GitHub の Variables | `true` にすると main への Push で自動デプロイする |

ID やチャンネル ID は秘密情報ではないため `wrangler.jsonc` に記載してリポジトリで管理します。
Discord の ID は桁が大きく、数値として扱うと精度が失われるため、必ず文字列（`"..."`）で書いてください。

## 2. 作業環境

本番環境の作業は、Windows PowerShell 5.1・Docker Desktop・pnpm 12 で行う前提です。コマンドはリポジトリのルートで PowerShell から実行します。

- bash の書き方（`export`、`変数=値 コマンド`、`<` によるファイルの入力、`rm`）は PowerShell 5.1 では使えません。この手順書のコマンドを使ってください。
- `pg_dump` の出力を `>` で保存しないでください。PowerShell 5.1 ではバイナリが壊れるため、コンテナの中から `-f` でファイルに書き出します。
- `pnpm -C apps/server` で実行するスクリプトの相対パスは `apps/server` から解決されます。リポジトリ直下の `backups/` を指すときは `"$PWD\backups\..."` と書きます。

### 2.1 wrangler の認証プロファイル

じょぎの Cloudflare に対する wrangler の操作には、必ず `--profile jyogi`（じょぎのアカウント用の認証プロファイル）を付けてください。
`wrangler.jsonc` に `account_id` を設定しているため、別のアカウントでログインしていると操作は失敗して止まります。
`wrangler whoami` は `--profile` に対応していないため、ログインできているかは次のコマンドが成功することで確認します。

```powershell
pnpm -C apps/server exec wrangler d1 info jyogi-view-logs --profile jyogi
```

Worker のシークレットは `pnpm -C apps/server exec wrangler secret put <名前> --profile jyogi` で設定します（値は実行後に入力を求められる）。

### 2.2 接続情報の扱い

接続 URL やトークンをコマンドに直接書かないでください（PowerShell の履歴ファイルに残ります）。
次のように入力して環境変数に入れます。入力した値は画面に表示されず、履歴にも残りません。

```powershell
$env:NEON_URL = [Net.NetworkCredential]::new("", (Read-Host "Neon の管理者ロールの接続 URL" -AsSecureString)).Password
```

- 入力する URL: Neon の管理画面の「Connect」で、Pooled connection をオフにした管理者ロールの接続 URL。`sslmode=require` を `sslmode=verify-full` に変えてから入力する（サーバー証明書を検証する）。
- 作業が終わったら環境変数を消し、PowerShell のウィンドウを閉じる。

  ```powershell
  Remove-Item Env:NEON_URL, Env:DATABASE_URL -ErrorAction SilentlyContinue
  ```

### 2.3 本番 DB への psql・pg_dump

`docker/pg-client` のイメージ（`postgres:17` に CA 証明書を加えたもの）を使います。
このイメージは証明書を検証しない接続（`sslmode=require` など）を拒否します。

```powershell
docker build -t jyogi-rooms-pg-client docker/pg-client
```

次のコマンドでコンテナに入り、表示されたプロンプト（bash）でコマンドを実行します。
環境変数 `NEON_URL` がそのまま渡り、リポジトリの `backups/` は `/backups`、`apps/server/scripts/sql/` は `/sql` から見えます。`exit` で抜けるとコンテナは削除されます。

```powershell
New-Item -ItemType Directory -Force backups | Out-Null
docker run --rm -it -e NEON_URL -v "${PWD}\backups:/backups" -v "${PWD}\apps\server\scripts\sql:/sql:ro" jyogi-rooms-pg-client bash
```

`backups/` は Git の管理外です。ダンプには個人情報が含まれるため、不要になったら削除してください。

### 2.4 バックアップの復元確認

ダンプが復元できることは、隔離した一時的な PostgreSQL（コンテナ `jr-restore`）に復元して確認します。
リハーサル（4.1）と切り替え当日（4.2）で使います。`<ファイル名>` は確認するダンプに置き換えてください。

```powershell
docker run -d --rm --name jr-restore -e POSTGRES_PASSWORD=restore -p 127.0.0.1:55432:5432 -v "${PWD}\backups:/backups:ro" -v "${PWD}\apps\server\scripts\sql:/sql:ro" postgres:17
docker exec jr-restore pg_isready -h 127.0.0.1 -U postgres   # 「accepting connections」と表示されるまで、数秒おきに繰り返す
docker exec jr-restore createdb -U postgres restored
docker exec jr-restore pg_restore -U postgres -d restored --no-owner --no-privileges /backups/<ファイル名>

# 以降のスクリプトは復元したコピーを対象にする
$env:DATABASE_URL = "postgres://postgres:restore@127.0.0.1:55432/restored"
```

- 復元できたかどうかは、続けて行う事前確認（`db:precheck`）の結果で判断します。
- 確認が終わったら `docker stop jr-restore` で止めます。コンテナと復元したデータは自動で削除されます。

## 3. 初回の構築

切り替え当日より前に済ませておく作業です。旧システムには影響しません。
すべて完了しています。環境を作り直す場合や、設定を確認する場合に参照してください。

1. **Cloudflare にログインする**（じょぎのアカウント用の認証プロファイル `jyogi` を作る）

   ```powershell
   pnpm -C apps/server exec wrangler auth create jyogi
   pnpm -C apps/server exec wrangler d1 info jyogi-view-logs --profile jyogi   # 成功すれば、じょぎのアカウントにログインできている
   ```

2. **実行用の DB ロールを作成する**（Worker が使う、権限を必要最小限に絞ったロール）

   ここではロールの作成とパスワードの設定だけを行い、テーブルへの権限は切り替え当日のマイグレーション後に付与する（V2 で追加するテーブルが必要なため。4.2 の手順6）。
   Neon 公式の「[Create a restricted role without exposing its password](https://neon.com/docs/manage/roles)」の手順に沿って、本物のパスワードが SQL に残らないようにする。

   - Neon の管理画面・CLI・API で作成したロールは強い権限（`neon_superuser`）を持つため、ロールは SQL で作成する。
   - psql の `\password` は Neon では使えない。また、パスワードなしで作成したロールは管理画面でパスワードをリセットできない。
   - SQL に書いたパスワードは `pg_stat_statements` などに残るため、一時パスワードで作成し、管理画面のリセットで本物のパスワードに置き換える。

   1. 一時パスワードを作る（すぐに無効にするため控えなくてよい）

      ```powershell
      $bytes = New-Object byte[] 24; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes); [Convert]::ToBase64String($bytes)
      ```

   2. コンテナに入り（2.3）、psql で管理者ロールとして接続して、ログインできない状態でロールを作成する（Neon の SQL Editor は実行履歴が残るため使わない）

      ```bash
      psql "$NEON_URL"
      ```

      ```sql
      CREATE ROLE jyogi_rooms_app NOLOGIN PASSWORD '<一時パスワード>';
      ```

   3. Neon の管理画面で、プロジェクト `Jyogi-Rooms` → ブランチ `production` → Roles → `jyogi_rooms_app` のメニュー →「Reset password」を実行する。表示されたパスワードは手順3の Hyperdrive の作成にだけ使い、ファイルやチャットに残さない（必要になったら管理画面の「Connect」で再表示できる）。
   4. psql でログインを許可する（Hyperdrive の作成時に接続確認が行われるため。テーブルへの権限はまだないので、この時点ではデータを読めない）

      ```sql
      ALTER ROLE jyogi_rooms_app LOGIN;
      ```

   - このロールは、過去の入退室・開閉室の記録の書き換えや削除、学生証の紐付けの書き換え、Discord ID の変更などができない（`apps/server/scripts/sql/runtime-role.sql` のコメント参照）。
   - マイグレーション・バックアップ・事前確認は、引き続き管理者ロールで行う。
   - パスワードを再発行する場合は、手順2の3と同じくリセットし、手順3と同じ方法で Hyperdrive の接続情報を更新する（`wrangler hyperdrive update 2140d84917d7474c9bb123f9e066f52a --profile jyogi "--connection-string=$env:APP_DB_URL"`）。

3. **Hyperdrive を作成する**（実行用ロール `jyogi_rooms_app` の、Neon の「Pooled connection」をオフにした直接接続の URL を使う）

   ```powershell
   $env:APP_DB_URL = [Net.NetworkCredential]::new("", (Read-Host "jyogi_rooms_app の直接接続 URL" -AsSecureString)).Password
   pnpm -C apps/server exec wrangler hyperdrive create jyogi-rooms --profile jyogi "--connection-string=$env:APP_DB_URL" --caching-disabled
   Remove-Item Env:APP_DB_URL
   ```

   表示された ID を `wrangler.jsonc` の `hyperdrive[0].id` に設定する。
   クエリのキャッシュは無効にする（有効にすると、入退室の直後でも最大60秒古い部室状況が表示されるため）。
   管理画面で、接続先が直接接続（ホスト名に `-pooler` が付かない）、ユーザーが `jyogi_rooms_app`、キャッシュが無効であることを確認する。

4. **閲覧ログの D1 を確認する**（旧 view-log-worker のもの。ID は設定済み）

   ```powershell
   pnpm -C apps/server exec wrangler d1 migrations list VIEW_LOGS_DB --remote --profile jyogi
   ```

   `0001`・`0002` が適用待ちに表示されないことを確認する（`0001`・`0002` は旧 view-log-worker と同じファイル。`0003_room_networks` は Wi-Fi による入室を使う場合だけ適用する）。

5. **Discord Developer Portal**（旧システムの Bot と同じアプリケーションを使う）
   - OAuth2 → Redirects に `https://rooms.jyogi.net/auth/callback` を追加する
   - Bot → Public Bot をオフにする（他のサーバーに Bot を追加できないようにする。V2 もじょぎのサーバー以外からのコマンドには応じない）
   - Client Secret・Public Key を Worker のシークレットに設定する（1章の表）

6. **CI 用の Cloudflare API トークンを作る**
   - Manage Account → Account API Tokens で作成する（アカウントが所有するトークン）
   - 対象: Specified Workers → `jyogi-rooms`、ロール: Editor
   - この権限でできるのは、既存の Worker `jyogi-rooms` のデプロイ（コード・バインディング・Cron・workers.dev の設定）とシークレットの管理。Worker の作成・削除、カスタムドメインの変更、D1・KV などのデータの操作はできない。
   - そのため、初回のデプロイ（カスタムドメインの割り当てを含む）は、管理者が `--profile jyogi` で手動で行う（4.2 の手順8）。

7. **GitHub の設定**（Settings → Secrets and variables → Actions）
   - Secrets: `CLOUDFLARE_API_TOKEN`（手順6のトークン）、`DISCORD_BOT_TOKEN`
   - アカウント ID は `wrangler.jsonc` の `account_id` を使うため、Secrets の `CLOUDFLARE_ACCOUNT_ID` は使わない（CI はこの値を wrangler に渡さない）
   - Environment は使わない（GitHub Free の Organization の非公開リポジトリでは、承認者などの保護ルールや Environment のシークレットを使えないため）
   - Variables の `DEPLOY_ENABLED` は、切り替えが完了するまで設定しない

## 4. 本番への切り替え

### 4.1 リハーサル（切り替え前に必ず行う）

本番 DB のコピーを隔離したローカルの PostgreSQL に復元し、マイグレーションと動作を確認します。本番 DB は読み取るだけです。

1. 接続 URL を入力し（2.2）、コンテナに入って（2.3）ダンプを取得する

   ```bash
   pg_dump -Fc -f /backups/rehearsal.dump "$NEON_URL"
   exit
   ```

2. ダンプを復元する（2.4。ファイル名は `rehearsal.dump`）
3. 事前確認・マイグレーション・事後確認と、実行用ロールへの権限の付与を行う

   ```powershell
   pnpm -C apps/server db:precheck --save "$PWD\backups\before.json"
   pnpm -C apps/server db:migrate
   pnpm -C apps/server db:precheck --compare "$PWD\backups\before.json"

   # 本番と同じ SQL で、実行用ロールに権限を付与する（パスワードはこのコピー専用）
   docker exec jr-restore psql -U postgres -c "CREATE ROLE jyogi_rooms_app LOGIN PASSWORD 'rehearsal'"
   docker exec jr-restore psql -U postgres -d restored -f /sql/runtime-role.sql
   ```

   - 事前確認で「問題」が表示された場合は、マイグレーションが失敗するか、移行後に不整合が起きます。対応を決めるまで切り替えないでください。
   - 事後確認で、重要データ（入退室履歴・学生証の紐付け・鍵など）がすべて「一致」することを確認します。

4. 実行用ロールで接続して画面を確認する（開発用ログインで既存ユーザーとしてログインし、履歴・統計・鍵・予約が旧システムと同じであることを確認する）

   ```powershell
   $env:CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE = "postgres://jyogi_rooms_app:rehearsal@127.0.0.1:55432/restored"
   pnpm dev
   # 確認が終わったら Ctrl+C で止めて、環境変数を消す
   Remove-Item Env:CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE
   ```

5. 後片付け（復元したコピーとダンプを削除する）

   ```powershell
   docker stop jr-restore
   Remove-Item backups\rehearsal.dump, backups\before.json
   Remove-Item Env:NEON_URL, Env:DATABASE_URL -ErrorAction SilentlyContinue
   ```

### 4.2 切り替え当日

手動でデプロイするコミットと、自動デプロイ（CI）で再デプロイするコミットが同じになるよう、切り替えが終わるまで main への Push を止めます。

1. **告知と Push の停止**
   - Discord で、メンテナンスのため一時的に利用できなくなることを告知する。
   - 開発メンバーに、切り替えが終わるまで main に Push しないよう連絡する（GitHub Free の非公開リポジトリではブランチを保護できないため、連絡で止める）。
   - GitHub の Actions で、実行中のワークフローがないことを確認する。
2. **旧システムを停止する**
   - Raspberry Pi 上の Rails: `docker compose -f docker-compose.raspi.yml down`
   - 旧リポジトリの GitHub Actions（Raspberry Pi・Bot へのデプロイ）を無効にする
3. **作業の準備**（デプロイするコミットを確定する）

   ```powershell
   git fetch origin
   git switch main
   git pull --ff-only
   git status --short          # 何も表示されないこと（未コミットの変更があると、デプロイする内容がコミットと一致しない）
   git rev-parse HEAD          # デプロイするコミット。控えておく
   git rev-parse origin/main   # 上と同じであること
   pnpm install --frozen-lockfile
   docker build -t jyogi-rooms-pg-client docker/pg-client
   $env:NEON_URL = [Net.NetworkCredential]::new("", (Read-Host "Neon の管理者ロールの接続 URL" -AsSecureString)).Password
   ```

4. **バックアップを取得する**（旧システム停止後の最終状態）

   コンテナに入り（2.3）、ダンプを取得する。

   ```bash
   pg_dump -Fc -f /backups/before-migration.dump "$NEON_URL"
   exit
   ```

   - あわせて Neon の管理画面で現在時刻を控えておく（ポイントインタイムリストアで戻す場合の基準）。
   - Neon の Free プランは履歴の保持が6時間のため、この時点に戻せるのは6時間以内に限られる。それ以降はこのバックアップが唯一の戻し先になるため、切り替え後もしばらく安全な場所に保管する（個人情報を含むため、保管場所と削除する時期を決めておく）。

5. **バックアップが復元できることを確認する**（確認できるまでマイグレーションに進まない）

   2.4 の手順で `before-migration.dump` を復元し、復元したコピーと本番 DB の重要データを比べる。

   ```powershell
   # 復元したコピーの重要データを記録する
   pnpm -C apps/server db:precheck --save "$PWD\backups\before.json"
   docker stop jr-restore

   # 以降のスクリプトは本番 DB を対象にする。本番 DB と比べる（読み取りのみ）
   $env:DATABASE_URL = $env:NEON_URL
   pnpm -C apps/server db:precheck --compare "$PWD\backups\before.json"
   ```

   - 重要データがすべて「一致」し、「問題は見つかりませんでした」と表示されれば、バックアップは本番 DB と同じ内容で復元できる。
   - 一致しない、または問題が表示された場合は、マイグレーションに進まない。原因を調べるか、旧システムを再開する（5章の切り戻しは不要。DB はまだ変更していない）。

6. **マイグレーションと権限の付与**

   ```powershell
   pnpm -C apps/server db:migrate --production
   pnpm -C apps/server db:precheck --compare "$PWD\backups\before.json"
   ```

   事後確認で、重要データがすべて「一致」することを確認する。続けてコンテナに入り（2.3）、実行用ロールに権限を付与する。

   ```bash
   psql -f /sql/runtime-role.sql "$NEON_URL"
   exit
   ```

   - 権限の付与は1つのトランザクションで行い、エラーが表示された場合は何も変更されていない（最後に `COMMIT` と表示されれば完了）。
   - ロールが見つからない、またはロールに強い権限がある場合も、付与する前に中断する。原因を解消してから再実行する。
   - 以降、マイグレーションでテーブルや列を追加した場合は、`runtime-role.sql` を更新して再実行する（`apps/server/test/runtime-role.test.ts` が権限の過不足を検査する）。

7. **ドメインを空ける**
   - Cloudflare Tunnel（`jyogi-rooms`）の公開ホスト名から `rooms.jyogi.net` を削除する
8. **デプロイする**（初回だけ管理者が手動で行い、カスタムドメイン `rooms.jyogi.net` を割り当てる）

   ```powershell
   pnpm -C apps/server exec wrangler d1 info jyogi-view-logs --profile jyogi   # じょぎのアカウントか確認する
   git rev-parse HEAD   # 手順3で控えたコミットと同じであること
   pnpm -C apps/server exec wrangler secret put READER_API_KEY --profile jyogi
   pnpm -C apps/web build
   pnpm -C apps/server exec wrangler deploy --profile jyogi --domain rooms.jyogi.net --message (git rev-parse HEAD)
   pnpm -C apps/server exec wrangler deployments status --profile jyogi   # Message が手順3で控えたコミットであること
   ```

   - `READER_API_KEY` を交換する場合は、3台のリーダーの `.env` の `API_KEY` も同時に更新する。旧システムの `API_ACCESS_TOKEN` と同じ値にすれば、リーダーの設定変更は不要になる。シークレットはデプロイの前に設定する（後から設定すると、デプロイしたコミットが分からない新しいバージョンになるため）。
   - DNS に `rooms.jyogi.net` のレコード（Tunnel のもの）が残っている場合は、上書きするか確認される。対象が `rooms.jyogi.net` であることを確認して承認する。
   - ダッシュボードで作成した Worker の設定と `wrangler.jsonc` の違いが表示され、続けるか確認された場合は、`wrangler.jsonc` の内容で上書きしてよい。
   - `--domain` は初回だけ付ける。以降のデプロイ（自動デプロイを含む）はカスタムドメインに触れない。
   - デプロイすると施錠アナウンスの Cron も動き始める。旧システム（Rails）が停止していることを確認してから行う（二重に送信されるため）。
   - 旧システムの `API_ACCESS_TOKEN` は旧 Bot Worker（`jyogi-rooms-bot`）も使っているが、V2 では Bot が Worker に統合されているため不要になる。旧 Bot Worker は切り替え後に停止する。

9. **Discord Bot を切り替える**
   - Developer Portal の Interactions Endpoint URL を `https://rooms.jyogi.net/interactions` に変更する（保存時に疎通確認が行われる）
   - スラッシュコマンドを登録する

     ```powershell
     $env:DISCORD_BOT_TOKEN = [Net.NetworkCredential]::new("", (Read-Host "Discord の Bot トークン" -AsSecureString)).Password
     pnpm -C apps/server bot:register
     Remove-Item Env:DISCORD_BOT_TOKEN
     ```

10. **動作確認**
    - [ ] Discord でログインでき、過去の利用履歴・統計が表示される
    - [ ] 部室状況が正しい（旧システム停止時点の在室者・開室状態）
    - [ ] 各部室のリーダーで学生証をタッチし、入室・退室できる（3部室すべて）
    - [ ] Discord に入退室・開閉室の通知が届く
    - [ ] Discord の `/status`、`/list`、`/key` が応答する
    - [ ] 鍵の所持者・予約が旧システムと同じ
11. **自動デプロイを有効にする**（CI のトークンの権限で足りることを、同じコミットの再デプロイで確認する）

    ```powershell
    git fetch origin
    git rev-parse origin/main   # 手順3で控えたコミットと同じであること（違う場合は Push した人に確認し、内容を確かめるまで進まない）
    ```

    - GitHub の Variables に `DEPLOY_ENABLED=true` を設定する
    - Actions → CI →「Run workflow」（Branch: main）で実行し、実行のコミットが手順3で控えたものであることを確認する
    - deploy ジョブが成功したら、`pnpm -C apps/server exec wrangler deployments status --profile jyogi` の Message が同じコミットであることを確認する
    - 失敗した場合は、6章の「CI が失敗した場合」に従う。同じコミットなので、失敗しても稼働中のコードは変わらない
12. **完了**
    - 開発メンバーに、main への Push を再開してよいと連絡する
    - 切り替え完了を告知する
    - 環境変数を消し、PowerShell のウィンドウを閉じる（`Remove-Item Env:NEON_URL, Env:DATABASE_URL -ErrorAction SilentlyContinue`）

旧システムのリソース（Rails・旧 Bot Worker・view-log-worker）は、すぐに削除せず1〜2週間残してから削除する。

## 5. 切り戻し（旧システムに戻す）

V2 のマイグレーションは既存のテーブル・列を変更しない追加のみのため、旧システムはマイグレーション後の DB でもそのまま動作します。

1. GitHub の `DEPLOY_ENABLED` を削除する（自動デプロイで Cron が戻らないようにする）
2. Workers の `jyogi-rooms` → 設定 で、カスタムドメイン `rooms.jyogi.net` と Cron Trigger を削除する（Cron を残すと施錠アナウンスが旧システムと二重に送られる）
3. Cloudflare Tunnel の公開ホスト名 `rooms.jyogi.net` を元に戻す
4. Discord の Interactions Endpoint URL を旧 Bot Worker の URL に戻す
5. 旧システムが参照する部室状況（`room_statuses`）を作り直す（V2 の稼働中の入退室を反映するため）

   接続 URL を入力し（2.2）、コンテナに入って（2.3）実行する。

   ```bash
   psql -v ON_ERROR_STOP=1 -f /sql/rebuild-room-statuses.sql "$NEON_URL"
   exit
   ```

6. Raspberry Pi 上の Rails を起動する
7. リーダーの `API_KEY` を交換していた場合は、旧システムの `API_ACCESS_TOKEN` に戻す

DB のデータ自体に問題がある場合は、Neon のポイントインタイムリストア（Free プランでは6時間以内）、またはバックアップ（`pg_restore`）で復旧します。
復旧すると、復旧時点より後に記録された入退室などは失われるため、必要な記録を先に確認してください。

## 6. 日常の運用

### デプロイ

main に Push すると、CI（整形・lint・型検査・テスト・ビルド）が成功した後に自動でデプロイされます。
Actions の画面から CI を手動で実行（Run workflow）しても、main の内容がデプロイされます。
デプロイしたバージョンには、コミットのハッシュが Message として記録されます（`wrangler deployments status --profile jyogi` で確認できる）。

CI のトークンは Worker `jyogi-rooms` だけの Editor 権限です。コード・バインディング・Cron・変数の変更は `wrangler.jsonc` を変えれば自動デプロイで反映されますが、カスタムドメインの変更や新しい Worker の作成はできません。これらは管理者がダッシュボードで行います。
手動でデプロイする場合は、`pnpm -C apps/web build` の後に `pnpm -C apps/server exec wrangler deploy --profile jyogi --message (git rev-parse HEAD)` を実行します（未コミットの変更がない状態で行う）。

### CI が失敗した場合

deploy ジョブの途中で失敗しても、Worker のデプロイだけは成功している場合があります。失敗したステップを確認し、次のように対応します。

| 失敗したステップ | 本番の状態 | 対応 |
| --- | --- | --- |
| check ジョブ（整形・lint・型検査・テスト・ビルド） | 変わっていない（deploy ジョブは実行されない） | 原因を修正して Push する |
| deploy ジョブの「Web アプリのビルド」まで | 変わっていない | 原因を確認して再実行する |
| 「Cloudflare Workers へデプロイ」 | 次の方法で確認する | 次の方法で確認する |
| 「Discord のスラッシュコマンドを登録」 | Worker は新しいコードで動いている。スラッシュコマンドの定義だけが古い | 再実行する（同じコミットを再デプロイしてからコマンドを登録する） |

「Cloudflare Workers へデプロイ」で失敗した場合:

1. どこまで進んだかを確認する
   - ログに `Uploaded jyogi-rooms` があれば、新しいコードはデプロイ済み。続く `Deployed jyogi-rooms triggers` がなければ、Cron・workers.dev の設定で失敗している
   - `pnpm -C apps/server exec wrangler deployments status --profile jyogi` の Message が、失敗した実行のコミットなら新しいコードで動いている。前のコミットなら何も変わっていない
2. 新しいコードで動いている場合は、Workers の `jyogi-rooms` → 設定 で、Cron Trigger（`* * * * *`）・カスタムドメイン `rooms.jyogi.net`・workers.dev が無効であることを確認し、Web と Discord で動作を確認する
3. 復旧する
   - トークンの期限切れ・権限不足など、原因を直してから、失敗した実行を再実行する（Re-run jobs。同じコミットを再デプロイする）
   - 新しいコードに問題がある場合は、以前のバージョンに戻す（`pnpm -C apps/server exec wrangler rollback --profile jyogi`、または管理画面の Workers → `jyogi-rooms` → デプロイ）。DB のマイグレーションは戻らないため、戻すバージョンが現在の DB で動くことを確認する
   - 調査が終わるまで自動デプロイを止める場合は、GitHub の `DEPLOY_ENABLED` を削除する

古い実行を再実行すると、そのときのコミットがデプロイされます。最新の main をデプロイし直す場合は、「Run workflow」で実行してください。

### 本番 DB のマイグレーション

自動デプロイでは DB を変更しません。スキーマを変更するコードを main に入れる前に、接続 URL を入力して（2.2・2.3）、4.2 の手順4〜6（バックアップ → 復元の確認 → マイグレーションと事後確認・権限の付与）を行ってから、コードを main に Push します。

列の削除・型の変更など、既存データに影響する変更は、プロジェクト責任者の承認を得てから行ってください。

### ログ

Cloudflare の管理画面 → Workers → `jyogi-rooms` → ログ で、エラーや Discord 通知の失敗を確認できます。

### 学生証リーダーの交換・復旧

リーダーは部室ごとに独立しているため、1台の故障は他の部室に影響しません。
新しい Raspberry Pi には [JyogiRooms_raspi](https://github.com/jyogi-web/JyogiRooms_raspi) をセットアップし、`.env` に次の値を設定します。

```
API_URL=https://rooms.jyogi.net/api/rooms/<部室ID>/touch   # 第１部室=1、第２部室=2、第３部室=3
API_KEY=<READER_API_KEY と同じ値>
```

### Wi-Fi による入室

部室の Wi-Fi に接続している部員だけが、Web から入室できる機能です（既定は無効）。
部室の Raspberry Pi が毎分リクエストを送り、サーバーは、その接続元と同じグローバル IP アドレスからの操作を部室の Wi-Fi とみなします。部員の端末の登録は不要です。

**有効にする前に確認すること**

- 部員が使う部室の Wi-Fi ごとに、そこに接続した Raspberry Pi が1台あること。
  Wi-Fi が複数あっても、次の `ip=` の値が同じなら1台でよい
- 部室の外と、グローバル IP アドレスが違うこと。ルーターを学内ネットワークにつなぐ場合、大学全体が同じアドレスになり、部室の外からも入室できてしまうことがある。
  部室の Wi-Fi と、学内の別の Wi-Fi で `https://rooms.jyogi.net/cdn-cgi/trace` を開き、`ip=` の値が違うことを確認する。**同じ場合、この機能は使えない**
- Wi-Fi は全部室で共通のため、どの部室にいるかは区別できない。入室する部室は本人が選ぶ（別の部室も選べてしまう）
- スマートフォンがモバイル通信・VPN・iCloud プライベートリレーを使っていると、部室にいても入室できないことがある

部室の Wi-Fi のうち、JYOGI_NET と JYOGI_NET_5G は同じ `ip=`、NewJyogiNet は別の `ip=` だった（2026-12-22 確認）。
この2つの `ip=` は、`WIFI_ENTRY_FIXED_IPS` に設定している（Raspberry Pi の報告がなくても入室できるようにするため）。
ルーターの IP アドレスは大学のネットワークから割り当てられているため、変わる可能性がある。
部室の Wi-Fi から入室できなくなったら `ip=` を確認して更新する（古い値のままにすると、その値を割り当てられた別の場所から入室できてしまうおそれがある）。

**手順**

1. D1 にテーブルを追加する（既存の閲覧ログは変更しない）

   ```powershell
   pnpm -C apps/server exec wrangler d1 migrations apply VIEW_LOGS_DB --remote --profile jyogi
   ```

2. `wrangler.jsonc` の `WIFI_ENTRY_BLOCKED_IPS` に学内 Wi-Fi の `ip=` の値を設定し、`WIFI_ENTRY_ENABLED` を `"true"` にしてデプロイする。
   学内 Wi-Fi の値が複数ある場合（場所や時間で変わる場合）は、カンマ区切りですべて設定する。Raspberry Pi が誤って学内 Wi-Fi につながっても、学内から入室できないようにするため
3. Raspberry Pi の `crontab -e` に次の2行を追加する（第１〜第３部室の分をまとめて、IPv4 と IPv6 の両方で報告する。API キーは学生証リーダーの `.env` を使う）

   ```
   * * * * * . ~/JyogiRooms_raspi/.env; curl -4 -sf -m 20 -o /dev/null -X POST -H "X-Api-Key: $API_KEY" "${API_URL\%/rooms/*}/rooms/[1-3]/network"
   * * * * * . ~/JyogiRooms_raspi/.env; curl -6 -sf -m 20 -o /dev/null -X POST -H "X-Api-Key: $API_KEY" "${API_URL\%/rooms/*}/rooms/[1-3]/network"
   ```

止めるときは `WIFI_ENTRY_ENABLED` を `"false"` に戻してデプロイし、crontab の行を削除します。学生証による入退室には影響しません。

### API キー・トークンの再発行

- `READER_API_KEY`: `pnpm -C apps/server exec wrangler secret put READER_API_KEY --profile jyogi` で変更し、3台のリーダーの `.env` を更新する（更新するまでそのリーダーは使えなくなる）
- `DISCORD_BOT_TOKEN`: Developer Portal で再発行し、Worker のシークレットと GitHub の Secrets を更新する
- `CLOUDFLARE_API_TOKEN`（CI 用）: 3章の手順6と同じ権限で作り直し、GitHub の Secrets を更新して古いトークンを削除する

### 権限の管理

- admin・manager は Web の管理画面でロールを変更できます（manager は admin を付与できません）。
- 全員が admin でなくなった場合は、`ADMIN_DISCORD_IDS` に Discord ユーザーID を設定して、その人がログインし直すと admin になります。
- Discord サーバーから退出した部員は、10分以内にログイン状態が無効になります。

### 費用

すべて無料枠の範囲で運用できる想定です（Workers: 1日10万リクエスト、Hyperdrive: 1日10万クエリ、D1・KV も無料枠内）。
Neon の Free プランは月 100 CU-hours で、5分間クエリがないと自動停止します。常に DB が稼働し続けないよう、次のようにしています。

- 施錠アナウンスの Cron（毎分）は KV にキャッシュした設定を参照し、DB には問い合わせない
- Web の部室状況・ゲーム状況の自動更新は、画面を操作している間だけ行う（5分間操作がないと止まる）
- Hyperdrive のクエリキャッシュは無効だが、接続を保持しているだけでは Neon の自動停止は妨げられない（Neon はクエリの有無で判定する）

定期的に DB へ問い合わせる処理（ポーリングや Cron）を追加する場合は、この点に注意してください。
切り替え後しばらくは、Neon の管理画面で Compute の稼働時間が想定どおり（部室の利用時間帯だけ稼働している）か確認してください。
