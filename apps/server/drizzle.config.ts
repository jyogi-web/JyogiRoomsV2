import { defineConfig } from "drizzle-kit";

// マイグレーションファイルの生成（pnpm db:generate）に使用する設定
// 適用は scripts/migrate.ts で行う（本番への誤適用を防ぐ確認処理があるため）
export default defineConfig({
  dialect: "postgresql",
  schema: "./src/db/schema.ts",
  out: "./drizzle",
  dbCredentials: {
    url: process.env.DATABASE_URL ?? "postgres://postgres:postgres@localhost:5432/jyogi_rooms",
  },
});
