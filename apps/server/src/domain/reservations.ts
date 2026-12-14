// 予約（現在の運用では第三部室のみ）
// 時間帯の重複は DB の排他制約（reservations_no_overlap）でも禁止しているため、
// 複数人が同時に同じ時間帯を予約しても重複した予約は成立しない。
import { and, asc, eq, gt, gte, lt, ne, sql } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { reservations } from "../db/schema.ts";
import {
  PG_EXCLUSION_VIOLATION,
  badRequest,
  forbidden,
  notFound,
  pgErrorCode,
  unprocessable,
} from "../lib/errors.ts";
import { fromJst, jstTimeString, parseJstDate, parseTime, toJstParts } from "../lib/time.ts";
import type { Actor, UserSummary } from "./users.ts";
import { getUserSummariesByIds, isAdminOrManager } from "./users.ts";

export const PURPOSE_MAX_LENGTH = 15;

export interface Reservation {
  id: number;
  startAt: Date;
  endAt: Date;
  purpose: string | null;
  user: UserSummary;
}

export type ReservationEvent = {
  type: "reservation_created" | "reservation_updated" | "reservation_destroyed";
  reservation: Reservation;
  /** 作成時に鍵の所持者へメンションするか */
  notifyKeyHolders: boolean;
};

async function withUsers(
  db: Db,
  rows: Array<{ id: number; startAt: Date; endAt: Date; purpose: string | null; userId: number }>,
): Promise<Array<Reservation>> {
  const usersById = await getUserSummariesByIds(db, [...new Set(rows.map((r) => r.userId))]);
  return rows.map(({ userId, ...r }) => ({ ...r, user: usersById.get(userId)! }));
}

const columns = {
  id: reservations.id,
  startAt: reservations.startAt,
  endAt: reservations.endAt,
  purpose: reservations.purpose,
  userId: reservations.userId,
};

/** 開始時刻が [from, to) に含まれる予約 */
export async function listReservations(db: Db, args: { from: Date; to: Date }) {
  const rows = await db
    .select(columns)
    .from(reservations)
    .where(and(gte(reservations.startAt, args.from), lt(reservations.startAt, args.to)))
    .orderBy(asc(reservations.startAt));
  return withUsers(db, rows);
}

/** 終了していない予約（開始時刻順） */
export async function listUpcomingReservations(db: Db, args: { now: Date; limit: number }) {
  const rows = await db
    .select(columns)
    .from(reservations)
    .where(gt(reservations.endAt, args.now))
    .orderBy(asc(reservations.startAt))
    .limit(args.limit);
  return withUsers(db, rows);
}

export async function findReservation(db: Db, id: number) {
  const rows = await db.select(columns).from(reservations).where(eq(reservations.id, id));
  const [reservation] = await withUsers(db, rows);
  if (!reservation) {
    throw notFound("予約が見つかりません");
  }
  return reservation;
}

export interface ReservationInput {
  /** YYYY-MM-DD（JST） */
  date: string;
  /** HH:MM（JST） */
  startTime: string;
  endTime: string;
  purpose?: string | null;
}

/** 入力を検証して開始・終了日時に変換する（旧システムと同じルール） */
function toPeriod(input: ReservationInput, now: Date) {
  const date = parseJstDate(input.date);
  if (!date) {
    throw badRequest("日付の形式が正しくありません");
  }
  const start = parseTime(input.startTime);
  if (!start) {
    throw badRequest("開始時刻の形式が正しくありません");
  }
  const end = parseTime(input.endTime);
  if (!end) {
    throw badRequest("終了時刻の形式が正しくありません");
  }

  const { year, month, day } = toJstParts(date);
  const startAt = fromJst(year, month, day, start.hour, start.minute);
  const endAt = fromJst(year, month, day, end.hour, end.minute);
  const purpose = input.purpose?.trim() || null;

  if (startAt < now) {
    throw unprocessable("現在時刻より先の時刻を指定してください");
  }
  if (endAt <= startAt) {
    throw unprocessable("終了時刻は開始時刻より後の時刻を指定してください");
  }
  // 旧システム（Ruby の String#length）と同じく、コードポイント単位で数える
  // oxlint-disable-next-line typescript/no-misused-spread
  if (purpose && [...purpose].length > PURPOSE_MAX_LENGTH) {
    throw unprocessable(`利用目的は${PURPOSE_MAX_LENGTH}文字以内で入力してください`);
  }
  return { startAt, endAt, purpose };
}

