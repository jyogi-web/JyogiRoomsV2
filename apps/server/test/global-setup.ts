// テスト用DB（jyogi_rooms_test）を空の状態から作り直し、マイグレーションを適用する
import { fileURLToPath } from "node:url";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { createPool } from "../src/db/client.ts";
import { TEST_DATABASE_URL, assertTestDatabase } from "./helpers.ts";

export async function setup() {
  assertTestDatabase(TEST_DATABASE_URL);
  const { db, pool } = createPool(TEST_DATABASE_URL);
  try {
    await pool.query(
      "DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public; DROP SCHEMA IF EXISTS drizzle CASCADE;",
    );
    await migrate(db, { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) });
  } finally {
    await pool.end();
  }
}
