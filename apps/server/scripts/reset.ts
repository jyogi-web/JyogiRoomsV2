// ローカルDBを作り直す（全データ削除 → マイグレーション → サンプルデータ投入）
import { execFileSync } from "node:child_process";
import pg from "pg";
import { assertLocalDatabase, databaseUrl } from "./_shared.ts";

const url = databaseUrl();
assertLocalDatabase(url, "db:reset");

const client = new pg.Client({ connectionString: url });
await client.connect();
await client.query(
  "DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public; DROP SCHEMA IF EXISTS drizzle CASCADE;",
);
await client.end();
console.info("ローカルDBを初期化しました。");

for (const script of ["scripts/migrate.ts", "scripts/seed.ts"]) {
  execFileSync(process.execPath, [script], { stdio: "inherit", env: process.env });
}
