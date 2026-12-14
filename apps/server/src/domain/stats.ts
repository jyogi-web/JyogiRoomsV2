// 利用統計・ランキング
//
// 集計ルール（旧システムと同じ結果になるように実装している）
// - 訪問日数: 入室日（JST）の重複を除いた日数。同じ日に複数回・複数部室に入室しても1日
// - 滞在時間: 退室時刻 − 入室時刻（在室中は集計時刻まで）。日付をまたぐ滞在は入室日に計上する
// - 期間: 入室時刻が「期間の開始（JST 0:00）〜 集計時刻」に含まれる記録を対象にする
// 集計時刻（now）は引数で受け取るため、同じ履歴と基準時刻からは常に同じ結果になる。
import { and, eq, gte, lte, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { roomVisits, settings } from "../db/schema.ts";
import {
  DAY_MS,
  addJstMonths,
  fromJst,
  jstDateString,
  parseJstDate,
  startOfJstDay,
  toJstParts,
} from "../lib/time.ts";
import { listRooms } from "./rooms.ts";
import type { UserSummary } from "./users.ts";
import { getUserSummariesByIds } from "./users.ts";

export const PERIODS = ["today", "week", "month", "half_year", "year", "all"] as const;
export type Period = (typeof PERIODS)[number];
export type RankingType = "visits" | "duration";

export const PERIOD_LABELS: Record<Period, string> = {
  today: "今日",
  week: "週間",
  month: "月間",
  half_year: "半年間",
  year: "年間",
  all: "全期間",
};

/** 期間の開始時刻（all は null）。旧システムの `1.week.ago.beginning_of_day` などと同じ */
export function periodStart(period: Period, now: Date): Date | null {
  switch (period) {
    case "today":
      return startOfJstDay(now);
    case "week":
      return startOfJstDay(new Date(now.getTime() - 7 * DAY_MS));
    case "month":
      return startOfJstDay(addJstMonths(now, -1));
    case "half_year":
      return startOfJstDay(addJstMonths(now, -6));
    case "year":
      return startOfJstDay(addJstMonths(now, -12));
    case "all":
      return null;
  }
}

/** 統計機能が有効か（管理画面で切り替えられる） */
export async function isStatsEnabled(db: Db) {
  const [row] = await db.select({ statsEnabled: settings.statsEnabled }).from(settings).limit(1);
  return row?.statsEnabled ?? true;
}

const jstDateOfEntry = sql`DATE(${roomVisits.enteredAt} AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Tokyo')`;
const visitDaysExpr = sql<number>`COUNT(DISTINCT ${jstDateOfEntry})::int`;
/** 滞在秒数の合計。在室中の記録は集計時刻（now）までとして計算する */
const durationExpr = (now: Date) =>
  sql<string>`COALESCE(SUM(EXTRACT(EPOCH FROM (COALESCE(${roomVisits.exitedAt}, ${now}::timestamp) - ${roomVisits.enteredAt}))), 0)`;

function scopeConditions(args: {
  period: Period;
  now: Date;
  roomId?: number | null;
  userId?: number;
}) {
  const conditions: Array<SQL> = [];
  const start = periodStart(args.period, args.now);
  if (start) {
    conditions.push(gte(roomVisits.enteredAt, start), lte(roomVisits.enteredAt, args.now));
  }
  if (args.roomId) {
    conditions.push(eq(roomVisits.roomId, args.roomId));
  }
  if (args.userId) {
    conditions.push(eq(roomVisits.userId, args.userId));
  }
  return conditions.length > 0 ? and(...conditions) : undefined;
}

/** 旧システムと同じく小数点以下を切り捨てる */
const toSeconds = (value: string | number | null) => Math.trunc(Number(value ?? 0));

export interface RankingEntry {
  rank: number;
  user: UserSummary;
  /** visits: 訪問日数 / duration: 滞在秒数 */
  value: number;
}

/** 同じ値は同順位にする（例: 1, 2, 2, 4） */
function assignRanks<T extends { value: number }>(rows: Array<T>) {
  let rank = 0;
  let prev: number | undefined;
  return rows.map((row, i) => {
    if (row.value !== prev) {
      rank = i + 1;
    }
    prev = row.value;
    return { ...row, rank };
  });
}

async function rankedValues(
  db: Db,
  args: { type: RankingType; period: Period; roomId?: number | null; now: Date },
) {
  const valueExpr = args.type === "visits" ? visitDaysExpr : durationExpr(args.now);
  const rows = await db
    .select({ userId: roomVisits.userId, value: valueExpr })
    .from(roomVisits)
    .where(scopeConditions(args))
    .groupBy(roomVisits.userId);
  return assignRanks(
    rows
      .map((r) => ({
        userId: r.userId,
        value: args.type === "visits" ? Number(r.value) : toSeconds(r.value),
      }))
      .sort((a, b) => b.value - a.value || a.userId - b.userId),
  );
}

export async function getRanking(
  db: Db,
  args: { type: RankingType; period: Period; roomId?: number | null; now: Date; limit?: number },
): Promise<Array<RankingEntry>> {
  const ranked = await rankedValues(db, args);
  const top = args.limit ? ranked.slice(0, args.limit) : ranked;
  const usersById = await getUserSummariesByIds(
    db,
    top.map((r) => r.userId),
  );
  return top.flatMap((r) => {
    const user = usersById.get(r.userId);
    return user ? [{ rank: r.rank, user, value: r.value }] : [];
  });
}

/** 指定ユーザーの順位（全期間）。記録がなければ position は null */
export async function getUserRank(
  db: Db,
  args: { userId: number; roomId?: number | null; now: Date },
) {
  const result = {} as Record<RankingType, { position: number | null; totalUsers: number }>;
  for (const type of ["visits", "duration"] as const) {
    const ranked = await rankedValues(db, {
      type,
      period: "all",
      roomId: args.roomId,
      now: args.now,
    });
    result[type] = {
      position: ranked.find((r) => r.userId === args.userId)?.rank ?? null,
      totalUsers: ranked.length,
    };
  }
  return result;
}

export interface HeatmapDay {
  date: string;
  seconds: number;
  /** 0〜4（色の濃さ） */
  level: number;
  inPeriod: boolean;
  rooms: Array<{ roomName: string; seconds: number }>;
}

/** 個人の利用統計（合計・部室別・ヒートマップ） */
export async function getMyStats(db: Db, args: { userId: number; period: Period; now: Date }) {
  const where = scopeConditions(args);
  const [totals] = await db
    .select({ visitDays: visitDaysExpr, seconds: durationExpr(args.now) })
    .from(roomVisits)
    .where(where);
  const byRoom = await db
    .select({
      roomId: roomVisits.roomId,
      visitDays: visitDaysExpr,
      seconds: durationExpr(args.now),
    })
    .from(roomVisits)
    .where(where)
    .groupBy(roomVisits.roomId);
  const roomList = await listRooms(db);

  return {
    period: args.period,
    totalVisitDays: totals?.visitDays ?? 0,
    totalSeconds: toSeconds(totals?.seconds ?? 0),
    perRoom: roomList.map((room) => {
      const row = byRoom.find((r) => r.roomId === room.id);
      return { room, visitDays: row?.visitDays ?? 0, totalSeconds: toSeconds(row?.seconds ?? 0) };
    }),
    heatmap: await buildHeatmap(db, {
      ...args,
      roomNames: new Map(roomList.map((r) => [r.id, r.name])),
    }),
  };
}

/** ヒートマップの表示開始日（旧システムと同じ） */
function heatmapStartDate(period: Period, today: string): string {
  const todayDate = parseJstDate(today)!;
  const weeksAgoSunday = (weeks: number) => {
    const d = new Date(todayDate.getTime() - weeks * 7 * DAY_MS);
    return jstDateString(new Date(d.getTime() - toJstParts(d).weekday * DAY_MS));
  };
  switch (period) {
    case "week":
      return jstDateString(new Date(todayDate.getTime() - 6 * DAY_MS));
    case "month":
      return jstDateString(addJstMonths(todayDate, -1));
    case "half_year":
      return weeksAgoSunday(26);
    default:
      return weeksAgoSunday(52);
  }
}

async function buildHeatmap(
  db: Db,
  args: { userId: number; period: Period; now: Date; roomNames: Map<number, string> },
) {
  const today = jstDateString(args.now);
  const startDate = heatmapStartDate(args.period, today);

  // 表示範囲は週（日曜始まり）の区切りに合わせる
  const start = parseJstDate(startDate)!;
  const displayStart = new Date(start.getTime() - toJstParts(start).weekday * DAY_MS);
  const todayDate = parseJstDate(today)!;
  const displayEnd = new Date(todayDate.getTime() + (6 - toJstParts(todayDate).weekday) * DAY_MS);

  const rows = await db
    .select({
      date: sql<string>`to_char(${jstDateOfEntry}, 'YYYY-MM-DD')`,
      roomId: roomVisits.roomId,
      seconds: durationExpr(args.now),
    })
    .from(roomVisits)
    .where(scopeConditions(args))
    .groupBy(jstDateOfEntry, roomVisits.roomId);

  const byDate = new Map<
    string,
    { total: number; rooms: Array<{ roomName: string; seconds: number }> }
  >();
  for (const row of rows) {
    const entry = byDate.get(row.date) ?? { total: 0, rooms: [] };
    const seconds = Number(row.seconds);
    entry.total += seconds;
    entry.rooms.push({
      roomName: args.roomNames.get(row.roomId) ?? "",
      seconds: Math.trunc(seconds),
    });
    byDate.set(row.date, entry);
  }
  // 旧システムと同じく、期間内の日別合計（小数を含む）の最大値を基準に濃さを決める
  const totals = [...byDate.values()].map((e) => e.total);
  const maxSeconds = totals.length > 0 ? Math.max(...totals) : 1;

  const days: Array<HeatmapDay> = [];
  for (let t = displayStart.getTime(); t <= displayEnd.getTime(); t += DAY_MS) {
    const date = jstDateString(new Date(t));
    const inPeriod = date >= startDate && date <= today;
    const entry = inPeriod ? byDate.get(date) : undefined;
    const seconds = Math.trunc(entry?.total ?? 0);
    const level = seconds === 0 ? 0 : Math.min(Math.ceil((seconds / maxSeconds) * 4), 4);
    days.push({ date, seconds, level, inPeriod, rooms: entry?.rooms ?? [] });
  }
  return { startDate: jstDateString(displayStart), endDate: jstDateString(displayEnd), days };
}

/** 参考: JST の日付文字列から UTC の範囲を得る（入退室履歴の日付指定などで使用） */
export function jstDayRange(date: string) {
  const start = parseJstDate(date);
  if (!start) {
    return null;
  }
  const p = toJstParts(start);
  return { start, end: fromJst(p.year, p.month, p.day + 1) };
}
