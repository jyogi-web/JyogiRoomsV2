// テスト用の共通処理
import { sql } from "drizzle-orm";
import { afterAll, beforeEach } from "vite-plus/test";
import type { Db } from "../src/db/client.ts";
import { createPool, schema } from "../src/db/client.ts";
import type { Actor, Role } from "../src/domain/users.ts";

export const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? "postgres://postgres:postgres@localhost:5432/jyogi_rooms_test";

/** テストファイルごとにDB接続を用意し、各テストの前にデータを初期化する */
export function setupTestDb() {
  const { db, pool } = createPool(TEST_DATABASE_URL);
  beforeEach(async () => {
    await resetData(db);
  });
  afterAll(async () => {
    await pool.end();
  });
  return db;
}

const TABLES = [
  "reader_requests",
  "user_sessions",
  "access_tokens",
  "app_updates",
  "key_transfer_logs",
  "keys",
  "nfc_cards",
  "nfc_registration_requests",
  "reservations",
  "room_sessions",
  "room_statuses",
  "room_visits",
  "scheduled_announcements",
  "settings",
  "users",
  "rooms",
  "roles",
];

/** 全データを削除し、マスターデータ（ロール・3部室・各5本の鍵）を入れる */
export async function resetData(db: Db) {
  await db.execute(sql.raw(`TRUNCATE ${TABLES.join(", ")} RESTART IDENTITY CASCADE`));
  await db
    .insert(schema.roles)
    .values(["admin", "manager", "member", "observer"].map((name) => ({ name })));
  await db.insert(schema.rooms).values([
    { name: "第１部室", roomNumber: "322" },
    { name: "第２部室", roomNumber: "321" },
    { name: "第３部室", roomNumber: "224" },
  ]);
  for (const roomId of [1, 2, 3]) {
    await db.insert(schema.keys).values(Array.from({ length: 5 }, () => ({ roomId })));
  }
}

let userSeq = 0;

/** ユーザーを作成し、権限判定用の Actor を返す */
export async function createUser(
  db: Db,
  options: { role?: Role; name?: string; cardUid?: string } = {},
): Promise<Actor & { name: string }> {
  // await の前に番号を確定させる（同時に作成しても重複しないように）
  const seq = ++userSeq;
  const role = options.role ?? "member";
  const name = options.name ?? `ユーザー${seq}`;
  const [roleRow] = await db
    .execute<{ id: number }>(sql`SELECT id FROM roles WHERE name = ${role}`)
    .then((r) => r.rows);
  const [user] = await db
    .insert(schema.users)
    .values({
      discordId: `test-${seq}-${Date.now()}`,
      username: `user${seq}`,
      displayName: name,
      roleId: roleRow.id,
    })
    .returning({ id: schema.users.id });
  if (options.cardUid) {
    await db.insert(schema.nfcCards).values({
      userId: user.id,
      cardUid: options.cardUid,
      studentId: "s00a000",
      studentName: name,
    });
  }
  return { id: user.id, role, name };
}

/** 鍵を持たせる */
export async function giveKey(db: Db, roomId: number, userId: number) {
  await db.execute(
    sql`UPDATE keys SET user_id = ${userId} WHERE id = (SELECT id FROM keys WHERE room_id = ${roomId} AND user_id IS NULL ORDER BY id LIMIT 1)`,
  );
}

/** JST の日時を Date にする（例: jst("2026-12-14 10:00")） */
export function jst(value: string) {
  return new Date(`${value.replace(" ", "T")}:00+09:00`);
}

export async function activeVisits(db: Db) {
  return db
    .execute<{ room_id: number; user_id: number }>(
      sql`SELECT room_id, user_id FROM room_visits WHERE exited_at IS NULL ORDER BY room_id, user_id`,
    )
    .then((r) =>
      r.rows.map((row) => ({ roomId: Number(row.room_id), userId: Number(row.user_id) })),
    );
}

export async function openRoomIds(db: Db) {
  return db
    .execute<{ room_id: number }>(
      sql`SELECT room_id FROM room_sessions WHERE closed_at IS NULL ORDER BY room_id`,
    )
    .then((r) => r.rows.map((row) => Number(row.room_id)));
}
