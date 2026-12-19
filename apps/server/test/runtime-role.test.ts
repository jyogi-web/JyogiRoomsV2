// 本番の実行用ロール（scripts/sql/runtime-role.sql）の権限の過不足を確認する
// - 必要な権限: このロールで、アプリの主要な処理をすべて実行できること
// - 不要な権限: 過去の記録の書き換え・削除など、アプリが行わない操作は拒否されること
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { PoolClient } from "pg";
import { afterAll, beforeAll, describe, expect, test } from "vite-plus/test";
import {
  createSession,
  findSessionUser,
  revokeAllSessionsOf,
  revokeSession,
} from "../src/auth/session.ts";
import { createPool } from "../src/db/client.ts";
import type { Db } from "../src/db/client.ts";
import * as admin from "../src/domain/admin.ts";
import * as cards from "../src/domain/cards.ts";
import * as games from "../src/domain/games.ts";
import * as keys from "../src/domain/keys.ts";
import * as reservations from "../src/domain/reservations.ts";
import * as rooms from "../src/domain/rooms.ts";
import * as visitPlans from "../src/domain/visit-plans.ts";
import * as stats from "../src/domain/stats.ts";
import {
  findUserByDiscordId,
  listUserSummaries,
  updateGuildMembership,
  upsertDiscordUser,
} from "../src/domain/users.ts";
import { pgErrorCode } from "../src/lib/errors.ts";
import { TEST_DATABASE_URL, createUser, giveKey, jst, setupTestDb } from "./helpers.ts";

const db = setupTestDb();
let app: { db: Db; pool: { end(): Promise<void>; query(sql: string): Promise<unknown> } };

// psql のメタコマンド（\set など）を除いて、pg から1回のクエリとして実行する
const roleScript = readFileSync(
  fileURLToPath(new URL("../scripts/sql/runtime-role.sql", import.meta.url)),
  "utf8",
).replace(/^\\.*$/gm, "");

/** 管理者（テスト DB の接続ユーザー）として SQL を実行する */
async function asAdmin<T>(run: (client: PoolClient) => Promise<T>) {
  const { pool } = createPool(TEST_DATABASE_URL);
  const client = await pool.connect();
  try {
    return await run(client);
  } finally {
    client.release();
    await pool.end();
  }
}

beforeAll(async () => {
  await asAdmin(async (client) => {
    // 本番と同じく、ロールはログインできない状態で作成してから権限を付与する
    const { rowCount } = await client.query(
      "SELECT 1 FROM pg_roles WHERE rolname = 'jyogi_rooms_app'",
    );
    if (!rowCount) {
      await client.query("CREATE ROLE jyogi_rooms_app NOLOGIN");
    }
    await client.query(roleScript);
    await client.query("ALTER ROLE jyogi_rooms_app LOGIN PASSWORD 'runtime-role-test'");
  });
  const url = new URL(TEST_DATABASE_URL);
  url.username = "jyogi_rooms_app";
  url.password = "runtime-role-test";
  app = createPool(url.toString());
});

afterAll(async () => {
  await app.pool.end();
});

const now = jst("2026-12-14 10:00");
const at = (minutes: number) => new Date(now.getTime() + minutes * 60_000);

