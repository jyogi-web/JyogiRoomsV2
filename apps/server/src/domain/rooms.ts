// 部室の状況・入退室・開閉室
//
// 状態は次の2つのテーブルだけで表す（旧システムの room_statuses は使わない）
// - room_sessions: closed_at が NULL の行があれば「開室中」
// - room_visits:   exited_at が NULL の行が「在室中」
// 1つの状態を1か所で管理することで、在室者一覧・人数・履歴が食い違わないようにしている。
//
// 同時操作への対策
// - 入退室・開閉室はトランザクション内でユーザー行 → 部室行（ID昇順）の順にロックする
// - 「在室は1人1室まで」「開室中の記録は1部室1件まで」は DB の一意制約でも保証している
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { keys, rooms, roomSessions, roomVisits, users } from "../db/schema.ts";
import { forbidden, notFound, unprocessable } from "../lib/errors.ts";
import type { GameEvent } from "./game-sessions.ts";
import { endGamesInRoomLocked, leaveGameOnExitLocked } from "./game-sessions.ts";
import type { Actor, UserSummary } from "./users.ts";
import { displayNameOf, getUserSummariesByIds, isAdminOrManager } from "./users.ts";
import { logError } from "../lib/log.ts";

/** 退室方法（room_visits.source に保存する値） */
export type ExitSource = "nfc" | "web" | "discord" | "forced" | "room_close";
/** 入室方法 */
export type EnterSource = "nfc" | "web";

export interface RoomRef {
  id: number;
  name: string;
  roomNumber: string;
}

/** 通知などに使う、操作の結果として起きた出来事 */
export type RoomEvent =
  | { type: "room_entered"; room: RoomRef; user: UserSummary; source: EnterSource }
  | {
      type: "room_exited";
      room: RoomRef;
      user: UserSummary;
      exitedBy: UserSummary;
      source: ExitSource;
    }
  | { type: "room_opened"; room: RoomRef; user: UserSummary }
  | { type: "room_closed"; room: RoomRef; user: UserSummary };

/** 入退室・開閉室の結果。退室・閉室に連動して終了したゲームも含む */
export type RoomOperationEvent = RoomEvent | GameEvent;

// ---------------------------------------------------------------------------
// 参照
// ---------------------------------------------------------------------------

export async function listRooms(db: Db): Promise<Array<RoomRef>> {
  return db
    .select({ id: rooms.id, name: rooms.name, roomNumber: rooms.roomNumber })
    .from(rooms)
    .orderBy(asc(rooms.id));
}

export async function findRoom(db: Db, roomId: number): Promise<RoomRef> {
  const [room] = await db
    .select({ id: rooms.id, name: rooms.name, roomNumber: rooms.roomNumber })
    .from(rooms)
    .where(eq(rooms.id, roomId));
  if (!room) {
    throw notFound("部室が見つかりません");
  }
  return room;
}

export interface RoomStatus {
  room: RoomRef;
  isOpen: boolean;
  openedAt: Date | null;
  openedBy: UserSummary | null;
  occupants: Array<{ user: UserSummary; enteredAt: Date }>;
  keyHolders: Array<UserSummary>;
  keyCount: number;
}

/** 部室ごとの取得結果。一部の部室で失敗しても他の部室は返す */
export type RoomStatusResult =
  | { ok: true; status: RoomStatus }
  | { ok: false; room: RoomRef; error: string };

