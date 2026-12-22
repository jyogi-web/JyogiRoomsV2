// 第２部室のゲーム状況（Switch などの部室の機器や、スマホ・携帯機で遊ぶゲーム）
//
// - 参加は必ず本人が行う。参加できるのは第２部室に入室中の人だけとし、
//   部室からの退室・移動・閉室と連動して抜ける（rooms.ts）ことで終了し忘れを防ぐ
// - すべての操作で「ユーザー行 → 部室行」の順にロックする（入退室と同じ。rooms.ts）
import { and, asc, desc, eq, gte, isNotNull, isNull, lt, sql } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { gameParticipants, games, gameSessions } from "../db/schema.ts";
import { AppError, badRequest, forbidden, notFound, unprocessable } from "../lib/errors.ts";
import { DAY_MS } from "../lib/time.ts";
import type { ActiveSession, GameEvent, GameRef, SessionDetails } from "./game-sessions.ts";
import {
  activeParticipantIds,
  activeSessionOfUser,
  endSessionLocked,
  leaveSessionLocked,
  listActiveSessions,
  participantsBySession,
  RECRUIT_MAX,
} from "./game-sessions.ts";
export { RECRUIT_MAX } from "./game-sessions.ts";
import type { RoomRef } from "./rooms.ts";
import { currentVisitOf, findRoom, lockUserAndRooms } from "./rooms.ts";
import type { Actor, UserSummary } from "./users.ts";
import { getUserSummariesByIds, isAdminOrManager } from "./users.ts";

/** ゲーム機のある部室（第２部室） */
export const GAME_ROOM_ID = 2;
const NAME_MAX_LENGTH = 50;
const NOTE_MAX_LENGTH = 50;
/** 更新がないままこの時間が過ぎたら、まだ遊んでいるかを確認する */
export const STALE_AFTER_MS = 3 * 60 * 60 * 1000;
/** よく遊ぶゲームを上に並べるときに数える期間 */
const POPULAR_PERIOD_MS = 60 * DAY_MS;

// ---------------------------------------------------------------------------
// ゲームの名前
// ---------------------------------------------------------------------------

/** 表記の違い（全角・半角、大文字・小文字、空白）をなくした、重複の判定用の名前 */
export function gameNameKey(name: string) {
  return name.normalize("NFKC").toLowerCase().replace(/\s+/g, "");
}

/** 選べるゲーム（最近よく遊ばれている順）。includeHidden なら候補から外したものも含む */
export async function listGames(db: Db, args: { now: Date; includeHidden?: boolean }) {
  const since = new Date(args.now.getTime() - POPULAR_PERIOD_MS);
  const plays = db.$count(
    gameSessions,
    and(eq(gameSessions.gameId, games.id), gte(gameSessions.startedAt, since)),
  );
  const rows = await db
    .select({ id: games.id, name: games.name, hiddenAt: games.hiddenAt })
    .from(games)
    .where(args.includeHidden ? undefined : isNull(games.hiddenAt))
    .orderBy(sql`${plays} desc`, asc(games.name));
  return rows.map((g) => ({ id: g.id, name: g.name, hidden: g.hiddenAt !== null }));
}

/** ゲームを登録する。同じ名前があれば、登録済みの名前を案内して断る */
export async function createGame(
  db: Db,
  args: { name: string; actor: Actor; now: Date },
): Promise<GameRef> {
  const name = args.name.trim().replace(/\s+/g, " ");
  const nameKey = gameNameKey(name);
  if (!nameKey) {
    throw badRequest("ゲーム名を入力してください");
  }
  // 全角・半角の変換で文字数が増える場合があるため、判定用の名前の長さも確認する
  if (Array.from(name).length > NAME_MAX_LENGTH || nameKey.length > NAME_MAX_LENGTH * 2) {
    throw unprocessable(`ゲーム名は${NAME_MAX_LENGTH}文字以内で入力してください`);
  }
  const [created] = await db
    .insert(games)
    .values({ name, nameKey, createdById: args.actor.id, createdAt: args.now, updatedAt: args.now })
    .onConflictDoNothing({ target: games.nameKey })
    .returning({ id: games.id, name: games.name });
  if (created) {
    return created;
  }
  const [existing] = await db
    .select({ name: games.name, hiddenAt: games.hiddenAt })
    .from(games)
    .where(eq(games.nameKey, nameKey));
  throw new AppError(
    409,
    existing?.hiddenAt
      ? `「${existing.name}」は管理者が候補から外したゲームです`
      : `「${existing?.name ?? name}」は既に登録されています。一覧から選んでください`,
  );
}