describe("実行用ロールでアプリの処理を実行できる", () => {
  test("ログイン・セッション", async () => {
    const userId = await upsertDiscordUser(
      app.db,
      {
        discordId: "123",
        username: "u",
        globalName: "ユー",
        avatarHash: null,
        guildNickname: null,
        guildRoles: [],
      },
      { adminDiscordIds: ["123"], now },
    );
    await upsertDiscordUser(
      app.db,
      {
        discordId: "123",
        username: "u2",
        globalName: null,
        avatarHash: "abc",
        guildNickname: "nick",
        guildRoles: ["1"],
      },
      { adminDiscordIds: [], now },
    );
    await updateGuildMembership(app.db, userId, { guildNickname: null, guildRoles: [], now });
    expect(await findUserByDiscordId(app.db, "123")).toMatchObject({ id: userId, role: "admin" });

    const token = await createSession(app.db, userId, now);
    // 有効期限の延長（更新）も行う
    const found = await findSessionUser(app.db, token, at(60 * 48));
    expect(found).toMatchObject({ renewed: true, user: { id: userId } });
    await revokeSession(app.db, found!.user.sessionId, at(60 * 48));
    await revokeAllSessionsOf(app.db, userId, at(60 * 48));
    await listUserSummaries(app.db);
  });

  test("入退室・開閉室・リーダーのタッチ（再送の判定を含む）", async () => {
    const member = await createUser(db, { cardUid: "CARD" });
    const holder = await createUser(db);
    await giveKey(db, 2, holder.id);

    await cards.handleTouch(app.db, { roomId: 1, cardUid: "CARD", now, requestKey: "k1" });
    await cards.handleTouch(app.db, { roomId: 1, cardUid: "CARD", now, requestKey: "k1" });
    await cards.handleTouch(app.db, { roomId: 3, cardUid: "CARD", now: at(10) });
    await rooms.exitRoom(app.db, { roomId: 3, userId: member.id, actor: member, now: at(20) });
    await rooms.enterRoom(app.db, { roomId: 2, userId: member.id, source: "web", now: at(30) });
    await rooms.closeRoom(app.db, { roomId: 2, actor: holder, now: at(40) });
    await rooms.openRoom(app.db, { roomId: 2, actor: holder, now: at(50) });
    await rooms.getRoomStatuses(app.db);
    await rooms.getVisitLogs(app.db, {
      dayStart: jst("2026-12-14 00:00"),
      dayEnd: jst("2026-12-15 00:00"),
    });
  });

  test("学生証の登録・解除", async () => {
    const user = await createUser(db);
    const request = await cards.startRegistration(app.db, {
      userId: user.id,
      roomId: 1,
      studentId: "s24a001",
      now,
    });
    await cards.handleTouch(app.db, {
      roomId: 1,
      cardUid: "OTHER",
      studentId: "s24a999",
      now: at(1),
    });
    await cards.handleTouch(app.db, {
      roomId: 1,
      cardUid: "MINE",
      studentId: "s24a001",
      studentName: "テスト",
      now: at(1),
    });
    await cards.getRegistration(app.db, { id: request.id, userId: user.id, now: at(1) });
    await cards.confirmRegistration(app.db, { id: request.id, userId: user.id, now: at(1) });
    await cards.listCards(app.db);
    await cards.deleteCardOf(app.db, user.id);
    const second = await cards.startRegistration(app.db, {
      userId: user.id,
      roomId: 1,
      studentId: "s24a001",
      now,
    });
    await cards.cancelRegistration(app.db, { id: second.id, userId: user.id });
  });

  test("鍵の譲渡・割り当て・解除", async () => {
    const holder = await createUser(db);
    const other = await createUser(db);
    const manager = await createUser(db, { role: "manager" });
    await giveKey(db, 1, holder.id);
    await keys.transferKey(app.db, {
      roomId: 1,
      fromUserId: holder.id,
      toUserId: other.id,
      actor: holder,
      now,
    });
    await keys.assignKey(app.db, { roomId: 2, toUserId: holder.id, actor: manager, now });
    await keys.unassignKey(app.db, { roomId: 2, userId: holder.id, actor: manager, now });
    await keys.listKeys(app.db);
    await keys.listKeyTransferLogs(app.db);
    await keys.keyHoldersOf(app.db, 3);
  });

  test("予約", async () => {
    const user = await createUser(db);
    const input = { date: "2026-12-15", startTime: "13:00", endTime: "14:00", purpose: "テスト" };
    const created = await reservations.createReservation(app.db, {
      userId: user.id,
      input,
      notifyKeyHolders: true,
      now,
    });
    await reservations.updateReservation(app.db, {
      id: created.reservation.id,
      input: { ...input, endTime: "15:00" },
      actor: user,
      now,
    });
    await reservations.listReservations(app.db, {
      from: jst("2026-12-01 00:00"),
      to: jst("2027-01-01 00:00"),
    });
    await reservations.deleteReservation(app.db, { id: created.reservation.id, actor: user });
  });

  test("ゲーム状況（退室・閉室との連動を含む）", async () => {
    const [a, b] = [await createUser(db), await createUser(db)];
    const adminUser = await createUser(db, { role: "admin" });
    for (const user of [a, b]) {
      await rooms.enterRoom(app.db, { roomId: 2, userId: user.id, source: "web", now });
    }
    const game = await games.createGame(app.db, { name: "ゲーム1", actor: a, now });
    const other = await games.createGame(app.db, { name: "ゲーム2", actor: a, now });
    await expect(games.createGame(app.db, { name: "ゲーム1", actor: a, now })).rejects.toThrow(
      "既に登録",
    );
    await games.setGameHidden(app.db, { gameId: game.id, hidden: true, actor: adminUser, now });
    await games.setGameHidden(app.db, { gameId: game.id, hidden: false, actor: adminUser, now });
    await games.listGames(app.db, { now });

    const { sessionId } = await games.startGame(app.db, { gameId: game.id, actor: a, now });
    await games.joinGame(app.db, { sessionId, actor: b, now });
    await games.confirmPlaying(app.db, { sessionId, actor: a, now });
    await games.updateSessionDetails(app.db, {
      sessionId,
      note: "メモ",
      recruiting: true,
      actor: a,
      now,
    });
    await games.leaveGame(app.db, { actor: b, now });
    const changed = await games.changeGame(app.db, {
      sessionId,
      gameId: other.id,
      actor: a,
      now,
    });
    await games.getGameStatus(app.db, now);
    await games.endGame(app.db, { sessionId: changed.sessionId, actor: a, now });
    await games.startGame(app.db, { gameId: game.id, actor: a, now });
    await rooms.exitRoom(app.db, { roomId: 2, userId: a.id, actor: a, now });
    await games.startGame(app.db, { gameId: game.id, actor: b, now });
    await rooms.closeRoom(app.db, { roomId: 2, actor: adminUser, now });
    expect(await games.listGameHistory(app.db, { limit: 10 })).toHaveLength(4);
  });

  test("来室予定", async () => {
    const user = await createUser(db);
    const time = { slots: [2, 4], openEnded: true };
    const id = await visitPlans.createVisitPlan(app.db, {
      date: "2026-12-15",
      roomId: 2,
      time,
      actor: user,
      now,
    });
    await visitPlans.updateVisitPlan(app.db, { id, time, actor: user, now });
    await visitPlans.listVisitPlans(app.db, { from: "2026-12-14", to: "2026-12-21" });
    await visitPlans.deleteVisitPlan(app.db, { id, actor: user });
  });

  test("統計・管理機能", async () => {
    const adminUser = await createUser(db, { role: "admin" });
    const target = await createUser(db);
    await stats.isStatsEnabled(app.db);
    await stats.getMyStats(app.db, { userId: target.id, period: "all", now });
    await stats.getRanking(app.db, { type: "duration", period: "month", now });
    await stats.getUserRank(app.db, { userId: target.id, now });

    await admin.listRolesWithCounts(app.db);
    await admin.listUsersForAdmin(app.db);
    await admin.getUserDetailForAdmin(app.db, target.id, now);
    await admin.changeUserRole(app.db, { userId: target.id, role: "observer", actor: adminUser });
    await admin.revokeUserSessions(app.db, { userId: target.id, actor: adminUser, now });
    await admin.updateSettings(app.db, { statsEnabled: false, actor: adminUser, now });
    await admin.updateSettings(app.db, { statsEnabled: true, actor: adminUser, now });
    await admin.updateAnnouncement(app.db, {
      value: { enabled: true, hour: 20, minute: 0, message: "施錠" },
      actor: adminUser,
      now,
    });
    await admin.updateAnnouncement(app.db, {
      value: { enabled: false, hour: 21, minute: 30, message: "施錠" },
      actor: adminUser,
      now,
    });
    await admin.getAnnouncement(app.db);
    const value = { title: "t", description: "d", releasedOn: "2026-12-20" };
    const id = await admin.createAppUpdate(app.db, { value, actor: adminUser, now });
    await admin.updateAppUpdate(app.db, { id, value, actor: adminUser, now });
    await admin.listAppUpdates(app.db);
    await admin.deleteAppUpdate(app.db, { id, actor: adminUser });
  });
});