/** 全部室の状況（開閉・在室者・鍵の所持者） */
export async function getRoomStatuses(db: Db): Promise<Array<RoomStatusResult>> {
  const roomList = await listRooms(db);
  const [sessionRows, visitRows, keyRows] = await Promise.all([
    db
      .select({
        roomId: roomSessions.roomId,
        openedAt: roomSessions.openedAt,
        openedById: roomSessions.openedById,
      })
      .from(roomSessions)
      .where(isNull(roomSessions.closedAt)),
    db
      .select({
        roomId: roomVisits.roomId,
        userId: roomVisits.userId,
        enteredAt: roomVisits.enteredAt,
      })
      .from(roomVisits)
      .where(isNull(roomVisits.exitedAt))
      .orderBy(asc(roomVisits.enteredAt), asc(roomVisits.id)),
    db.select({ roomId: keys.roomId, userId: keys.userId }).from(keys).orderBy(asc(keys.id)),
  ]);

  const userIds = [
    ...sessionRows.map((s) => s.openedById),
    ...visitRows.map((v) => v.userId),
    ...keyRows.flatMap((k) => (k.userId ? [k.userId] : [])),
  ];
  const usersById = await getUserSummariesByIds(db, [...new Set(userIds)]);
  const userOf = (id: number) => {
    const user = usersById.get(id);
    if (!user) {
      throw new Error(`user ${id} not found`);
    }
    return user;
  };

  return roomList.map((room): RoomStatusResult => {
    try {
      const session = sessionRows.find((s) => s.roomId === room.id);
      const roomKeys = keyRows.filter((k) => k.roomId === room.id);
      return {
        ok: true,
        status: {
          room,
          isOpen: Boolean(session),
          openedAt: session?.openedAt ?? null,
          openedBy: session ? userOf(session.openedById) : null,
          occupants: visitRows
            .filter((v) => v.roomId === room.id)
            .map((v) => ({ user: userOf(v.userId), enteredAt: v.enteredAt })),
          keyHolders: roomKeys.flatMap((k) => (k.userId ? [userOf(k.userId)] : [])),
          keyCount: roomKeys.length,
        },
      };
    } catch (error) {
      logError(`部室 ${room.id} の状況の取得に失敗しました`, error);
      return { ok: false, room, error: "状況の取得に失敗しました" };
    }
  });
}

/** ユーザーが鍵を持っている部室のID */
export async function keyRoomIdsOf(db: Db, userId: number): Promise<Array<number>> {
  const rows = await db.select({ roomId: keys.roomId }).from(keys).where(eq(keys.userId, userId));
  return rows.map((r) => r.roomId);
}

/** 開室・閉室できるか（admin / manager は全部室、鍵の所持者は該当部室） */
export async function canOperateRoom(db: Db, actor: Actor, roomId: number) {
  if (isAdminOrManager(actor)) {
    return true;
  }
  return (await keyRoomIdsOf(db, actor.id)).includes(roomId);
}

/** ユーザーが現在在室している部室（いなければ null） */
export async function currentVisitOf(db: Db, userId: number) {
  const [visit] = await db
    .select({ id: roomVisits.id, roomId: roomVisits.roomId, enteredAt: roomVisits.enteredAt })
    .from(roomVisits)
    .where(and(eq(roomVisits.userId, userId), isNull(roomVisits.exitedAt)));
  return visit ?? null;
}

// ---------------------------------------------------------------------------
// 更新
// ---------------------------------------------------------------------------

interface Locked {
  user: UserSummary;
  rooms: Map<number, RoomRef>;
  currentVisit: { id: number; roomId: number } | null;
}

/**
 * ユーザー行と関係する部室行をロックする。
 * デッドロックを避けるため、常にユーザー → 部室（ID昇順）の順でロックする。
 */
export async function lockUserAndRooms(
  tx: Db,
  userId: number,
  roomIds: Array<number>,
): Promise<Locked> {
  const [userRow] = await tx
    .select({
      id: users.id,
      displayName: users.displayName,
      username: users.username,
      avatarUrl: users.avatarUrl,
      discordId: users.discordId,
    })
    .from(users)
    .where(eq(users.id, userId))
    .for("update");
  if (!userRow) {
    throw notFound("ユーザーが見つかりません");
  }

  const [visit] = await tx
    .select({ id: roomVisits.id, roomId: roomVisits.roomId })
    .from(roomVisits)
    .where(and(eq(roomVisits.userId, userId), isNull(roomVisits.exitedAt)));

  const ids = [...new Set([...roomIds, ...(visit ? [visit.roomId] : [])])].sort((a, b) => a - b);
  const roomRows = await tx
    .select({ id: rooms.id, name: rooms.name, roomNumber: rooms.roomNumber })
    .from(rooms)
    .where(inArray(rooms.id, ids))
    .orderBy(asc(rooms.id))
    .for("update");
  const roomMap = new Map(roomRows.map((r) => [r.id, r]));
  for (const id of roomIds) {
    if (!roomMap.has(id)) {
      throw notFound("部室が見つかりません");
    }
  }

  // 部室のロックを待っている間に、閉室などで在室記録が変わっている場合があるため読み直す
  // （ユーザー行をロックしているので、この後に別の部室への在室が増えることはない）
  const [latestVisit] = visit
    ? await tx
        .select({ id: roomVisits.id, roomId: roomVisits.roomId })
        .from(roomVisits)
        .where(and(eq(roomVisits.userId, userId), isNull(roomVisits.exitedAt)))
    : [];

  return {
    user: { ...userRow, displayName: displayNameOf(userRow), avatarUrl: userRow.avatarUrl || null },
    rooms: roomMap,
    currentVisit: latestVisit ?? null,
  };
}

