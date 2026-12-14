// 鍵の所持者管理
// 鍵の所持状況は入退室や部室間の移動とは独立している（入退室処理では keys を変更しない）
import { and, asc, desc, eq, isNull } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { keys, keyTransferLogs, users } from "../db/schema.ts";
import {
  PG_UNIQUE_VIOLATION,
  badRequest,
  forbidden,
  notFound,
  pgErrorCode,
  unprocessable,
} from "../lib/errors.ts";
import type { RoomRef } from "./rooms.ts";
import { findRoom, listRooms } from "./rooms.ts";
import type { Actor, UserSummary } from "./users.ts";
import { getUserSummariesByIds, isAdminOrManager } from "./users.ts";

export type KeyEvent =
  | { type: "key_transferred"; room: RoomRef; from: UserSummary; to: UserSummary }
  | { type: "key_assigned"; room: RoomRef; to: UserSummary }
  | { type: "key_unassigned"; room: RoomRef; from: UserSummary };

export interface RoomKeys {
  room: RoomRef;
  keys: Array<{ id: number; holder: UserSummary | null }>;
}

/** 全部室の鍵と所持者 */
export async function listKeys(db: Db): Promise<Array<RoomKeys>> {
  const [roomList, keyRows] = await Promise.all([
    listRooms(db),
    db
      .select({ id: keys.id, roomId: keys.roomId, userId: keys.userId })
      .from(keys)
      .orderBy(asc(keys.id)),
  ]);
  const usersById = await getUserSummariesByIds(db, [
    ...new Set(keyRows.flatMap((k) => (k.userId ? [k.userId] : []))),
  ]);
  return roomList.map((room) => ({
    room,
    keys: keyRows
      .filter((k) => k.roomId === room.id)
      .map((k) => ({ id: k.id, holder: k.userId ? (usersById.get(k.userId) ?? null) : null })),
  }));
}

async function loadUsers(db: Db, ids: Array<number>) {
  const map = await getUserSummariesByIds(db, ids);
  return ids.map((id) => {
    const user = map.get(id);
    if (!user) {
      throw notFound("ユーザーが見つかりません");
    }
    return user;
  });
}

function rethrowDuplicate(error: unknown): never {
  if (pgErrorCode(error) === PG_UNIQUE_VIOLATION) {
    throw unprocessable("このユーザーは既にこの部室の鍵を所持しています");
  }
  throw error;
}

/**
 * 鍵を譲渡する。
 * 一般部員は自分の鍵のみ、admin / manager は任意の所持者の鍵を代理で譲渡できる。
 */
export async function transferKey(
  db: Db,
  args: { roomId: number; fromUserId: number; toUserId: number; actor: Actor; now: Date },
): Promise<KeyEvent> {
  if (args.fromUserId !== args.actor.id && !isAdminOrManager(args.actor)) {
    throw forbidden();
  }
  if (args.fromUserId === args.toUserId) {
    throw badRequest("譲渡先に自分自身は指定できません");
  }

  const room = await findRoom(db, args.roomId);
  const [from, to] = await loadUsers(db, [args.fromUserId, args.toUserId]);
  try {
    await db.transaction(async (tx) => {
      const [key] = await tx
        .select({ id: keys.id })
        .from(keys)
        .where(and(eq(keys.roomId, room.id), eq(keys.userId, from.id)))
        .for("update");
      if (!key) {
        throw unprocessable("指定したユーザーはこの部室の鍵を所持していません");
      }

      const [already] = await tx
        .select({ id: keys.id })
        .from(keys)
        .where(and(eq(keys.roomId, room.id), eq(keys.userId, to.id)));
      if (already) {
        throw unprocessable("譲渡先のユーザーは既にこの部室の鍵を所持しています");
      }

      await tx.update(keys).set({ userId: to.id, updatedAt: args.now }).where(eq(keys.id, key.id));
      await tx.insert(keyTransferLogs).values({
        roomId: room.id,
        fromUserId: from.id,
        toUserId: to.id,
        createdAt: args.now,
        updatedAt: args.now,
      });
    });
  } catch (error) {
    rethrowDuplicate(error);
  }
  return { type: "key_transferred", room, from: from, to: to };
}