describe("実行用ロールではアプリが行わない操作は拒否される", () => {
  async function expectDenied(statement: string) {
    const error = await app.pool.query(statement).then(
      () => null,
      (e: unknown) => e,
    );
    // 42501: insufficient_privilege
    expect(pgErrorCode(error), statement).toBe("42501");
  }

  test.each([
    "DELETE FROM room_visits",
    "UPDATE room_visits SET entered_at = entered_at",
    "UPDATE room_visits SET user_id = user_id",
    "DELETE FROM room_sessions",
    "UPDATE room_sessions SET opened_at = opened_at",
    "UPDATE nfc_cards SET user_id = user_id",
    "UPDATE users SET discord_id = discord_id",
    "UPDATE users SET jyogi_user_id = jyogi_user_id",
    "DELETE FROM users",
    "DELETE FROM key_transfer_logs",
    "UPDATE visit_plans SET user_id = user_id",
    "DELETE FROM games",
    "UPDATE games SET name = name",
    "DELETE FROM game_sessions",
    "UPDATE game_sessions SET started_at = started_at",
    "DELETE FROM game_participants",
    "UPDATE game_participants SET user_id = user_id",
    "INSERT INTO keys (room_id, created_at, updated_at) VALUES (1, now(), now())",
    "DELETE FROM keys",
    "UPDATE rooms SET name = name",
    "SELECT * FROM access_tokens",
    "SELECT * FROM room_statuses",
    "TRUNCATE users",
    "DROP TABLE reservations",
    "CREATE TABLE should_not_exist (id int)",
  ])("%s", async (statement) => {
    await expectDenied(statement);
  });
});

describe("権限を付与する SQL", () => {
  test("ロールがほかのロールに所属している場合は、何も変更せずに中断する", async () => {
    // Neon の管理画面で作成したロール（neon_superuser に所属）に誤って適用する場合を想定する
    await asAdmin(async (client) => {
      await client.query("GRANT pg_read_all_data TO jyogi_rooms_app");
      await client.query("GRANT SELECT ON room_statuses TO jyogi_rooms_app");
      try {
        await expect(client.query(roleScript)).rejects.toThrow("ほかのロールに所属");
        await client.query("ROLLBACK");
        // 付け直しの前に行う権限の取り消しも実行されていない
        const { rows } = await client.query<{ granted: boolean }>(
          `SELECT EXISTS (
             SELECT 1 FROM pg_class, aclexplode(relacl) AS acl
             WHERE oid = 'room_statuses'::regclass AND acl.grantee = 'jyogi_rooms_app'::regrole
           ) AS granted`,
        );
        expect(rows[0]?.granted).toBe(true);
      } finally {
        await client.query("ROLLBACK");
        await client.query("REVOKE pg_read_all_data FROM jyogi_rooms_app");
        await client.query("REVOKE SELECT ON room_statuses FROM jyogi_rooms_app");
      }
    });
  });
});