/** ゲームを候補から外す・戻す（admin / manager のみ。過去の履歴は残る） */
export async function setGameHidden(
  db: Db,
  args: { gameId: number; hidden: boolean; actor: Actor; now: Date },
) {
  if (!isAdminOrManager(args.actor)) {
    throw forbidden("ゲームの候補を管理できるのは管理者のみです");
  }
  const updated = await db
    .update(games)
    .set({ hiddenAt: args.hidden ? args.now : null, updatedAt: args.now })
    .where(eq(games.id, args.gameId))
    .returning({ id: games.id });
  if (updated.length === 0) {
    throw notFound("ゲームが見つかりません");
  }
}

// ---------------------------------------------------------------------------
// 参照
// ---------------------------------------------------------------------------

export interface GameSessionStatus extends SessionDetails {
  id: number;
  game: GameRef;
  startedBy: UserSummary;
  startedAt: Date;
  lastActivityAt: Date;
  participants: Array<{ user: UserSummary; joinedAt: Date }>;
  /** 長時間更新がなく、まだ遊んでいるかの確認が必要 */
  needsConfirmation: boolean;
}

/** プレイ中のゲームと参加者 */
export async function getGameStatus(
  db: Db,
  now: Date,
): Promise<{ room: RoomRef; sessions: Array<GameSessionStatus> }> {
  const room = await findRoom(db, GAME_ROOM_ID);
  // 取得の途中で参加・終了があっても食い違わないよう、ゲームと参加者を1回のクエリで取得する
  const rows = await db
    .select({
      id: gameSessions.id,
      game: { id: games.id, name: games.name },
      startedById: gameSessions.startedById,
      startedAt: gameSessions.startedAt,
      lastActivityAt: gameSessions.lastActivityAt,
      note: gameSessions.note,
      recruitCount: gameSessions.recruitCount,
      userId: gameParticipants.userId,
      joinedAt: gameParticipants.joinedAt,
    })
    .from(gameSessions)
    .innerJoin(games, eq(games.id, gameSessions.gameId))
    .innerJoin(
      gameParticipants,
      and(eq(gameParticipants.sessionId, gameSessions.id), isNull(gameParticipants.leftAt)),
    )
    .where(and(eq(gameSessions.roomId, GAME_ROOM_ID), isNull(gameSessions.endedAt)))
    .orderBy(
      asc(gameSessions.startedAt),
      asc(gameSessions.id),
      asc(gameParticipants.joinedAt),
      asc(gameParticipants.id),
    );
  const usersById = await getUserSummariesByIds(db, [
    ...new Set(rows.flatMap((r) => [r.startedById, r.userId])),
  ]);

  const sessions = new Map<number, GameSessionStatus>();
  for (const row of rows) {
    const session = sessions.get(row.id) ?? {
      id: row.id,
      game: row.game,
      startedBy: usersById.get(row.startedById)!,
      startedAt: row.startedAt,
      lastActivityAt: row.lastActivityAt,
      note: row.note,
      recruitCount: row.recruitCount,
      participants: [],
      needsConfirmation: now.getTime() - row.lastActivityAt.getTime() >= STALE_AFTER_MS,
    };
    session.participants.push({ user: usersById.get(row.userId)!, joinedAt: row.joinedAt });
    sessions.set(row.id, session);
  }
  return { room, sessions: [...sessions.values()] };
}

/** 終了・ゲーム変更などを操作できる人（開始した人・参加中の人・admin / manager） */
export function canManageSession(
  actor: Actor,
  session: { startedById: number; participantIds: Array<number> },
) {
  return (
    isAdminOrManager(actor) ||
    session.startedById === actor.id ||
    session.participantIds.includes(actor.id)
  );
}

