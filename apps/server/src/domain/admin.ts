// 管理機能（ユーザー・ロール・設定・更新情報・施錠アナウンス）
import { asc, count, desc, eq, isNull, sql } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import {
  appUpdates,
  keys,
  nfcCards,
  roles,
  scheduledAnnouncements,
  settings,
  userSessions,
  users,
} from "../db/schema.ts";
import { badRequest, forbidden, notFound } from "../lib/errors.ts";
import type { Actor, Role } from "./users.ts";
import { displayNameOf, isAdmin, isAdminOrManager, toRole } from "./users.ts";

// ---------------------------------------------------------------------------
// ユーザー・ロール
// ---------------------------------------------------------------------------

export async function listRolesWithCounts(db: Db) {
  return db
    .select({ id: roles.id, name: roles.name, userCount: count(users.id) })
    .from(roles)
    .leftJoin(users, eq(users.roleId, roles.id))
    .groupBy(roles.id)
    .orderBy(asc(roles.name));
}

export async function listUsersForAdmin(db: Db) {
  const rows = await db
    .select({
      id: users.id,
      displayName: users.displayName,
      username: users.username,
      avatarUrl: users.avatarUrl,
      discordId: users.discordId,
      role: roles.name,
      lastSyncedAt: users.lastSyncedAt,
      createdAt: users.createdAt,
      hasCard: sql<boolean>`exists (select 1 from ${nfcCards} where ${nfcCards.userId} = ${users.id})`,
    })
    .from(users)
    .leftJoin(roles, eq(roles.id, users.roleId))
    .orderBy(asc(users.username), asc(users.id));
  return rows.map((r) => ({ ...r, displayName: displayNameOf(r), role: toRole(r.role) }));
}

export async function getUserDetailForAdmin(db: Db, userId: number, now: Date) {
  const [user] = (await listUsersForAdmin(db)).filter((u) => u.id === userId);
  if (!user) {
    throw notFound("ユーザーが見つかりません");
  }
  const [card] = await db
    .select({
      studentId: nfcCards.studentId,
      studentName: nfcCards.studentName,
      createdAt: nfcCards.createdAt,
    })
    .from(nfcCards)
    .where(eq(nfcCards.userId, userId));
  const keyRooms = await db
    .select({ roomId: keys.roomId })
    .from(keys)
    .where(eq(keys.userId, userId));
  const [sessions] = await db
    .select({ active: count() })
    .from(userSessions)
    .where(
      sql`${userSessions.userId} = ${userId} and ${userSessions.revokedAt} is null and ${userSessions.expiresAt} > ${now}`,
    );
  return {
    ...user,
    card: card ?? null,
    keyRoomIds: keyRooms.map((k) => k.roomId),
    activeSessionCount: sessions?.active ?? 0,
  };
}

/**
 * ユーザーのロールを変更する。
 * manager は admin ユーザーのロール変更や、admin ロールの付与ができない（旧システムと同じ）
 */
export async function changeUserRole(db: Db, args: { userId: number; role: Role; actor: Actor }) {
  if (!isAdminOrManager(args.actor)) {
    throw forbidden();
  }
  const [target] = await db
    .select({ role: roles.name })
    .from(users)
    .leftJoin(roles, eq(roles.id, users.roleId))
    .where(eq(users.id, args.userId));
  if (!target) {
    throw notFound("ユーザーが見つかりません");
  }
  if (!isAdmin(args.actor)) {
    if (target.role === "admin") {
      throw forbidden("管理者は開発者ユーザーのロールを変更できません");
    }
    if (args.role === "admin") {
      throw forbidden("管理者は開発者ロールを付与できません");
    }
  }
  const [role] = await db.select({ id: roles.id }).from(roles).where(eq(roles.name, args.role));
  if (!role) {
    throw badRequest("ロールが見つかりません");
  }
  await db.update(users).set({ roleId: role.id }).where(eq(users.id, args.userId));
}

/** ユーザーのログインセッションをすべて失効させる */
export async function revokeUserSessions(
  db: Db,
  args: { userId: number; actor: Actor; now: Date },
) {
  if (!isAdminOrManager(args.actor)) {
    throw forbidden();
  }
  await db
    .update(userSessions)
    .set({ revokedAt: args.now, updatedAt: args.now })
    .where(sql`${userSessions.userId} = ${args.userId} and ${isNull(userSessions.revokedAt)}`);
}

// ---------------------------------------------------------------------------
// 設定（1行のみ使用するテーブル）
// ---------------------------------------------------------------------------