/** 重複する予約があれば、その内容を含むエラーにする（編集時は自分自身を除く） */
async function assertNoOverlap(db: Db, period: { startAt: Date; endAt: Date }, excludeId?: number) {
  const conditions = [
    lt(reservations.startAt, period.endAt),
    gt(reservations.endAt, period.startAt),
  ];
  if (excludeId) {
    conditions.push(ne(reservations.id, excludeId));
  }
  const rows = await db
    .select(columns)
    .from(reservations)
    .where(and(...conditions))
    .limit(1);
  const [overlap] = await withUsers(db, rows);
  if (overlap) {
    throw overlapError(overlap);
  }
}

function overlapError(overlap?: Reservation) {
  if (!overlap) {
    return unprocessable("指定された時間は既に予約が入っています");
  }
  return unprocessable(
    `指定された時間は既に予約が入っています（${jstTimeString(overlap.startAt)}〜${jstTimeString(overlap.endAt)} ${overlap.user.displayName}）`,
  );
}

/** 排他制約違反（同時に予約された場合）を利用者向けのエラーにする */
function rethrowOverlap(error: unknown): never {
  if (pgErrorCode(error) === PG_EXCLUSION_VIOLATION) {
    throw overlapError();
  }
  throw error;
}

export async function createReservation(
  db: Db,
  args: { userId: number; input: ReservationInput; notifyKeyHolders: boolean; now: Date },
): Promise<ReservationEvent> {
  const period = toPeriod(args.input, args.now);
  let id: number;
  try {
    id = await db.transaction(async (tx) => {
      await lockReservations(tx);
      await assertNoOverlap(tx, period);
      const [row] = await tx
        .insert(reservations)
        .values({ ...period, userId: args.userId, createdAt: args.now, updatedAt: args.now })
        .returning({ id: reservations.id });
      return row!.id;
    });
  } catch (error) {
    rethrowOverlap(error);
  }
  return {
    type: "reservation_created",
    reservation: await findReservation(db, id),
    notifyKeyHolders: args.notifyKeyHolders,
  };
}

/**
 * 予約の作成・変更を1件ずつ順番に処理する（トランザクション終了まで有効なロック）。
 * 重複の確認から登録までの間に他の予約が割り込まないようにし、利用者に分かりやすいエラーを返すため。
 * DB の排他制約は、このロックを使わない処理があった場合の最終的な防御として残している。
 */
async function lockReservations(tx: Db) {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('reservations'))`);
}

function assertCanManage(actor: Actor, reservation: Reservation) {
  if (reservation.user.id !== actor.id && !isAdminOrManager(actor)) {
    throw forbidden("他のユーザーの予約は編集・削除できません");
  }
}

export async function updateReservation(
  db: Db,
  args: { id: number; input: ReservationInput; actor: Actor; now: Date },
): Promise<ReservationEvent> {
  const current = await findReservation(db, args.id);
  assertCanManage(args.actor, current);
  const period = toPeriod(args.input, args.now);
  try {
    await db.transaction(async (tx) => {
      await lockReservations(tx);
      await assertNoOverlap(tx, period, args.id);
      await tx
        .update(reservations)
        .set({ ...period, updatedAt: args.now })
        .where(eq(reservations.id, args.id));
    });
  } catch (error) {
    rethrowOverlap(error);
  }
  return {
    type: "reservation_updated",
    reservation: await findReservation(db, args.id),
    notifyKeyHolders: false,
  };
}

export async function deleteReservation(
  db: Db,
  args: { id: number; actor: Actor },
): Promise<ReservationEvent> {
  const current = await findReservation(db, args.id);
  assertCanManage(args.actor, current);
  await db.delete(reservations).where(eq(reservations.id, args.id));
  return { type: "reservation_destroyed", reservation: current, notifyKeyHolders: false };
}
