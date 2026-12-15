# 運用手順（本番環境）

本番環境の構成、初回の構築、旧システムからの切り替え、障害時の復旧手順をまとめています。
本番 DB には部員の滞在履歴・学生証の紐付け・個人情報が含まれるため、手順を飛ばさずに実施してください。

## 1. 本番環境の構成

| 対象 | 内容 |
| --- | --- |
| Worker `jyogi-rooms` | Web・API・Discord Bot・施錠アナウンス。カスタムドメイン `rooms.jyogi.net` |
| PostgreSQL（Neon） | 旧システムから引き継いだ DB。Worker からは Hyperdrive 経由で接続する |
| Hyperdrive | Worker と Neon の間の接続プール。**クエリのキャッシュは無効にする**（有効だと部室状況が最大60秒古くなるため） |
| D1 `jyogi-view-logs` | 閲覧ログ。旧 `view-log-worker` が使っていたものを引き継ぐ |
| KV | 施錠アナウンス設定のキャッシュ（Cron が毎分 DB に接続して Neon が休止できなくなるのを防ぐ） |
| Cron Trigger | 毎分起動し、設定した時刻に施錠アナウンスを送る |

### 設定値とシークレット

| 名前 | 設定場所 | 内容 |
| --- | --- | --- |
| `routes` | `apps/server/wrangler.jsonc` | カスタムドメイン `rooms.jyogi.net`。デプロイ時に割り当てられる。設定済み |
| `hyperdrive[].id` | `apps/server/wrangler.jsonc` | Hyperdrive（`jyogi-rooms`）の ID。設定済み |
| `kv_namespaces[].id` | `apps/server/wrangler.jsonc` | KV（`JYOGI_ROOMS_CACHE`）の ID。設定済み |
| `d1_databases[].database_id` | `apps/server/wrangler.jsonc` | 閲覧ログ D1 の ID（旧 view-log-worker と同じ） |
| `DISCORD_CLIENT_ID` | `wrangler.jsonc` の `vars` | Discord アプリケーションの ID。設定済み |
| `DISCORD_GUILD_ID` | `wrangler.jsonc` の `vars` | じょぎ Discord サーバーの ID。設定済み |
| `ANNOUNCE_CHANNEL_ID` | `wrangler.jsonc` の `vars` | 予約・鍵・開閉室の通知と施錠アナウンスを送るチャンネル。設定済み |
| `ENTRY_CHANNEL_ID` | `wrangler.jsonc` の `vars` | 入退室の通知を送るチャンネル。設定済み |
| `DISCORD_CLIENT_SECRET` | Worker のシークレット | OAuth2 のクライアントシークレット |
| `DISCORD_BOT_TOKEN` | Worker のシークレット | Bot トークン（通知の送信・サーバー所属の確認） |
| `DISCORD_PUBLIC_KEY` | Worker のシークレット | Interactions の署名検証用の公開鍵 |
| `READER_API_KEY` | Worker のシークレット | 学生証リーダーの API キー（リーダーの `.env` の `API_KEY` と同じ値） |
| `ADMIN_DISCORD_IDS` | Worker のシークレット | admin にする Discord ユーザーID（カンマ区切り）。ログイン時に admin になる |
| `CLOUDFLARE_API_TOKEN` / `CLOUDFLARE_ACCOUNT_ID` | GitHub の Secrets | CI からのデプロイ用 |
| `DISCORD_BOT_TOKEN` | GitHub の Secrets | CI からのスラッシュコマンド登録用 |
| `DEPLOY_ENABLED` | GitHub の Variables | `true` にすると main への Push で自動デプロイする |

Worker のシークレットは `pnpm -C apps/server exec wrangler secret put <名前>` で設定します。値をファイルやチャットに残さないでください。

ID やチャンネル ID は秘密情報ではないため `wrangler.jsonc` に記載してリポジトリで管理します。
Discord の ID は桁が大きく、数値として扱うと精度が失われるため、必ず文字列（`"..."`）で書いてください。

## 2. 初回の構築

切り替え当日より前に済ませておく作業です。旧システムには影響しません。

1. **Cloudflare にログインする**

   ```bash
   pnpm -C apps/server exec wrangler login
   pnpm -C apps/server exec wrangler whoami   # 対象のアカウントか確認する
   ```