export async function isInGameRoom(db: Db, userId: number) {
  return (await currentVisitOf(db, userId))?.roomId === GAME_ROOM_ID;
}

/** 終了したゲームの履歴（開始が新しい順）。beforeId より前のものを返す */
export async function listGameHistory(db: Db, args: { beforeId?: number; limit: number }) {
  const rows = await db
    .select({
      id: gameSessions.id,
      game: { id: games.id, name: games.name },
      startedAt: gameSessions.startedAt,
      endedAt: gameSessions.endedAt,
    })
    .from(gameSessions)
    .innerJoin(games, eq(games.id, gameSessions.gameId))
    .where(
      and(
        isNotNull(gameSessions.endedAt),
        args.beforeId ? lt(gameSessions.id, args.beforeId) : undefined,
      ),
    )
    .orderBy(desc(gameSessions.id))
    .limit(args.limit);
  const participants = await participantsBySession(
    db,
    rows.map((r) => r.id),
  );
  return rows.map((r) => ({
    ...r,
    endedAt: r.endedAt!,
    participants: participants.get(r.id)!,
  }));
}

// ---------------------------------------------------------------------------
// 更新
// ---------------------------------------------------------------------------

interface GameTx {
  tx: Db;
  user: UserSummary;
  room: RoomRef;
  isInside: boolean;
}

/** 入退室と同じ順でロックしてから処理する */
async function withGameLock<T>(db: Db, actor: Actor, run: (ctx: GameTx) => Promise<T>) {
  return db.transaction(async (tx) => {
    const locked = await lockUserAndRooms(tx, actor.id, [GAME_ROOM_ID]);
    return run({
      tx,
      user: locked.user,
      room: locked.rooms.get(GAME_ROOM_ID)!,
      isInside: locked.currentVisit?.roomId === GAME_ROOM_ID,
    });
  });
}

function assertInside({ isInside, room }: GameTx) {
  if (!isInside) {
    throw unprocessable(
      `${room.name}に入室中の人だけが参加できます。先に学生証をタッチして入室してください`,
    );
  }
}

async function findSelectableGame(tx: Db, gameId: number): Promise<GameRef> {
  const [game] = await tx
    .select({ id: games.id, name: games.name })
    .from(games)
    .where(and(eq(games.id, gameId), isNull(games.hiddenAt)));
  if (!game) {
    throw notFound("ゲームが見つかりません");
  }
  return game;
}

async function findActiveSession(tx: Db, sessionId: number): Promise<ActiveSession> {
  const session = (await listActiveSessions(tx, GAME_ROOM_ID)).find((s) => s.id === sessionId);
  if (!session) {
    throw unprocessable("このゲームは既に終了しています");
  }
  return session;
}

/** 操作できる人かを確認し、参加中の人の ID を返す */
async function assertCanManage(tx: Db, actor: Actor, session: ActiveSession) {
  const participantIds = await activeParticipantIds(tx, session.id);
  if (!canManageSession(actor, { startedById: session.startedById, participantIds })) {
    throw forbidden("この操作ができるのは、開始した人・参加中の人・管理者のみです");
  }
  return participantIds;
}

async function insertParticipants(
  tx: Db,
  args: { sessionId: number; userIds: Array<number>; now: Date },
) {
  const { sessionId, now } = args;
  await tx.insert(gameParticipants).values(
    args.userIds.map((userId) => ({
      sessionId,
      userId,
      joinedAt: now,
      createdAt: now,
      updatedAt: now,
    })),
  );
}

async function insertSession(
  tx: Db,
  args: {
    gameId: number;
    startedById: number;
    participantIds: Array<number>;
    details?: SessionDetails;
    now: Date;
  },
) {
  const { now } = args;
  const [session] = await tx
    .insert(gameSessions)
    .values({
      roomId: GAME_ROOM_ID,
      gameId: args.gameId,
      startedById: args.startedById,
      startedAt: now,
      lastActivityAt: now,
      ...args.details,
      createdAt: now,
      updatedAt: now,
    })
    .returning({ id: gameSessions.id });
  await insertParticipants(tx, { sessionId: session.id, userIds: args.participantIds, now });
  return session.id;
}

