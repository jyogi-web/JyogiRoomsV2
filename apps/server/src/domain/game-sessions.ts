// ゲームの参加・終了の記録（部室の退室・閉室と、ゲームの操作の両方から使う共通処理）
//
// 更新する関数（〜Locked）は、対象の部室の行をロックしたトランザクションの中で呼ぶこと。
// 退室とゲームの操作が同じロックを取るため、片方だけが更新されることはない。
import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { gameParticipants, games, gameSessions } from "../db/schema.ts";
import type { RoomRef } from "./rooms.ts";
import type { UserSummary } from "./users.ts";
import { getUserSummariesByIds } from "./users.ts";

/** 一度に募集できる人数 */
export const RECRUIT_MAX = 10;

export interface GameRef {
  id: number;
  name: string;
}

/** ゲームに付ける任意の情報 */
export interface SessionDetails {
  note: string | null;
  /** あと何人募集しているか。募集していなければ null */
  recruitCount: number | null;
}

interface GameEventBase {
  room: RoomRef;
  sessionId: number;
  game: GameRef;
}

/** 通知などに使う、ゲームの操作の結果として起きた出来事 */
export type GameEvent =
  | (GameEventBase & SessionDetails & { type: "game_started"; participants: Array<UserSummary> })
  /** プレイ中のゲームで募集を始めた（人数を増やした場合も含む） */
  | (GameEventBase & {
      type: "game_recruiting";
      note: string | null;
      recruitCount: number;
      count: number;
    })
  | (GameEventBase & { type: "game_joined"; user: UserSummary; count: number })
  | (GameEventBase & { type: "game_left"; user: UserSummary; count: number })
  | (GameEventBase & {
      type: "game_changed";
      previousGame: GameRef;
      participants: Array<UserSummary>;
    })
  | (GameEventBase & {
      type: "game_ended";
      /** 途中で抜けた人も含む、参加した全員 */
      participants: Array<UserSummary>;
      startedAt: Date;
      endedAt: Date;
    });

export interface ActiveSession extends SessionDetails {
  id: number;
  roomId: number;
  game: GameRef;
  startedById: number;
  startedAt: Date;
  lastActivityAt: Date;
}

const sessionColumns = {
  id: gameSessions.id,
  roomId: gameSessions.roomId,
  game: { id: games.id, name: games.name },
  startedById: gameSessions.startedById,
  startedAt: gameSessions.startedAt,
  lastActivityAt: gameSessions.lastActivityAt,
  note: gameSessions.note,
  recruitCount: gameSessions.recruitCount,
};

/** プレイ中のゲーム（開始順） */
export async function listActiveSessions(db: Db, roomId: number): Promise<Array<ActiveSession>> {
  return db
    .select(sessionColumns)
    .from(gameSessions)
    .innerJoin(games, eq(games.id, gameSessions.gameId))
    .where(and(eq(gameSessions.roomId, roomId), isNull(gameSessions.endedAt)))
    .orderBy(asc(gameSessions.startedAt), asc(gameSessions.id));
}

/** ユーザーが参加中のゲーム（いなければ null） */
export async function activeSessionOfUser(db: Db, userId: number): Promise<ActiveSession | null> {
  const [session] = await db
    .select(sessionColumns)
    .from(gameParticipants)
    .innerJoin(gameSessions, eq(gameSessions.id, gameParticipants.sessionId))
    .innerJoin(games, eq(games.id, gameSessions.gameId))
    .where(and(eq(gameParticipants.userId, userId), isNull(gameParticipants.leftAt)));
  return session ?? null;
}

/** 参加中の人の ID（参加順） */
export async function activeParticipantIds(db: Db, sessionId: number) {
  const rows = await db
    .select({ userId: gameParticipants.userId })
    .from(gameParticipants)
    .where(and(eq(gameParticipants.sessionId, sessionId), isNull(gameParticipants.leftAt)))
    .orderBy(asc(gameParticipants.joinedAt), asc(gameParticipants.id));
  return rows.map((r) => r.userId);
}

