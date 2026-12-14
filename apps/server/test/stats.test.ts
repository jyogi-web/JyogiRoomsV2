import { describe, expect, test } from "vite-plus/test";
import type { Db } from "../src/db/client.ts";
import { schema } from "../src/db/client.ts";
import { getMyStats, getRanking, getUserRank, periodStart } from "../src/domain/stats.ts";
import { createUser, jst, setupTestDb } from "./helpers.ts";

const db = setupTestDb();
const now = jst("2026-12-14 18:00");

async function visit(userId: number, roomId: number, from: string, to: string | null) {
  await db.insert(schema.roomVisits).values({
    userId,
    roomId,
    enteredAt: jst(from),
    exitedAt: to ? jst(to) : null,
    source: "nfc",
  });
}

describe("期間の開始時刻（旧システムと同じ）", () => {
  test.each([
    ["today", "2026-12-14 00:00"],
    ["week", "2026-12-07 00:00"],
    ["month", "2026-11-14 00:00"],
    ["half_year", "2026-06-14 00:00"],
    ["year", "2025-12-14 00:00"],
  ] as const)("%s", (period, expected) => {
    expect(periodStart(period, now)).toEqual(jst(expected));
  });

  test("月末からの1か月前は前月の末日になる", () => {
    expect(periodStart("month", jst("2026-03-31 12:00"))).toEqual(jst("2026-02-28 00:00"));
  });

  test("JST の日付で判定する（UTC では前日の時刻）", () => {
    expect(periodStart("today", jst("2026-12-14 08:00"))).toEqual(jst("2026-12-14 00:00"));
  });
});

describe("個人の利用統計", () => {
  test("同じ日に複数の部室を利用しても、全部室の訪問日数は1日", async () => {
    const user = await createUser(db);
    await visit(user.id, 1, "2026-12-14 10:00", "2026-12-14 11:00");
    await visit(user.id, 2, "2026-12-14 12:00", "2026-12-14 12:30");
    await visit(user.id, 2, "2026-12-13 12:00", "2026-12-13 13:00");

    const stats = await getMyStats(db, { userId: user.id, period: "all", now });
    expect(stats.totalVisitDays).toBe(2);
    expect(stats.totalSeconds).toBe(2.5 * 3600);
    expect(stats.perRoom.map((r) => [r.room.id, r.visitDays, r.totalSeconds])).toEqual([
      [1, 1, 3600],
      [2, 2, 1.5 * 3600],
      [3, 0, 0],
    ]);
  });

  test("在室中の滞在時間は集計時刻までを対象にし、日付をまたぐ滞在は入室日に計上する", async () => {
    const user = await createUser(db);
    await visit(user.id, 1, "2026-12-12 23:00", "2026-12-13 01:00");
    await visit(user.id, 1, "2026-12-14 17:00", null);

    const stats = await getMyStats(db, { userId: user.id, period: "all", now });
    expect(stats.totalSeconds).toBe(3 * 3600);
    expect(stats.totalVisitDays).toBe(2);
    const day = (date: string) => stats.heatmap.days.find((d) => d.date === date)!;
    expect(day("2026-12-12").seconds).toBe(2 * 3600);
    expect(day("2026-12-13").seconds).toBe(0);
    expect(day("2026-12-14")).toMatchObject({ seconds: 3600, inPeriod: true });
  });

  test("集計期間は入室時刻を基準にする", async () => {
    const user = await createUser(db);
    await visit(user.id, 1, "2026-12-06 23:00", "2026-12-07 02:00");
    await visit(user.id, 1, "2026-12-07 00:00", "2026-12-07 01:00");
    const stats = await getMyStats(db, { userId: user.id, period: "week", now });
    expect(stats.totalSeconds).toBe(3600);
    expect(stats.totalVisitDays).toBe(1);
  });

  test("同じ履歴と基準時刻からは同じ結果になる", async () => {
    const user = await createUser(db);
    await visit(user.id, 1, "2026-12-14 17:00", null);
    const a = await getMyStats(db, { userId: user.id, period: "month", now });
    const b = await getMyStats(db, { userId: user.id, period: "month", now });
    expect(a).toEqual(b);
  });

  test("ヒートマップは日曜始まりの週単位で表示し、濃さは期間内の最大値を基準にする", async () => {
    const user = await createUser(db);
    await visit(user.id, 1, "2026-12-10 10:00", "2026-12-10 14:00");
    await visit(user.id, 2, "2026-12-11 10:00", "2026-12-11 11:00");
    const { heatmap } = await getMyStats(db, { userId: user.id, period: "week", now });
    // 2026-12-14 は月曜日。期間は 12/8〜12/14、表示は 12/6（日）〜12/19（土）
    expect(heatmap.startDate).toBe("2026-12-06");
    expect(heatmap.endDate).toBe("2026-12-19");
    const day = (date: string) => heatmap.days.find((d) => d.date === date)!;
    expect(day("2026-12-07").inPeriod).toBe(false);
    expect(day("2026-12-10")).toMatchObject({
      level: 4,
      rooms: [{ roomName: "第１部室", seconds: 4 * 3600 }],
    });
    expect(day("2026-12-11").level).toBe(1);
  });
});

describe("ランキング", () => {
  async function setupRanking(database: Db) {
    const a = await createUser(database, { name: "A" });
    const b = await createUser(database, { name: "B" });
    const c = await createUser(database, { name: "C" });
    await visit(a.id, 1, "2026-12-12 10:00", "2026-12-12 12:00");
    await visit(a.id, 1, "2026-12-13 10:00", "2026-12-13 11:00");
    await visit(b.id, 2, "2026-12-12 10:00", "2026-12-12 13:00");
    await visit(b.id, 3, "2026-12-13 10:00", "2026-12-13 10:30");
    await visit(c.id, 1, "2026-11-01 10:00", "2026-11-01 20:00");
    return { a, b, c };
  }

  test("訪問日数が同じ場合は同順位になる", async () => {
    const { a, b, c } = await setupRanking(db);
    const ranking = await getRanking(db, { type: "visits", period: "all", now });
    expect(ranking.map((r) => [r.user.id, r.rank, r.value])).toEqual([
      [a.id, 1, 2],
      [b.id, 1, 2],
      [c.id, 3, 1],
    ]);
  });

  test("期間と部室で絞り込める", async () => {
    const { a, b } = await setupRanking(db);
    const week = await getRanking(db, { type: "duration", period: "week", now });
    expect(week.map((r) => [r.user.id, r.value])).toEqual([
      [b.id, 3.5 * 3600],
      [a.id, 3 * 3600],
    ]);
    const room1 = await getRanking(db, { type: "visits", period: "week", roomId: 1, now });
    expect(room1.map((r) => r.user.id)).toEqual([a.id]);
  });

  test("自分の順位を取得できる", async () => {
    const { c } = await setupRanking(db);
    const rank = await getUserRank(db, { userId: c.id, now });
    expect(rank.visits).toEqual({ position: 3, totalUsers: 3 });
    expect(rank.duration).toEqual({ position: 1, totalUsers: 3 });
    const none = await createUser(db);
    expect((await getUserRank(db, { userId: none.id, now })).visits.position).toBeNull();
  });
});