async function touchSession(tx: Db, sessionId: number, now: Date) {
  await tx
    .update(gameSessions)
    .set({ lastActivityAt: now, updatedAt: now })
    .where(eq(gameSessions.id, sessionId));
}

/** 参加中のゲームがあれば抜ける */
async function leaveCurrent({ tx, user, room }: GameTx, now: Date): Promise<Array<GameEvent>> {
  const current = await activeSessionOfUser(tx, user.id);
  return current ? [await leaveSessionLocked(tx, { session: current, room, user, now })] : [];
}

/** メモの前後の空白と改行を整える。空なら null */
function normalizeNote(note: string | null | undefined) {
  const normalized = (note ?? "").trim().replace(/\s+/g, " ");
  if (Array.from(normalized).length > NOTE_MAX_LENGTH) {
    throw unprocessable(`メモは${NOTE_MAX_LENGTH}文字以内で入力してください`);
  }
  return normalized || null;
}

function assertRecruitCount(count: number | null) {
  if (count !== null && !(Number.isInteger(count) && count >= 1 && count <= RECRUIT_MAX)) {
    throw unprocessable(`募集する人数は1〜${RECRUIT_MAX}人で指定してください`);
  }
}

/** ゲームを始める。始めた人が最初の参加者になり、別のゲームに参加中ならそちらからは抜ける */
export async function startGame(
  db: Db,
  args: {
    gameId: number;
    note?: string | null;
    recruitCount?: number | null;
    actor: Actor;
    now: Date;
  },
) {
  const { actor, now } = args;
  const details = { note: normalizeNote(args.note), recruitCount: args.recruitCount ?? null };
  assertRecruitCount(details.recruitCount);
  return withGameLock(db, actor, async (ctx) => {
    assertInside(ctx);
    const { tx, user, room } = ctx;
    const game = await findSelectableGame(tx, args.gameId);
    // ボタンの二度押しなどで、同じゲームを続けて始めないようにする
    if ((await activeSessionOfUser(tx, user.id))?.game.id === game.id) {
      throw unprocessable(`既に「${game.name}」に参加しています`);
    }
    const events = await leaveCurrent(ctx, now);
    const sessionId = await insertSession(tx, {
      gameId: game.id,
      startedById: user.id,
      participantIds: [user.id],
      details,
      now,
    });
    events.push({ type: "game_started", room, sessionId, game, participants: [user], ...details });
    return { sessionId, game, events };
  });
}

/**
 * 本人がプレイ中のゲームに参加する。別のゲームに参加中ならそちらからは抜ける。
 * 募集中なら残りの人数を1人減らし、埋まったら募集を終える（募集の止め忘れを防ぐため）。
 */
export async function joinGame(db: Db, args: { sessionId: number; actor: Actor; now: Date }) {
  const { actor, now } = args;
  return withGameLock(db, actor, async (ctx) => {
    const { tx, user, room } = ctx;
    const session = await findActiveSession(tx, args.sessionId);
    assertInside(ctx);
    if ((await activeSessionOfUser(tx, user.id))?.id === session.id) {
      throw unprocessable(`既に「${session.game.name}」に参加しています`);
    }
    const events = await leaveCurrent(ctx, now);
    await insertParticipants(tx, { sessionId: session.id, userIds: [user.id], now });
    await tx
      .update(gameSessions)
      .set({
        recruitCount: session.recruitCount === null ? null : session.recruitCount - 1 || null,
        lastActivityAt: now,
        updatedAt: now,
      })
      .where(eq(gameSessions.id, session.id));
    const count = (await activeParticipantIds(tx, session.id)).length;
    events.push({
      type: "game_joined",
      room,
      sessionId: session.id,
      game: session.game,
      user,
      count,
    });
    return { game: session.game, events };
  });
}

/** 本人が参加中のゲームから抜ける。最後の1人なら終了になる */
export async function leaveGame(db: Db, args: { actor: Actor; now: Date }) {
  return withGameLock(db, args.actor, async (ctx) => {
    const events = await leaveCurrent(ctx, args.now);
    if (events.length === 0) {
      throw unprocessable("参加中のゲームはありません");
    }
    return { game: events[0].game, events };
  });
}