async function activeSessionOf(tx: Db, roomId: number) {
  const [session] = await tx
    .select({ id: roomSessions.id })
    .from(roomSessions)
    .where(and(eq(roomSessions.roomId, roomId), isNull(roomSessions.closedAt)));
  return session ?? null;
}

/**
 * 在室記録を退室にし、参加中のゲームから抜け、部室が空になったら閉室する（ロック取得済みの前提）
 * 閉室者は旧システムと同じく、最後に退室したユーザー
 */
async function exitLocked(
  tx: Db,
  args: {
    visitId: number;
    room: RoomRef;
    user: UserSummary;
    exitedBy: UserSummary;
    source: ExitSource;
    now: Date;
  },
): Promise<Array<RoomOperationEvent>> {
  const { room, user, now } = args;
  await tx
    .update(roomVisits)
    .set({ exitedAt: now, source: args.source, updatedAt: now })
    .where(eq(roomVisits.id, args.visitId));

  const events: Array<RoomOperationEvent> = [
    { type: "room_exited", room, user, exitedBy: args.exitedBy, source: args.source },
    ...(await leaveGameOnExitLocked(tx, { room, user, now })),
  ];

  const [remaining] = await tx
    .select({ count: sql<number>`count(*)::int` })
    .from(roomVisits)
    .where(and(eq(roomVisits.roomId, room.id), isNull(roomVisits.exitedAt)));
  if (remaining.count === 0) {
    const session = await activeSessionOf(tx, room.id);
    if (session) {
      await tx
        .update(roomSessions)
        .set({ closedAt: now, closedById: user.id, updatedAt: now })
        .where(eq(roomSessions.id, session.id));
      events.push({ type: "room_closed", room, user });
    }
  }
  return events;
}

/** 入室する（ロック取得済みの前提）。別の部室にいる場合は先に退室し、閉室中なら開室する */
async function enterLocked(
  tx: Db,
  args: { locked: Locked; room: RoomRef; source: EnterSource; now: Date },
): Promise<Array<RoomOperationEvent>> {
  const { locked, room, source, now } = args;
  const events: Array<RoomOperationEvent> = [];

  if (locked.currentVisit) {
    if (locked.currentVisit.roomId === room.id) {
      throw unprocessable("既にこの部室に入室中です");
    }
    events.push(
      ...(await exitLocked(tx, {
        visitId: locked.currentVisit.id,
        room: locked.rooms.get(locked.currentVisit.roomId)!,
        user: locked.user,
        exitedBy: locked.user,
        source,
        now,
      })),
    );
  }

  if (!(await activeSessionOf(tx, room.id))) {
    await tx.insert(roomSessions).values({
      roomId: room.id,
      openedById: locked.user.id,
      openedAt: now,
      createdAt: now,
      updatedAt: now,
    });
    events.push({ type: "room_opened", room, user: locked.user });
  }

  await tx.insert(roomVisits).values({
    roomId: room.id,
    userId: locked.user.id,
    enteredAt: now,
    source,
    createdAt: now,
    updatedAt: now,
  });
  events.push({ type: "room_entered", room, user: locked.user, source });
  return events;
}

