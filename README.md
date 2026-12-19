# Jyogi Rooms

福岡工業大学 情報技術研究部（じょぎ）の部室管理システム

学生証を利用した入退室管理や、部室の開閉状況、鍵の所持者、
予約状況、来室予定、第二部室のゲーム状況などをWebとDiscordから確認できます

## 開発背景

じょぎでは、3つの部室に設置された学生証リーダーと、
Webアプリケーション、Discordを連携させて部室の利用状況を管理しています

従来の[JyogiRooms](https://github.com/jyogi-web/JyogiRooms)では、
Ruby on Railsの保守やオンプレミス環境の管理が
メンテナーの負担となっていました

大学の部活動という性質上、卒業や世代交代によって
開発者や運用担当者は定期的に変わります

今後も継続して開発・運用できるよう、既存の機能とデータを
引き継ぎながらシステムを再構築しています

## 関連資料

| 資料 | 内容 |
| --- | --- |
| [REQUIREMENTS.md](./REQUIREMENTS.md) | 機能要件・業務ルール・システムに求められる仕様 |
| [CLAUDE.md](./CLAUDE.md) | AIを利用した開発における方針・規約 |
| [docs/operations.md](./docs/operations.md) | 本番環境の構築・本番移行・障害時の復旧手順 |
| [旧JyogiRooms](https://github.com/jyogi-web/JyogiRooms) | リプレイス前の実装 |
| [JyogiRooms_raspi](https://github.com/jyogi-web/JyogiRooms_raspi) | 学生証リーダー（Raspberry Pi）のプログラム |

## システム構成

```
 学生証リーダー（Raspberry Pi × 3）──┐
   POST /api/rooms/:id/touch          │
                                       ▼
 Web ブラウザ ──────────────▶  Cloudflare Workers（apps/server）
   React（apps/web）                   ├ Web アプリの配信
                                       ├ API（Hono）
 Discord ───────────────────▶          ├ Discord Bot（/interactions）
   スラッシュコマンド                    ├ 施錠アナウンス（Cron）
                                       └ Discord への通知
                                       │
                         ┌─────────────┼──────────────┐
                         ▼             ▼              ▼
                  PostgreSQL（Neon）  D1（閲覧ログ）   KV（設定のキャッシュ）
                  Hyperdrive 経由
```

- Web・API・Discord Bot は1つの Worker にまとめています。Bot も Web と同じ処理（`apps/server/src/domain`）を直接使うため、Web と Discord で表示が食い違いません。
- 学生証リーダーの API（URL・ヘッダー・レスポンス）は旧システムと互換です。
- DB は旧システムの PostgreSQL をそのまま引き継いでいます（テーブル構造は `apps/server/src/db/schema.ts`）。

### 採用技術

| 用途 | 技術 |
| --- | --- |
| 言語 | TypeScript |
| パッケージ管理 | pnpm（ワークスペース） |
| 開発ツール | [Vite+](https://viteplus.dev/)（`vp`: 整形・lint・型検査・テスト・ビルド） |
| Web | React、React Router、TanStack Query、Tailwind CSS |
| API | Hono（Web からは型付きの RPC クライアントで呼び出す） |
| DB | PostgreSQL、Drizzle ORM |
| 実行環境 | Cloudflare Workers（Hyperdrive・D1・KV・Cron Triggers） |
| 認証 | Discord OAuth2 |
| テスト | Vitest（`vp test`）。DB を使うテストは Docker の PostgreSQL で実行する |

### ディレクトリ構成

```
apps/
├── web/                      Web アプリ（React）
│   └── src/
│       ├── pages/            画面（1画面1ファイル。URL との対応は routes.tsx）
│       ├── components/       複数の画面で使う部品（レイアウト・アイコンなど）
│       └── lib/              API 呼び出し・ログイン状態・日時の表示など
└── server/                   サーバー（Cloudflare Worker）
    ├── src/
    │   ├── domain/           業務ロジック（入退室・学生証・鍵・予約・統計・ゲーム状況・来室予定）
    │   ├── routes/           API の定義（Web 向け・管理・リーダー・ログイン）
    │   ├── bot/              Discord Bot（commands/ にコマンドの処理、definitions.ts に定義）
    │   ├── discord/          Discord への通知・API 呼び出し
    │   └── db/               DB のスキーマと接続
    ├── drizzle/              DB のマイグレーション（SQL）
    ├── d1-migrations/        閲覧ログ・部員の端末（D1）のマイグレーション
    ├── scripts/              開発・運用のためのスクリプト
    └── test/                 テスト
```

## 開発環境のセットアップ

### 必要なもの

- [Node.js](https://nodejs.org/) 24（22.18 以上なら動作します）
- [pnpm](https://pnpm.io/ja/installation)（バージョンはリポジトリで指定しており、自動で切り替わります）
- [Docker](https://www.docker.com/)（ローカルの PostgreSQL に使用）

Discord や Cloudflare のアカウント・認証情報は、ローカル開発には不要です。

### 初回のみ

```bash
git clone https://github.com/jyogi-web/JyogiRoomsV2.git
cd JyogiRoomsV2
pnpm install
pnpm dev:setup
```

`pnpm dev:setup` は次の処理を行います。

1. Docker で PostgreSQL を起動する
2. ローカル用の設定ファイル `apps/server/.dev.vars` を作る
3. DB を作り、サンプルデータ（部員7人・入退室履歴・予約など）を入れる
4. 閲覧ログ用のローカル DB（D1）を作る

### 起動

```bash
pnpm dev
```

http://localhost:5180 を開き、ログイン画面の「開発用ログイン」から好きなユーザーを選んでください。
admin・manager・member・observer それぞれの権限で表示や操作を確認できます。

- Web: http://localhost:5180（変更は自動で反映されます）
- API・Bot: http://localhost:8787（`apps/server` を変更すると自動で再起動します）
- DB を起動していない場合は、先に `pnpm db:up` を実行します。

## 開発の進め方

### よく使うコマンド

| コマンド | 内容 |
| --- | --- |
| `pnpm dev` | 開発サーバーを起動する |
| `pnpm check` | 整形・lint・型検査（`pnpm fix` で自動修正） |
| `pnpm test` | テストを実行する（DB が起動している必要があります） |
| `pnpm ready` | Push 前の確認（check・test・build をまとめて実行） |
| `pnpm db:up` / `pnpm db:down` | ローカルの DB を起動・停止する |
| `pnpm db:reset` | ローカルの DB を作り直す（サンプルデータに戻る） |
| `pnpm touch <部室ID> <カードUID>` | 学生証リーダーのタッチを再現する |
| `pnpm wifi <部室ID> <MACアドレス>` | 部室の Wi-Fi への接続確認を再現する |
| `pnpm bot <コマンド> [オプション=値]` | Discord のスラッシュコマンドを再現する |

Push する前に `pnpm ready` が成功することを確認してください。GitHub でも同じ確認（CI）が自動で実行されます。

### Web アプリ（apps/web）

- 画面は `apps/web/src/pages/` にあり、URL との対応は `apps/web/src/routes.tsx` に書きます。
- API は `lib/api.ts` の `api` と `call` で呼び出します。サーバーの API 定義から型が自動で付くため、URL や返り値を手で書く必要はありません。

  ```tsx
  // データの取得
  const rooms = useQuery({ queryKey: ["rooms"], queryFn: () => call(api.api.rooms.$get()) });

  // データの変更（成功・失敗をトーストで表示し、関連する表示を更新する）
  const exit = useApiMutation({
    mutationFn: () => call(api.api.rooms[":roomId"].exit.$post({ param: { roomId: "1" } })),
    successMessage: "退室しました",
    invalidate: [["rooms"]],
  });
  ```

- 読み込み中・取得失敗の表示は `components/QueryState.tsx` を使います（「データがない」と「取得に失敗した」を区別して表示するため）。
- 日時は必ず `lib/format.ts` の関数で表示します（端末の設定に関係なく日本時間で表示されます）。
- ログイン中のユーザーと権限は `useMe()`（`lib/auth.tsx`）で取得できます。表示の出し分けに使いますが、権限の確認は必ずサーバー側でも行われます。

### Discord Bot（apps/server/src/bot）

- コマンドの処理は `bot/commands/`、Discord に登録するコマンドの定義（名前・オプション・説明）は `bot/definitions.ts` にあります。
- コマンドは `domain/` の関数を直接呼び出して DB を参照します。新しい情報が必要な場合は `domain/` に関数を追加します。
- Discord を使わずに、ローカルで動作を確認できます（`pnpm dev` を起動した状態で実行）。

  ```bash
  pnpm bot status
  pnpm bot status room=1 public=false
  pnpm bot reserve date=tomorrow start=13 end=15 purpose=勉強会
  pnpm bot me --user 900000000000000001   # 開発 太郎として実行
  pnpm bot game now                       # サブコマンド
  pnpm bot cancel --autocomplete reservation   # 入力中の候補を表示
  pnpm bot --component reservation-cancel:12   # ボタンを押したことにする（custom_id は応答に表示される）
  ```

  本番と同じ署名検証を通るように、ローカル専用の鍵で署名して送信します。
- ボタンは custom_id を「prefix:引数」の形にし、押されたときの処理（`ComponentHandler`）を prefix で選びます。ボタンは表示された本人以外からも押せる前提で、権限は処理の中で確認します。
- 入退室や予約などの通知は、ローカルでは Discord に送信されず、`pnpm dev` のターミナルに内容が表示されます。
- コマンドの定義を変更した場合、本番の Discord への登録は main に Push した後に CI が行います。

### バックエンド（apps/server）

- 業務ロジックは `domain/` に置き、API（`routes/`）と Bot（`bot/`）から呼び出します。
- 入退室・学生証・鍵・予約など、データの整合性に関わる処理には `test/` にテストがあります。不具合を直したときは再発防止のテストを追加してください。
- 日時は DB に UTC で保存し、日付・期間の判定は日本時間で行います（`lib/time.ts`）。
- DB（Neon の無料枠）は、5分間クエリがないと停止して稼働時間を節約します。定期的に DB へ問い合わせる処理（ポーリングや Cron）を追加するときは、[docs/operations.md](./docs/operations.md) の「費用」を確認してください。
- 本番の Worker は権限を絞った DB ロールで動きます。テーブルや列を追加したら `apps/server/scripts/sql/runtime-role.sql` も更新してください（`pnpm test` で権限の過不足を検査します）。

### DB のスキーマを変更する

DB は旧システムから引き継いだ本番データを含みます。既存の列の削除・型変更など、既存データに影響する変更は事前にプロジェクト責任者に相談してください。

1. `apps/server/src/db/schema.ts` を変更する
2. `pnpm -C apps/server db:generate` でマイグレーション（`apps/server/drizzle/*.sql`）を作る
3. 生成された SQL を読み、意図した変更だけが含まれていることを確認する
4. `pnpm db:migrate` でローカルの DB に適用し、`pnpm test` を実行する

本番 DB への適用は自動では行われません（[docs/operations.md](./docs/operations.md)）。`drizzle-kit push` は既存のテーブルを削除するおそれがあるため使用しないでください。

### 学生証リーダーの動作確認

実機がなくても、リーダーと同じリクエストを送って確認できます（`pnpm dev` を起動した状態で実行）。

```bash
pnpm touch 1 DEV00000003           # 部員 一郎の学生証で第１部室にタッチ（入室・退室）
pnpm touch 2 NEWCARD01 --student s24a999 --name テスト   # 未登録の学生証（学籍番号 s24a999）
```

学生証の登録を確認する場合は、Web の「学生証管理」で部室と学籍番号（例: `s24a999`）を入力して登録を開始し、その部室と同じ学籍番号を指定して未登録のカードをタッチします。
学籍番号が一致しないカードは登録されません（他の人の学生証が誤って登録されたり、その人の情報が表示されたりしないようにするため）。

リーダー（Raspberry Pi）が使う API は次のとおりです。

```
POST /api/rooms/:room_id/touch
X-Api-Key: <READER_API_KEY>
Content-Type: application/json

{ "card_uid": "04A1B2C3D4E5F6", "student_id": "s24a001", "student_name": "ヤマダタロウ" }
```

レスポンスは `{"action":"enter"|"exit"|"registration", "user":{...}, ...}`、エラー時は `{"error":"..."}` です。
通信エラーで再送する場合は、同じタッチに同じ `Idempotency-Key` ヘッダーを付けると、入退室が二重に反転しません（任意）。

### Wi-Fi による入室の動作確認

Web の「学生証管理」で端末の MAC アドレス（例: `a2:b3:c4:d5:e6:f7`）を登録し、次のコマンドで接続を再現します。5分間、「部室状況」に「入室する」ボタンが表示されます。

```bash
pnpm wifi 1 a2:b3:c4:d5:e6:f7      # 第１部室の Wi-Fi に接続していることにする
```

以前に作った環境では、先に `pnpm -C apps/server d1:migrate` を実行し、`apps/server/.dev.vars` に `WIFI_ENTRY_ENABLED=true` を追加してください。
実際の確認は、部室の Raspberry Pi で動かす `raspi/wifi_presence.py` が行います（設置方法は [docs/operations.md](./docs/operations.md)）。

### ゲーム状況の動作確認

開始・参加は第２部室に入室中の人だけができるため、先に入室させます（`pnpm dev` を起動した状態で実行）。

```bash
pnpm touch 2 DEV00000003           # 部員 一郎が第２部室に入室（もう一度実行すると退室し、ゲームからも抜ける）
```

部室の退室・閉室とゲームの終了は、同じトランザクションで更新します（`domain/rooms.ts` から `domain/game-sessions.ts` を呼び出す）。
部室のゲーム機の近くには、`https://rooms.jyogi.net/games` を開く QR コードを貼って使います（URL から作った QR コードを印刷するだけで、設定は不要です）。

## トラブルシューティング

| 症状 | 対処 |
| --- | --- |
| `pnpm dev` で DB に接続できない | Docker が起動しているか確認し、`pnpm db:up` を実行する |
| ポート 5432 が使用中 | 他の PostgreSQL を停止する |
| API が応答しない（`pnpm dev` は起動している） | 以前に起動した `pnpm dev` が残っている可能性がある。ターミナルをすべて閉じるか、ポート 8787 を使っているプロセスを終了してから起動し直す |
| 画面が真っ白・古い画面が表示される | 同じポートを使う別のプロジェクトのキャッシュが残っている可能性があるため、ブラウザのシークレットウィンドウで開く |
| サンプルデータに戻したい | `pnpm db:reset` |
| `.dev.vars` を作り直したい | `apps/server/.dev.vars` を削除して `pnpm -C apps/server exec node scripts/setup-dev-vars.ts` |

## 本番環境

| 項目 | 内容 |
| --- | --- |
| URL | https://rooms.jyogi.net |
| 実行環境 | Cloudflare Workers（`apps/server/wrangler.jsonc`） |
| DB | Neon（PostgreSQL）。Workers からは Hyperdrive 経由で接続する |
| デプロイ | main への Push 時に CI が自動でデプロイする（リポジトリ変数 `DEPLOY_ENABLED` が `true` の場合） |
| DB のマイグレーション | 自動では行わない。手順は [docs/operations.md](./docs/operations.md) |

本番環境の設定値・シークレット、初回の構築手順、障害時の復旧手順は [docs/operations.md](./docs/operations.md) にまとめています。
