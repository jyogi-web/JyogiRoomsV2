// ローカル開発用のサンプルデータを投入する（pnpm db:seed）
// 実在の部員情報は使わないこと。ローカルDB以外では実行できない。
import { sql } from "drizzle-orm";
import { createPool, schema } from "../src/db/client.ts";
import { gameNameKey } from "../src/domain/games.ts";
import { jstDateString } from "../src/lib/time.ts";
import { assertLocalDatabase, databaseUrl } from "./_shared.ts";

const url = databaseUrl();
assertLocalDatabase(url, "db:seed");
const { db, pool } = createPool(url);

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const now = new Date();

/** 再現性のある疑似乱数（実行するたびに同じ履歴を作る） */
let seed = 42;
function random() {
  seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
  return seed / 2_147_483_648;
}

/** JST の「n日前の h:m」を UTC の Date で返す */
function jstDaysAgo(days: number, hour: number, minute = 0) {
  const jstNow = new Date(now.getTime() + 9 * HOUR);
  const base = Date.UTC(jstNow.getUTCFullYear(), jstNow.getUTCMonth(), jstNow.getUTCDate());
  return new Date(base - days * DAY + hour * HOUR + minute * MINUTE - 9 * HOUR);
}

try {
  const existing = await db.select({ count: sql<number>`count(*)::int` }).from(schema.users);
  if (existing[0].count > 0) {
    console.info("すでにデータがあるため投入をスキップしました（作り直す場合は pnpm db:reset）。");
    process.exit(0);
  }

  // ロール・部室・鍵（本番と同じマスターデータ）
  const roleRows = await db
    .insert(schema.roles)
    .values(["admin", "manager", "member", "observer"].map((name) => ({ name })))
    .returning();
  const roleId = (name: string) => roleRows.find((r) => r.name === name)!.id;

  const roomRows = await db
    .insert(schema.rooms)
    .values([
      { name: "第１部室", roomNumber: "322" },
      { name: "第２部室", roomNumber: "321" },
      { name: "第３部室", roomNumber: "224" },
    ])
    .returning();
  for (const room of roomRows) {
    await db.insert(schema.roomStatuses).values({ roomId: room.id });
    await db.insert(schema.keys).values(Array.from({ length: 5 }, () => ({ roomId: room.id })));
  }
  const [room1, room2, room3] = roomRows as [
    (typeof roomRows)[0],
    (typeof roomRows)[0],
    (typeof roomRows)[0],
  ];

  // 開発用ユーザー（discord_id は架空の値）
  const userSpecs = [
    { name: "開発 太郎", username: "dev_taro", role: "admin" },
    { name: "管理 花子", username: "manager_hanako", role: "manager" },
    { name: "部員 一郎", username: "member_ichiro", role: "member" },
    { name: "部員 二郎", username: "member_jiro", role: "member" },
    { name: "見守 三郎", username: "observer_saburo", role: "observer" },
    { name: "部員 四郎", username: "member_shiro", role: "member" },
    { name: "新入 五郎", username: "newbie_goro", role: "member" },
  ];
  const userRows = await db
    .insert(schema.users)
    .values(
      userSpecs.map((u, i) => ({
        discordId: `9000000000000000${String(i + 1).padStart(2, "0")}`,
        username: u.username,
        displayName: u.name,
        roleId: roleId(u.role),
        guildRoles: [],
        lastSyncedAt: now,
      })),
    )
    .returning();
  const user = (username: string) => userRows.find((u) => u.username === username)!;

  // 学生証（新入 五郎は未登録）
  await db.insert(schema.nfcCards).values(
    userRows
      .filter((u) => u.username !== "newbie_goro")
      .map((u, i) => ({
        userId: u.id,
        cardUid: `DEV${String(i + 1).padStart(8, "0")}`,
        studentId: `s99a${String(i + 1).padStart(3, "0")}`,
        studentName: `テスト${i + 1}`,
      })),
  );

  // 鍵の所持者
  const assignKey = async (roomId: number, userId: number) => {
    const [key] = await db
      .execute<{ id: number }>(
        sql`SELECT id FROM keys WHERE room_id = ${roomId} AND user_id IS NULL ORDER BY id LIMIT 1`,
      )
      .then((r) => r.rows);
    await db.execute(
      sql`UPDATE keys SET user_id = ${userId}, updated_at = ${now} WHERE id = ${key.id}`,
    );
  };
  await assignKey(room1.id, user("member_ichiro").id);
  await assignKey(room1.id, user("dev_taro").id);
  await assignKey(room2.id, user("manager_hanako").id);
  await assignKey(room3.id, user("member_jiro").id);

  await db.insert(schema.keyTransferLogs).values({
    roomId: room3.id,
    fromUserId: user("member_shiro").id,
    toUserId: user("member_jiro").id,
    createdAt: jstDaysAgo(10, 18),
    updatedAt: jstDaysAgo(10, 18),
  });

  // 過去60日分の入退室履歴（統計・ヒートマップ確認用）
  const regulars = userRows.filter((u) => u.username !== "newbie_goro");
  const visits: Array<typeof schema.roomVisits.$inferInsert> = [];
  const sessions: Array<typeof schema.roomSessions.$inferInsert> = [];
  for (let day = 60; day >= 1; day--) {
    for (const room of roomRows) {
      if (random() < 0.35) {
        continue;
      }
      const openHour = 10 + Math.floor(random() * 6);
      const openedAt = jstDaysAgo(day, openHour, Math.floor(random() * 60));
      let closedAt = openedAt;
      const members = regulars.filter(() => random() < 0.3);
      for (const [i, member] of members.entries()) {
        const enteredAt = new Date(openedAt.getTime() + i * 7 * MINUTE);
        const exitedAt = new Date(enteredAt.getTime() + (30 + Math.floor(random() * 240)) * MINUTE);
        if (exitedAt > closedAt) {
          closedAt = exitedAt;
        }
        visits.push({ roomId: room.id, userId: member.id, enteredAt, exitedAt, source: "nfc" });
      }
      if (members.length > 0) {
        sessions.push({
          roomId: room.id,
          openedById: members[0].id,
          openedAt,
          closedAt,
          closedById: members.at(-1)!.id,
        });
      }
    }
  }
  // 日付をまたぐ滞在
  visits.push({
    roomId: room2.id,
    userId: user("member_shiro").id,
    enteredAt: jstDaysAgo(3, 22),
    exitedAt: jstDaysAgo(2, 1, 30),
    source: "web",
  });
  // 同日に複数の部室を利用（全部室の訪問日数は1日として数える）
  visits.push({
    roomId: room1.id,
    userId: user("member_ichiro").id,
    enteredAt: jstDaysAgo(0, 9),
    exitedAt: jstDaysAgo(0, 9, 40),
    source: "nfc",
  });
  await db.insert(schema.roomVisits).values(visits);
  await db.insert(schema.roomSessions).values(sessions);

  // 現在の状況: 第１部室に2人在室、第３部室は在室者なしで手動開室、第２部室は閉室
  const openedAt = new Date(now.getTime() - 2 * HOUR);
  await db.insert(schema.roomSessions).values([
    { roomId: room1.id, openedById: user("member_ichiro").id, openedAt },
    {
      roomId: room3.id,
      openedById: user("member_jiro").id,
      openedAt: new Date(now.getTime() - 30 * MINUTE),
    },
  ]);
  await db.insert(schema.roomVisits).values([
    { roomId: room1.id, userId: user("member_ichiro").id, enteredAt: openedAt, source: "nfc" },
    {
      roomId: room1.id,
      userId: user("observer_saburo").id,
      enteredAt: new Date(now.getTime() - HOUR),
      source: "nfc",
    },
  ]);

  // 予約（第三部室）
  await db.insert(schema.reservations).values([
    {
      userId: user("member_jiro").id,
      startAt: jstDaysAgo(-1, 13),
      endAt: jstDaysAgo(-1, 15),
      purpose: "ゼミ準備",
    },
    {
      userId: user("manager_hanako").id,
      startAt: jstDaysAgo(-1, 15),
      endAt: jstDaysAgo(-1, 17),
      purpose: "幹部会議",
    },
    {
      userId: user("member_shiro").id,
      startAt: jstDaysAgo(-7, 18),
      endAt: jstDaysAgo(-7, 20),
      purpose: "勉強会",
    },
    {
      userId: user("member_ichiro").id,
      startAt: jstDaysAgo(5, 13),
      endAt: jstDaysAgo(5, 14),
      purpose: "過去の予約",
    },
  ]);

  // 第２部室のゲーム（プレイ中のゲームはない。`pnpm touch 2 DEV00000003` で入室すると始められる）
  const gameRows = await db
    .insert(schema.games)
    .values(
      ["スマブラSP", "マリオカート8", "桃太郎電鉄"].map((name) => ({
        name,
        nameKey: gameNameKey(name),
        createdById: user("member_ichiro").id,
      })),
    )
    .returning();
  const [gameSession] = await db
    .insert(schema.gameSessions)
    .values({
      roomId: room2.id,
      gameId: gameRows[0].id,
      startedById: user("member_ichiro").id,
      startedAt: jstDaysAgo(1, 16),
      lastActivityAt: jstDaysAgo(1, 16, 10),
      endedAt: jstDaysAgo(1, 17, 30),
      endedById: user("member_ichiro").id,
    })
    .returning();
  await db.insert(schema.gameParticipants).values(
    ["member_ichiro", "member_jiro"].map((username, i) => ({
      sessionId: gameSession.id,
      userId: user(username).id,
      joinedAt: jstDaysAgo(1, 16, i * 10),
      leftAt: jstDaysAgo(1, 17, 30),
    })),
  );

  // 来室予定（今日と明日）
  await db.insert(schema.visitPlans).values([
    {
      userId: user("member_ichiro").id,
      roomId: room2.id,
      date: jstDateString(jstDaysAgo(0, 0)),
      slots: [2, 4],
      openEnded: true,
    },
    {
      userId: user("member_jiro").id,
      roomId: room2.id,
      date: jstDateString(jstDaysAgo(-1, 0)),
      slots: [5, 6],
      openEnded: false,
    },
  ]);

  await db.insert(schema.appUpdates).values([
    {
      title: "JyogiRooms V2 を公開しました",
      description: "システムを作り直しました。",
      releasedOn: "2026-12-20",
    },
    {
      title: "部室状況の表示を改善",
      description: "在室者の一覧を見やすくしました。",
      releasedOn: "2026-11-01",
    },
  ]);
  await db.insert(schema.settings).values({ statsEnabled: true });
  await db.insert(schema.scheduledAnnouncements).values({
    message:
      "🔒 **施錠のお知らせ**\n\n部室の施錠時間です!\n鍵持ちの部員は各部室が施錠されているか確認をお願いします。",
    hour: 20,
    minute: 0,
    enabled: true,
  });

  console.info(
    `サンプルデータを投入しました（ユーザー ${userRows.length} 人、入退室 ${visits.length + 2} 件）。`,
  );
} finally {
  await pool.end();
}