/**
 * 明示的に入室する（Discord などからの入室操作）。
 * 学生証のタッチと異なり、同じ部室に在室中の場合は退室せずエラーにする。
 */
export async function enterRoom(
  db: Db,
  args: { roomId: number; userId: number; source: EnterSource; now: Date },
) {
  return db.transaction(async (tx) => {
    const locked = await lockUserAndRooms(tx, args.userId, [args.roomId]);
    const room = locked.rooms.get(args.roomId)!;
    return enterLocked(tx, { locked, room, source: args.source, now: args.now });
  });
}

/**
 * 学生証のタッチ: 在室中の部室なら退室、それ以外なら入室（別の部室にいれば移動）。
 * 判定はロックを取得した後に行うため、同時に処理されても状態が二重に反転しない。
 */
export async function toggleByCard(tx: Db, args: { roomId: number; userId: number; now: Date }) {
  const locked = await lockUserAndRooms(tx, args.userId, [args.roomId]);
  const room = locked.rooms.get(args.roomId)!;
  if (locked.currentVisit?.roomId === room.id) {
    const events = await exitLocked(tx, {
      visitId: locked.currentVisit.id,
      room,
      user: locked.user,
      exitedBy: locked.user,
      source: "nfc",
      now: args.now,
    });
    return { action: "exit" as const, user: locked.user, room, events };
  }
  const events = await enterLocked(tx, { locked, room, source: "nfc", now: args.now });
  return { action: "enter" as const, user: locked.user, room, events };
}

/**
 * 退室する。本人の退室と、権限を持つユーザーによる代理退室の両方に使う。
 */
export async function exitRoom(
  db: Db,
  args: {
    roomId: number;
    userId: number;
    actor: Actor;
    now: Date;
    source?: "web" | "nfc" | "discord";
  },
) {
  const isProxy = args.actor.id !== args.userId;
  if (isProxy && !(isAdminOrManager(args.actor) || args.actor.role === "observer")) {
    throw forbidden("代理退室の権限がありません");
  }

  return db.transaction(async (tx) => {
    const locked = await lockUserAndRooms(tx, args.userId, [args.roomId]);
    const room = locked.rooms.get(args.roomId)!;
    if (locked.currentVisit?.roomId !== room.id) {
      throw unprocessable("この部室に入室していません");
    }

    const exitedBy = isProxy
      ? (await getUserSummariesByIds(tx, [args.actor.id])).get(args.actor.id)!
      : locked.user;
    return exitLocked(tx, {
      visitId: locked.currentVisit.id,
      room,
      user: locked.user,
      exitedBy,
      source: isProxy ? "forced" : (args.source ?? "web"),
      now: args.now,
    });
  });
}

/** 手動で開室する（在室者がいない開室状態になる） */
export async function openRoom(db: Db, args: { roomId: number; actor: Actor; now: Date }) {
  if (!(await canOperateRoom(db, args.actor, args.roomId))) {
    throw forbidden("この部室の鍵の所持者または管理者のみ開室できます");
  }
  return db.transaction(async (tx) => {
    const locked = await lockUserAndRooms(tx, args.actor.id, [args.roomId]);
    const room = locked.rooms.get(args.roomId)!;
    if (await activeSessionOf(tx, room.id)) {
      throw unprocessable("この部室は既に開室しています");
    }
    await tx.insert(roomSessions).values({
      roomId: room.id,
      openedById: args.actor.id,
      openedAt: args.now,
      createdAt: args.now,
      updatedAt: args.now,
    });
    return [{ type: "room_opened", room, user: locked.user }] satisfies Array<RoomEvent>;
  });
}

