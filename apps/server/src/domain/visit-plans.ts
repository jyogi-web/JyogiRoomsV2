// 来室予定（いつ・どの部室に行くつもりかの共有）
//
// 第三部室の予約とは別の情報で、部室の利用時間は確保しない。重複も制限せず、
// 実際の入退室の記録にも影響しない。
import { and, asc, eq, gte, lt } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { rooms, visitPlans } from "../db/schema.ts";
import { badRequest, forbidden, notFound, unprocessable } from "../lib/errors.ts";
import { jstDateString, parseJstDate } from "../lib/time.ts";
import type { RoomRef } from "./rooms.ts";
import { findRoom } from "./rooms.ts";
import type { Actor, UserSummary } from "./users.ts";
import { getUserSummariesByIds, isAdminOrManager } from "./users.ts";

/** 時間帯。1〜5 は 1〜5限、6 は放課後 */
export const FIRST_SLOT = 1;
export const LAST_SLOT = 6;

export interface VisitPlanTime {
  /** 部室にいる予定の時間帯 */
  slots: Array<number>;
  /** 最後の時間帯から先は、いつまでいるか決まっていない */
  openEnded: boolean;
}

export interface VisitPlan extends VisitPlanTime {
  id: number;
  /** YYYY-MM-DD（JST） */
  date: string;
  room: RoomRef;
  user: UserSummary;
}

/** 重複を除いて時間順に並べる */
function normalizeSlots(slots: Array<number>) {
  const normalized = [...new Set(slots)].sort((a, b) => a - b);
  if (normalized.length === 0) {
    throw badRequest("時間帯を1つ以上選んでください");
  }
  if (normalized.some((s) => !Number.isInteger(s) || s < FIRST_SLOT || s > LAST_SLOT)) {
    throw badRequest("時間帯の指定が正しくありません");
  }
  return normalized;
}

function assertNotPast(date: string, now: Date) {
  if (date < jstDateString(now)) {
    throw unprocessable("過去の日付の予定は登録・変更できません");
  }
}

export const canEditVisitPlan = (actor: Actor, userId: number) =>
  actor.id === userId || isAdminOrManager(actor);

/** from 以上 to 未満の日付（YYYY-MM-DD）の予定。日付・部室・登録順 */
export async function listVisitPlans(
  db: Db,
  args: { from: string; to: string },
): Promise<Array<VisitPlan>> {
  const rows = await db
    .select({
      id: visitPlans.id,
      date: visitPlans.date,
      slots: visitPlans.slots,
      openEnded: visitPlans.openEnded,
      userId: visitPlans.userId,
      room: { id: rooms.id, name: rooms.name, roomNumber: rooms.roomNumber },
    })
    .from(visitPlans)
    .innerJoin(rooms, eq(rooms.id, visitPlans.roomId))
    .where(and(gte(visitPlans.date, args.from), lt(visitPlans.date, args.to)))
    .orderBy(asc(visitPlans.date), asc(visitPlans.roomId), asc(visitPlans.id));
  const usersById = await getUserSummariesByIds(db, [...new Set(rows.map((r) => r.userId))]);
  return rows.map(({ userId, ...row }) => ({ ...row, user: usersById.get(userId)! }));
}

/** 本人の予定を登録する。同じ日・部室の予定は1件にまとめる */
export async function createVisitPlan(
  db: Db,
  args: { date: string; roomId: number; time: VisitPlanTime; actor: Actor; now: Date },
) {
  const { date, now } = args;
  if (!parseJstDate(date)) {
    throw badRequest("日付の形式が正しくありません");
  }
  assertNotPast(date, now);
  const slots = normalizeSlots(args.time.slots);
  const room = await findRoom(db, args.roomId);
  const [created] = await db
    .insert(visitPlans)
    .values({
      date,
      roomId: room.id,
      userId: args.actor.id,
      slots,
      openEnded: args.time.openEnded,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoNothing()
    .returning({ id: visitPlans.id });
  if (!created) {
    throw unprocessable(
      `この日の${room.name}の予定は既に登録されています。登録済みの予定を変更してください`,
    );
  }
  return created.id;
}

/** 操作する権限を確認し、対象の予定を返す */
async function findEditablePlan(db: Db, id: number, actor: Actor) {
  const [plan] = await db
    .select({ date: visitPlans.date, userId: visitPlans.userId })
    .from(visitPlans)
    .where(eq(visitPlans.id, id));
  if (!plan) {
    throw notFound("来室予定が見つかりません");
  }
  if (!canEditVisitPlan(actor, plan.userId)) {
    throw forbidden("自分の来室予定のみ変更・削除できます");
  }
  return plan;
}

/** 時間帯を変更する */
export async function updateVisitPlan(
  db: Db,
  args: { id: number; time: VisitPlanTime; actor: Actor; now: Date },
) {
  const plan = await findEditablePlan(db, args.id, args.actor);
  assertNotPast(plan.date, args.now);
  await db
    .update(visitPlans)
    .set({
      slots: normalizeSlots(args.time.slots),
      openEnded: args.time.openEnded,
      updatedAt: args.now,
    })
    .where(eq(visitPlans.id, args.id));
}

export async function deleteVisitPlan(db: Db, args: { id: number; actor: Actor }) {
  await findEditablePlan(db, args.id, args.actor);
  await db.delete(visitPlans).where(eq(visitPlans.id, args.id));
}