/** 途中で抜けた人も含む参加者（最初に参加した順、重複なし） */
export async function participantsBySession(db: Db, sessionIds: Array<number>) {
  const result = new Map<number, Array<UserSummary>>(sessionIds.map((id) => [id, []]));
  if (sessionIds.length === 0) {
    return result;
  }
  const rows = await db
    .select({ sessionId: gameParticipants.sessionId, userId: gameParticipants.userId })
    .from(gameParticipants)
    .where(inArray(gameParticipants.sessionId, sessionIds))
    .orderBy(asc(gameParticipants.joinedAt), asc(gameParticipants.id));
  const usersById = await getUserSummariesByIds(db, [...new Set(rows.map((r) => r.userId))]);
  for (const row of rows) {
    const list = result.get(row.sessionId)!;
    if (!list.some((u) => u.id === row.userId)) {
      list.push(usersById.get(row.userId)!);
    }
  }
  return result;
}

/** 参加中の全員を抜けさせて、ゲームを終了する */
export async function endSessionLocked(
  tx: Db,
  args: { session: ActiveSession; room: RoomRef; endedById: number | null; now: Date },
): Promise<GameEvent> {
  const { session, now } = args;
  await tx
    .update(gameParticipants)
    .set({ leftAt: now, updatedAt: now })
    .where(and(eq(gameParticipants.sessionId, session.id), isNull(gameParticipants.leftAt)));
  await tx
    .update(gameSessions)
    .set({ endedAt: now, endedById: args.endedById, updatedAt: now })
    .where(eq(gameSessions.id, session.id));
  return {
    type: "game_ended",
    room: args.room,
    sessionId: session.id,
    game: session.game,
    participants: (await participantsBySession(tx, [session.id])).get(session.id)!,
    startedAt: session.startedAt,
    endedAt: now,
  };
}

/** 1人を参加中のゲームから抜けさせ、誰もいなくなったら終了する */
export async function leaveSessionLocked(
  tx: Db,
  args: { session: ActiveSession; room: RoomRef; user: UserSummary; now: Date },
): Promise<GameEvent> {
  const { session, room, user, now } = args;
  await tx
    .update(gameParticipants)
    .set({ leftAt: now, updatedAt: now })
    .where(
      and(
        eq(gameParticipants.sessionId, session.id),
        eq(gameParticipants.userId, user.id),
        isNull(gameParticipants.leftAt),
      ),
    );
  const count = (await activeParticipantIds(tx, session.id)).length;
  if (count === 0) {
    return endSessionLocked(tx, { session, room, endedById: null, now });
  }
  await tx
    .update(gameSessions)
    .set({
      // 募集中なら、抜けた分の枠を戻す（抜けて入り直した人を二重に数えないため）。
      // 募集が埋まって終わった後は、勝手に募集を再開しない
      recruitCount:
        session.recruitCount === null ? null : Math.min(session.recruitCount + 1, RECRUIT_MAX),
      lastActivityAt: now,
      updatedAt: now,
    })
    .where(eq(gameSessions.id, session.id));
  return { type: "game_left", room, sessionId: session.id, game: session.game, user, count };
}

/** 部室を退室した人を、その部室で参加中のゲームから抜けさせる */
export async function leaveGameOnExitLocked(
  tx: Db,
  args: { room: RoomRef; user: UserSummary; now: Date },
): Promise<Array<GameEvent>> {
  const session = await activeSessionOfUser(tx, args.user.id);
  if (!session || session.roomId !== args.room.id) {
    return [];
  }
  const event = await leaveSessionLocked(tx, { ...args, session });
  // 退室の通知と重なるため、途中退出は知らせない（終了した場合だけ知らせる）
  return event.type === "game_ended" ? [event] : [];
}

/** 閉室した部室のゲームをすべて終了する */
export async function endGamesInRoomLocked(
  tx: Db,
  args: { room: RoomRef; endedById: number; now: Date },
): Promise<Array<GameEvent>> {
  const events: Array<GameEvent> = [];
  for (const session of await listActiveSessions(tx, args.room.id)) {
    events.push(await endSessionLocked(tx, { ...args, session }));
  }
  return events;
}
