import type { NodePgQueryResultHKT } from "drizzle-orm/node-postgres";
import { drizzle } from "drizzle-orm/node-postgres";
import type { PgDatabase } from "drizzle-orm/pg-core";
import pg from "pg";
import * as schema from "./schema.ts";

// timestamp without time zone の列は UTC として読み書きする。
// pg ドライバは既定で実行環境のタイムゾーン（開発者のPCでは JST）を使うため、
// 生の SQL に Date を渡したときに時刻がずれないよう UTC に固定する。
pg.defaults.parseInputDatesAsUTC = true;
pg.types.setTypeParser(
  pg.types.builtins.TIMESTAMP,
  (value) => new Date(`${value.replace(" ", "T")}Z`),
);

/** DB 操作の入口。トランザクション内（tx）でも同じ型で扱える */
export type Db = PgDatabase<NodePgQueryResultHKT, typeof schema>;

/** ローカル開発用DB（docker compose）の接続先 */
export const LOCAL_DATABASE_URL = "postgres://postgres:postgres@localhost:5432/jyogi_rooms";

/**
 * 1リクエスト分のDB接続を開く。
 * Workers では接続をリクエストをまたいで使い回せないため、処理の最後に close() を呼ぶ。
 * （本番では Hyperdrive がコネクションプールを担うため、毎回の接続は軽い）
 */
export async function openDb(connectionString: string) {
  const client = new pg.Client({ connectionString });
  await client.connect();
  return {
    db: drizzle(client, { schema }) as Db,
    close: () => client.end(),
  };
}

/** テストやスクリプト用のコネクションプール */
export function createPool(connectionString: string) {
  const pool = new pg.Pool({ connectionString, max: 5 });
  return { db: drizzle(pool, { schema }) as Db, pool };
}

export { schema };