/** ゲームを終了する */
export async function endGame(db: Db, args: { sessionId: number; actor: Actor; now: Date }) {
  const { actor, now } = args;
  return withGameLock(db, actor, async ({ tx, room }) => {
    const session = await findActiveSession(tx, args.sessionId);
    await assertCanManage(tx, actor, session);
    const event = await endSessionLocked(tx, { session, room, endedById: actor.id, now });
    return { game: session.game, events: [event] };
  });
}

/** メモと募集を変更する。募集を始めたとき・人数を増やしたときだけ通知する */
export async function updateSessionDetails(
  db: Db,
  args: {
    sessionId: number;
    note: string | null;
    recruitCount: number | null;
    /** 人数が増えていなくても通知する */
    announce?: boolean;
    actor: Actor;
    now: Date;
  },
) {
  const { actor, now, recruitCount } = args;
  assertRecruitCount(recruitCount);
  const note = normalizeNote(args.note);
  return withGameLock(db, actor, async ({ tx, room }) => {
    const session = await findActiveSession(tx, args.sessionId);
    const count = (await assertCanManage(tx, actor, session)).length;
    await tx
      .update(gameSessions)
      .set({ note, recruitCount, lastActivityAt: now, updatedAt: now })
      .where(eq(gameSessions.id, session.id));
    const events: Array<GameEvent> =
      recruitCount !== null && (args.announce || recruitCount > (session.recruitCount ?? 0))
        ? [
            {
              type: "game_recruiting",
              room,
              sessionId: session.id,
              game: session.game,
              note,
              recruitCount,
              count,
            },
          ]
        : [];
    return { game: session.game, events };
  });
}

/** 一緒に遊ぶ人を募集する。そのゲームに参加中ならそのまま募集し、まだなら新しく始める */
export async function recruitPlayers(
  db: Db,
  args: { gameId: number; note: string | null; recruitCount: number; actor: Actor; now: Date },
) {
  const { gameId, note, ...rest } = args;
  const current = await activeSessionOfUser(db, args.actor.id);
  return current?.game.id === gameId
    ? updateSessionDetails(db, {
        ...rest,
        sessionId: current.id,
        note: note ?? current.note,
        announce: true,
      })
    : startGame(db, args);
}

/**
 * 遊ぶゲームを変える。参加者はそのまま引き継ぐ。
 * メモと募集は前のゲームについてのものなので引き継がない。
 * 何をどれだけ遊んだかを履歴に正しく残すため、前の記録を終了して新しい記録を始める。
 */
export async function changeGame(
  db: Db,
  args: { sessionId: number; gameId: number; actor: Actor; now: Date },
) {
  const { actor, now } = args;
  return withGameLock(db, actor, async ({ tx, room }) => {
    const session = await findActiveSession(tx, args.sessionId);
    const participantIds = await assertCanManage(tx, actor, session);
    const game = await findSelectableGame(tx, args.gameId);
    if (game.id === session.game.id) {
      throw unprocessable(`既に「${game.name}」をプレイ中です`);
    }
    await endSessionLocked(tx, { session, room, endedById: actor.id, now });
    const sessionId = await insertSession(tx, {
      gameId: game.id,
      startedById: session.startedById,
      participantIds,
      now,
    });
    const event: GameEvent = {
      type: "game_changed",
      room,
      sessionId,
      game,
      previousGame: session.game,
      participants: (await participantsBySession(tx, [sessionId])).get(sessionId)!,
    };
    return { sessionId, game, events: [event] };
  });
}

/** 「まだ遊んでいる」と確認する（長時間更新がないときの終了確認を消す） */
export async function confirmPlaying(db: Db, args: { sessionId: number; actor: Actor; now: Date }) {
  const { actor, now } = args;
  await withGameLock(db, actor, async ({ tx }) => {
    const session = await findActiveSession(tx, args.sessionId);
    await assertCanManage(tx, actor, session);
    await touchSession(tx, session.id, now);
  });
}