2. **実行用の DB ロールを作成する**（Worker が使う、権限を必要最小限に絞ったロール）

   ここではロールの作成とパスワードの設定だけを行い、テーブルへの権限は切り替え当日のマイグレーション後に付与する（V2 で追加するテーブルが必要なため。3.2 の手順4）。
   Neon 公式の「[Create a restricted role without exposing its password](https://neon.com/docs/manage/roles)」の手順に沿って、本物のパスワードが SQL に残らないようにする。

   - Neon の管理画面・CLI・API で作成したロールは強い権限（`neon_superuser`）を持つため、ロールは SQL で作成する。
   - psql の `\password` は Neon では使えない。また、パスワードなしで作成したロールは管理画面でパスワードをリセットできない。
   - SQL に書いたパスワードは `pg_stat_statements` などに残るため、一時パスワードで作成し、管理画面のリセットで本物のパスワードに置き換える。

   1. psql で管理者ロールとして接続し、ログインできない状態でロールを作成する（Neon の SQL Editor は実行履歴が残るため使わない）

      ```bash
      openssl rand -base64 24   # 一時パスワードを作る（すぐに無効にするため控えなくてよい）
      docker run --rm -it postgres:17 psql "<Neon の管理者ロールの直接接続 URL>"
      ```

      ```sql
      CREATE ROLE jyogi_rooms_app NOLOGIN PASSWORD '<一時パスワード>';
      ```

   2. Neon の管理画面で、プロジェクト `Jyogi-Rooms` → ブランチ `production` → Roles → `jyogi_rooms_app` のメニュー →「Reset password」を実行する。表示されたパスワードは手順3の Hyperdrive の作成にだけ使い、ファイルやチャットに残さない（必要になったら管理画面の「Connect」で再表示できる）。
   3. psql でログインを許可する（Hyperdrive の作成時に接続確認が行われるため。テーブルへの権限はまだないので、この時点ではデータを読めない）

      ```sql
      ALTER ROLE jyogi_rooms_app LOGIN;
      ```

   - このロールは、過去の入退室・開閉室の記録の書き換えや削除、学生証の紐付けの書き換え、Discord ID の変更などができない（`apps/server/scripts/sql/runtime-role.sql` のコメント参照）。
   - マイグレーション・バックアップ・事前確認は、引き続き管理者ロールで行う。
   - パスワードを再発行する場合は、手順2と同じくリセットし、Hyperdrive の接続情報を更新する（`wrangler hyperdrive update`）。

3. **Hyperdrive を作成する**（実行用ロール `jyogi_rooms_app` の、Neon の「Pooled connection」をオフにした直接接続の URL を使う）

   ```bash
   pnpm -C apps/server exec wrangler hyperdrive create jyogi-rooms \
     --connection-string="<jyogi_rooms_app の直接接続 URL>" --caching-disabled
   ```

   表示された ID を `wrangler.jsonc` の `hyperdrive[0].id` に設定する（設定済み）。
   クエリのキャッシュは無効にする（有効にすると、入退室の直後でも最大60秒古い部室状況が表示されるため）。

4. **閲覧ログの D1 を確認する**（旧 view-log-worker のもの。ID は設定済み）

   ```bash
   pnpm -C apps/server exec wrangler d1 migrations list VIEW_LOGS_DB --remote
   ```

   「適用待ちのマイグレーションはない」と表示されることを確認する。

5. **Discord Developer Portal**（旧システムの Bot と同じアプリケーションを使う）
   - OAuth2 → Redirects に `https://rooms.jyogi.net/auth/callback` を追加する
   - Bot → Public Bot をオフにする（他のサーバーに Bot を追加できないようにする。V2 もじょぎのサーバー以外からのコマンドには応じない）
   - Client Secret・Public Key を控える（Worker のシークレットとして、切り替え当日に設定する）

6. **GitHub の設定**（Settings → Secrets and variables → Actions）
   - Secrets: `CLOUDFLARE_API_TOKEN`（テンプレート「Edit Cloudflare Workers」で、対象をじょぎのアカウントと `jyogi.net` ゾーンに限定する。カスタムドメインの割り当てに Workers Routes の権限が必要）、`CLOUDFLARE_ACCOUNT_ID`、`DISCORD_BOT_TOKEN`
   - Environments に `production` を作る（必要であれば承認者を設定する）
   - Variables の `DEPLOY_ENABLED` は、切り替えが完了するまで設定しない

## 3. 本番への切り替え

### 3.1 リハーサル（切り替え前に必ず行う）

本番 DB のコピーをローカルに作り、マイグレーションと動作を確認します。
ダンプには個人情報が含まれるため、`backups/`（Git の管理外）に保存し、確認が終わったら削除してください。

```bash
# 本番 DB のダンプを取得する（読み取りのみ。PostgreSQL のバージョンに合わせたイメージを使う）
mkdir -p backups
docker run --rm postgres:17 pg_dump "<Neon の直接接続 URL>" -Fc > backups/rehearsal.dump

# ローカルに復元する
docker compose exec -T db psql -U postgres -c "DROP DATABASE IF EXISTS rehearsal" -c "CREATE DATABASE rehearsal"
docker compose exec -T db pg_restore -U postgres -d rehearsal --no-owner < backups/rehearsal.dump

# 事前確認 → マイグレーション → 事後確認
export DATABASE_URL=postgres://postgres:postgres@localhost:5432/rehearsal
pnpm -C apps/server db:precheck --save backups/before.json
pnpm -C apps/server db:migrate
pnpm -C apps/server db:precheck --compare backups/before.json

# 実行用ロールに権限を付与する（ロールはローカルに1回だけ作成する。「already exists」と表示された場合は作成済み）
docker compose exec -T db psql -U postgres -c "CREATE ROLE jyogi_rooms_app NOLOGIN"
docker compose exec -T db psql -U postgres -d rehearsal < apps/server/scripts/sql/runtime-role.sql
```

- 事前確認で「問題」が表示された場合は、マイグレーションが失敗するか、移行後に不整合が起きます。対応を決めるまで切り替えないでください。
- 事後確認で、重要データ（入退室履歴・学生証の紐付け・鍵など）がすべて「一致」することを確認します。
- `apps/server/wrangler.jsonc` の `localConnectionString` を一時的に `rehearsal` に変えて `pnpm dev` を起動すると、本番データのコピーで画面を確認できます（開発用ログインで既存ユーザーとしてログインし、履歴・統計・鍵・予約が旧システムと同じであることを確認する）。確認後は元に戻してください。

### 3.2 切り替え当日

1. Discord で、メンテナンスのため一時的に利用できなくなることを告知する。
2. **旧システムを停止する**
   - Raspberry Pi 上の Rails: `docker compose -f docker-compose.raspi.yml down`
   - 旧リポジトリの GitHub Actions（Raspberry Pi・Bot へのデプロイ）を無効にする
3. **バックアップを取得する**（旧システム停止後の最終状態）

   ```bash
   docker run --rm postgres:17 pg_dump "<Neon の直接接続 URL>" -Fc > backups/before-migration.dump
   ```

   あわせて Neon の管理画面で現在時刻を控えておく（ポイントインタイムリストアで戻す場合の基準）。
4. **事前確認とマイグレーション**

   ```bash
   export DATABASE_URL="<Neon の直接接続 URL>"
   pnpm -C apps/server db:precheck --save backups/before.json
   pnpm -C apps/server db:migrate --production
   pnpm -C apps/server db:precheck --compare backups/before.json

   # 実行用ロールに権限を付与する（何度実行しても同じ結果になる）
   docker run --rm -i postgres:17 psql "<Neon の管理者ロールの直接接続 URL>" < apps/server/scripts/sql/runtime-role.sql
   ```

   権限の付与は1つのトランザクションで行い、エラーが表示された場合は何も変更されていない（最後に `COMMIT` と表示されれば完了）。
   ロールが見つからない、またはロールに強い権限がある場合も、付与する前に中断する。原因を解消してから再実行する。

   以降、マイグレーションでテーブルや列を追加した場合は、`runtime-role.sql` を更新して再実行する（`apps/server/test/runtime-role.test.ts` が権限の過不足を検査する）。

5. **ドメインを空ける**
   - Cloudflare Tunnel（`jyogi-rooms`）の公開ホスト名から `rooms.jyogi.net` を削除する
   - DNS（`jyogi.net`）に `rooms` のレコードが残っていないことを確認し、残っていれば削除する（残っていると次の手順でカスタムドメインを割り当てられない）
6. **デプロイする**（カスタムドメイン `rooms.jyogi.net` も `wrangler.jsonc` の `routes` に従って割り当てられる）

   ```bash
   pnpm -C apps/server exec wrangler whoami   # じょぎのアカウントか確認する
   pnpm -C apps/web build
   pnpm -C apps/server exec wrangler deploy
   ```

   シークレット（1章の表）を設定していない場合は、ここで `wrangler secret put` で設定する。
   - `READER_API_KEY` を旧システムの `API_ACCESS_TOKEN` と同じ値にすると、リーダーの設定変更が不要になる。キーを交換する場合は、新しいキーを設定し、3台のリーダーの `.env` の `API_KEY` も同時に更新する。
   - 旧システムの `API_ACCESS_TOKEN` は旧 Bot Worker（`jyogi-rooms-bot`）も使っているが、V2 では Bot が Worker に統合されているため不要になる。旧 Bot Worker は切り替え後に停止する。
   - 実行用 DB ロールと Hyperdrive は、この時点までに作成しておく（2章の手順2・3）。
   - デプロイすると施錠アナウンスの Cron も動き始める。旧システム（Rails）が停止していることを確認してから行う（二重に送信されるため）。
7. **Discord Bot を切り替える**
   - Developer Portal の Interactions Endpoint URL を `https://rooms.jyogi.net/interactions` に変更する（保存時に疎通確認が行われる）
   - `DISCORD_BOT_TOKEN=... pnpm -C apps/server bot:register` でコマンドを登録する
8. **動作確認**
   - [ ] Discord でログインでき、過去の利用履歴・統計が表示される
   - [ ] 部室状況が正しい（旧システム停止時点の在室者・開室状態）
   - [ ] 各部室のリーダーで学生証をタッチし、入室・退室できる（3部室すべて）
   - [ ] Discord に入退室・開閉室の通知が届く
   - [ ] Discord の `/status`、`/list`、`/key` が応答する
   - [ ] 鍵の所持者・予約が旧システムと同じ
9. GitHub の Variables に `DEPLOY_ENABLED=true` を設定し、以降は main への Push で自動デプロイされるようにする。
10. 切り替え完了を告知する。

旧システムのリソース（Rails・旧 Bot Worker・view-log-worker）は、すぐに削除せず1〜2週間残してから削除する。

## 4. 切り戻し（旧システムに戻す）

V2 のマイグレーションは既存のテーブル・列を変更しない追加のみのため、旧システムはマイグレーション後の DB でもそのまま動作します。

1. GitHub の `DEPLOY_ENABLED` を削除する（自動デプロイでドメインや Cron が戻らないようにする）
2. Workers の `jyogi-rooms` → 設定 で、カスタムドメイン `rooms.jyogi.net` と Cron Trigger を削除する（Cron を残すと施錠アナウンスが旧システムと二重に送られる）
3. Cloudflare Tunnel の公開ホスト名 `rooms.jyogi.net` を元に戻す
4. Discord の Interactions Endpoint URL を旧 Bot Worker の URL に戻す
5. 旧システムが参照する部室状況（`room_statuses`）を作り直す（V2 の稼働中の入退室を反映するため）

   ```bash
   docker run --rm -i postgres:17 psql "<Neon の直接接続 URL>" < apps/server/scripts/sql/rebuild-room-statuses.sql
   ```

6. Raspberry Pi 上の Rails を起動する
7. リーダーの `API_KEY` を交換していた場合は、旧システムの `API_ACCESS_TOKEN` に戻す

DB のデータ自体に問題がある場合は、Neon のポイントインタイムリストア、またはバックアップ（`pg_restore`）で復旧します。
復旧すると、復旧時点より後に記録された入退室などは失われるため、必要な記録を先に確認してください。

## 5. 日常の運用

### デプロイ

main に Push すると、CI（整形・lint・型検査・テスト・ビルド）が成功した後に自動でデプロイされます。
デプロイ後に問題が見つかった場合は、Cloudflare の管理画面（Workers → デプロイ）から以前のバージョンに戻せます。

### 本番 DB のマイグレーション

自動デプロイでは DB を変更しません。スキーマを変更するコードを main に入れる前に、次の手順で適用します。

1. バックアップを取得する（3.2 の手順3）
2. `pnpm -C apps/server db:precheck --save backups/before.json`
3. `pnpm -C apps/server db:migrate --production`
4. `pnpm -C apps/server db:precheck --compare backups/before.json`
5. コードを main に Push する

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

### API キー・トークンの再発行

- `READER_API_KEY`: `wrangler secret put READER_API_KEY` で変更し、3台のリーダーの `.env` を更新する（更新するまでそのリーダーは使えなくなる）
- `DISCORD_BOT_TOKEN`: Developer Portal で再発行し、Worker のシークレットと GitHub の Secrets を更新する

### 権限の管理

- admin・manager は Web の管理画面でロールを変更できます（manager は admin を付与できません）。
- 全員が admin でなくなった場合は、`ADMIN_DISCORD_IDS` に Discord ユーザーID を設定して、その人がログインし直すと admin になります。
- Discord サーバーから退出した部員は、10分以内にログイン状態が無効になります。

### 費用

すべて無料枠の範囲で運用できる想定です（Workers: 1日10万リクエスト、Hyperdrive: 1日10万クエリ、D1・KV も無料枠内）。
Neon の Free プランは月 100 CU-hours で、5分間クエリがないと自動停止します。常に DB が稼働し続けないよう、次のようにしています。

- 施錠アナウンスの Cron（毎分）は KV にキャッシュした設定を参照し、DB には問い合わせない
- Web の部室状況の自動更新は、画面を操作している間だけ行う（5分間操作がないと止まる）
- Hyperdrive のクエリキャッシュは無効だが、接続を保持しているだけでは Neon は停止を妨げられない（Neon はクエリの有無で判定する）

定期的に DB へ問い合わせる処理（ポーリングや Cron）を追加する場合は、この点に注意してください。
切り替え後しばらくは、Neon の管理画面で Compute の稼働時間が想定どおり（部室の利用時間帯だけ稼働している）か確認してください。