export async function getSettings(db: Db) {
  const [row] = await db.select().from(settings).orderBy(asc(settings.id)).limit(1);
  return { statsEnabled: row?.statsEnabled ?? true };
}

export async function updateSettings(
  db: Db,
  args: { statsEnabled: boolean; actor: Actor; now: Date },
) {
  if (!isAdmin(args.actor)) {
    throw forbidden("この機能は開発者のみ利用できます");
  }
  const [row] = await db
    .select({ id: settings.id })
    .from(settings)
    .orderBy(asc(settings.id))
    .limit(1);
  if (row) {
    await db
      .update(settings)
      .set({ statsEnabled: args.statsEnabled, updatedAt: args.now })
      .where(eq(settings.id, row.id));
  } else {
    await db
      .insert(settings)
      .values({ statsEnabled: args.statsEnabled, createdAt: args.now, updatedAt: args.now });
  }
}

export const DEFAULT_ANNOUNCEMENT_MESSAGE =
  "🔒 **施錠のお知らせ**\n\n部室の施錠時間です!\n鍵持ちの部員は各部室が施錠されているか確認をお願いします。";

export interface Announcement {
  enabled: boolean;
  hour: number;
  minute: number;
  message: string;
}

export async function getAnnouncement(db: Db): Promise<Announcement> {
  const [row] = await db
    .select()
    .from(scheduledAnnouncements)
    .orderBy(asc(scheduledAnnouncements.id))
    .limit(1);
  return row
    ? { enabled: row.enabled, hour: row.hour, minute: row.minute, message: row.message }
    : { enabled: true, hour: 20, minute: 0, message: DEFAULT_ANNOUNCEMENT_MESSAGE };
}

export async function updateAnnouncement(
  db: Db,
  args: { value: Announcement; actor: Actor; now: Date },
) {
  if (!isAdminOrManager(args.actor)) {
    throw forbidden();
  }
  const { value } = args;
  if (!value.message.trim()) {
    throw badRequest("メッセージを入力してください");
  }
  const [row] = await db
    .select({ id: scheduledAnnouncements.id })
    .from(scheduledAnnouncements)
    .orderBy(asc(scheduledAnnouncements.id))
    .limit(1);
  if (row) {
    await db
      .update(scheduledAnnouncements)
      .set({ ...value, updatedAt: args.now })
      .where(eq(scheduledAnnouncements.id, row.id));
  } else {
    await db
      .insert(scheduledAnnouncements)
      .values({ ...value, createdAt: args.now, updatedAt: args.now });
  }
}

// ---------------------------------------------------------------------------
// 更新情報
// ---------------------------------------------------------------------------

export async function listAppUpdates(db: Db) {
  return db
    .select({
      id: appUpdates.id,
      title: appUpdates.title,
      description: appUpdates.description,
      releasedOn: appUpdates.releasedOn,
    })
    .from(appUpdates)
    .orderBy(desc(appUpdates.releasedOn), desc(appUpdates.id));
}

export interface AppUpdateInput {
  title: string;
  description: string;
  releasedOn: string;
}

function assertDeveloper(actor: Actor) {
  if (!isAdmin(actor)) {
    throw forbidden("この機能は開発者のみ利用できます");
  }
}

export async function createAppUpdate(
  db: Db,
  args: { value: AppUpdateInput; actor: Actor; now: Date },
) {
  assertDeveloper(args.actor);
  const [row] = await db
    .insert(appUpdates)
    .values({ ...args.value, createdAt: args.now, updatedAt: args.now })
    .returning({ id: appUpdates.id });
  return row.id;
}

export async function updateAppUpdate(
  db: Db,
  args: { id: number; value: AppUpdateInput; actor: Actor; now: Date },
) {
  assertDeveloper(args.actor);
  const updated = await db
    .update(appUpdates)
    .set({ ...args.value, updatedAt: args.now })
    .where(eq(appUpdates.id, args.id))
    .returning({ id: appUpdates.id });
  if (updated.length === 0) {
    throw notFound("更新情報が見つかりません");
  }
}

export async function deleteAppUpdate(db: Db, args: { id: number; actor: Actor }) {
  assertDeveloper(args.actor);
  const deleted = await db
    .delete(appUpdates)
    .where(eq(appUpdates.id, args.id))
    .returning({ id: appUpdates.id });
  if (deleted.length === 0) {
    throw notFound("更新情報が見つかりません");
  }
}