/** 閉室する。在室者は全員退室になり、その部室のゲームもすべて終了する */
export async function closeRoom(db: Db, args: { roomId: number; actor: Actor; now: Date }) {
  if (!(await canOperateRoom(db, args.actor, args.roomId))) {
    throw forbidden("この部室の鍵の所持者または管理者のみ閉室できます");
  }
  return db.transaction(async (tx) => {
    const locked = await lockUserAndRooms(tx, args.actor.id, [args.roomId]);
    const room = locked.rooms.get(args.roomId)!;
    const session = await activeSessionOf(tx, room.id);
    if (!session) {
      throw unprocessable("この部室は開室していません");
    }

    await tx
      .update(roomVisits)
      .set({ exitedAt: args.now, source: "room_close", updatedAt: args.now })
      .where(and(eq(roomVisits.roomId, room.id), isNull(roomVisits.exitedAt)));
    await tx
      .update(roomSessions)
      .set({ closedAt: args.now, closedById: args.actor.id, updatedAt: args.now })
      .where(eq(roomSessions.id, session.id));
    const events: Array<RoomOperationEvent> = [
      { type: "room_closed", room, user: locked.user },
      ...(await endGamesInRoomLocked(tx, { room, endedById: args.actor.id, now: args.now })),
    ];
    return events;
  });
}

// ---------------------------------------------------------------------------
// 入退室履歴
// ---------------------------------------------------------------------------

export interface VisitLogEntry {
  type: "enter" | "exit";
  at: Date;
  room: RoomRef;
  user: UserSummary;
  /** 退室方法（退室のみ） */
  source: ExitSource | null;
}

/** 1回の滞在（入室から退室まで）。exitedAt が null なら在室中 */
export interface VisitRecord {
  room: RoomRef;
  user: UserSummary;
  enteredAt: Date;
  exitedAt: Date | null;
  /** 退室方法（退室済みのみ） */
  source: ExitSource | null;
}

/**
 * 指定日（JST）に入室または退室した滞在を返す。
 * - entries: 入室・退室ごとのエントリ（指定日の分のみ、新しい順）
 * - visits: 滞在ごとの記録（日をまたぐ滞在も入室・退室の両方の時刻を含む、新しい順）
 */
export async function getVisitLogs(
  db: Db,
  args: { dayStart: Date; dayEnd: Date; roomId?: number; userId?: number },
): Promise<{ entries: Array<VisitLogEntry>; visits: Array<VisitRecord> }> {
  const conditions = [
    sql`((${roomVisits.enteredAt} >= ${args.dayStart} and ${roomVisits.enteredAt} < ${args.dayEnd})
      or (${roomVisits.exitedAt} >= ${args.dayStart} and ${roomVisits.exitedAt} < ${args.dayEnd}))`,
  ];
  if (args.roomId) {
    conditions.push(eq(roomVisits.roomId, args.roomId));
  }
  if (args.userId) {
    conditions.push(eq(roomVisits.userId, args.userId));
  }

  const rows = await db
    .select({
      roomId: roomVisits.roomId,
      userId: roomVisits.userId,
      enteredAt: roomVisits.enteredAt,
      exitedAt: roomVisits.exitedAt,
      source: roomVisits.source,
    })
    .from(roomVisits)
    .where(and(...conditions));

  const roomMap = new Map((await listRooms(db)).map((r) => [r.id, r]));
  const usersById = await getUserSummariesByIds(db, [...new Set(rows.map((r) => r.userId))]);
  const inDay = (d: Date) => d >= args.dayStart && d < args.dayEnd;

  const entries: Array<VisitLogEntry> = [];
  const visits: Array<VisitRecord> = [];
  for (const row of rows) {
    const room = roomMap.get(row.roomId)!;
    const user = usersById.get(row.userId)!;
    visits.push({
      room,
      user,
      enteredAt: row.enteredAt,
      exitedAt: row.exitedAt,
      source: row.exitedAt ? (row.source as ExitSource) : null,
    });
    if (inDay(row.enteredAt)) {
      entries.push({ type: "enter", at: row.enteredAt, room, user, source: null });
    }
    if (row.exitedAt && inDay(row.exitedAt)) {
      entries.push({
        type: "exit",
        at: row.exitedAt,
        room,
        user,
        source: row.source as ExitSource,
      });
    }
  }
  return {
    entries: entries.sort((a, b) => b.at.getTime() - a.at.getTime()),
    visits: visits.sort((a, b) => b.enteredAt.getTime() - a.enteredAt.getTime()),
  };
}