/** 未割り当ての鍵をユーザーに割り当てる（admin / manager） */
export async function assignKey(
  db: Db,
  args: { roomId: number; toUserId: number; actor: Actor; now: Date },
): Promise<KeyEvent> {
  if (!isAdminOrManager(args.actor)) {
    throw forbidden();
  }
  const room = await findRoom(db, args.roomId);
  const [to] = await loadUsers(db, [args.toUserId]);
  try {
    await db.transaction(async (tx) => {
      const [key] = await tx
        .select({ id: keys.id })
        .from(keys)
        .where(and(eq(keys.roomId, room.id), isNull(keys.userId)))
        .orderBy(asc(keys.id))
        .limit(1)
        .for("update");
      if (!key) {
        throw unprocessable("この部室には未割り当ての鍵がありません");
      }

      const [already] = await tx
        .select({ id: keys.id })
        .from(keys)
        .where(and(eq(keys.roomId, room.id), eq(keys.userId, to.id)));
      if (already) {
        throw unprocessable("このユーザーは既にこの部室の鍵を所持しています");
      }

      await tx.update(keys).set({ userId: to.id, updatedAt: args.now }).where(eq(keys.id, key.id));
    });
  } catch (error) {
    rethrowDuplicate(error);
  }
  return { type: "key_assigned", room, to: to };
}

/** 鍵の割り当てを解除する（admin / manager） */
export async function unassignKey(
  db: Db,
  args: { roomId: number; userId: number; actor: Actor; now: Date },
): Promise<KeyEvent> {
  if (!isAdminOrManager(args.actor)) {
    throw forbidden();
  }
  const room = await findRoom(db, args.roomId);
  const [from] = await loadUsers(db, [args.userId]);
  const updated = await db
    .update(keys)
    .set({ userId: null, updatedAt: args.now })
    .where(and(eq(keys.roomId, room.id), eq(keys.userId, from.id)))
    .returning({ id: keys.id });
  if (updated.length === 0) {
    throw unprocessable("指定したユーザーはこの部室の鍵を所持していません");
  }
  return { type: "key_unassigned", room, from: from };
}

/** 鍵の譲渡履歴（新しい順） */
export async function listKeyTransferLogs(db: Db, limit = 100) {
  const rows = await db
    .select({
      id: keyTransferLogs.id,
      roomId: keyTransferLogs.roomId,
      fromUserId: keyTransferLogs.fromUserId,
      toUserId: keyTransferLogs.toUserId,
      createdAt: keyTransferLogs.createdAt,
    })
    .from(keyTransferLogs)
    .orderBy(desc(keyTransferLogs.createdAt), desc(keyTransferLogs.id))
    .limit(limit);
  const roomMap = new Map((await listRooms(db)).map((r) => [r.id, r]));
  const usersById = await getUserSummariesByIds(db, [
    ...new Set(rows.flatMap((r) => [r.fromUserId, r.toUserId])),
  ]);
  return rows.map((r) => ({
    id: r.id,
    room: roomMap.get(r.roomId)!,
    from: usersById.get(r.fromUserId)!,
    to: usersById.get(r.toUserId)!,
    createdAt: r.createdAt,
  }));
}

/** 指定部室の鍵の所持者（通知のメンション用） */
export async function keyHoldersOf(db: Db, roomId: number): Promise<Array<UserSummary>> {
  const rows = await db
    .select({ userId: keys.userId })
    .from(keys)
    .innerJoin(users, eq(users.id, keys.userId))
    .where(eq(keys.roomId, roomId))
    .orderBy(asc(keys.id));
  const map = await getUserSummariesByIds(
    db,
    rows.map((r) => r.userId!),
  );
  return rows.map((r) => map.get(r.userId!)!);
}
