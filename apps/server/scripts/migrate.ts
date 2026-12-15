// マイグレーションを適用する
//   ローカル: pnpm db:migrate
//   本番:     環境変数 DATABASE_URL に Neon の接続 URL を入れて pnpm -C apps/server db:migrate --production
// 本番へ適用する前に、必ずバックアップの取得と復元の確認、scripts/precheck.ts を行うこと（docs/operations.md 4.2）
import { fileURLToPath } from "node:url";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { createPool } from "../src/db/client.ts";
import { databaseUrl, isLocalDatabase } from "./_shared.ts";

const url = databaseUrl();
const host = new URL(url).hostname;

if (!isLocalDatabase(url) && !process.argv.includes("--production")) {
  console.error(`ローカル以外のDB（${host}）へ適用するには --production を指定してください。`);
  process.exit(1);
}

const { db, pool } = createPool(url);
try {
  console.info(`マイグレーションを適用します: ${host}`);
  await migrate(db, {
    migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)),
  });
  console.info("完了しました。");
} finally {
  await pool.end();
}
