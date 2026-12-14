// ユーザー・ロール・権限
import { asc, eq, sql } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { roles, users } from "../db/schema.ts";

export const ROLES = ["admin", "manager", "member", "observer"] as const;
export type Role = (typeof ROLES)[number];

/** 操作を行うユーザー（権限判定に必要な最小限の情報） */
export interface Actor {
  id: number;
  role: Role | null;
}

/** 画面や通知に表示するユーザー情報 */
export interface UserSummary {
  id: number;
  displayName: string;
  username: string | null;
  avatarUrl: string | null;
  discordId: string | null;
}

export const isAdmin = (actor: Actor) => actor.role === "admin";
export const isAdminOrManager = (actor: Actor) =>
  actor.role === "admin" || actor.role === "manager";
/** 代理退室ができる（admin / manager / observer） */
export const canForceExit = (actor: Actor) => isAdminOrManager(actor) || actor.role === "observer";
/** 旧システムの仕様: manager は更新情報ページを利用できない */
export const canViewAppUpdates = (actor: Actor) => actor.role !== "manager";

export function toRole(name: string | null | undefined): Role | null {
  return ROLES.includes(name as Role) ? (name as Role) : null;
}

export function displayNameOf(user: { displayName: string | null; username: string | null }) {
  return user.displayName || user.username || "名前未設定";
}

const summaryColumns = {
  id: users.id,
  displayName: users.displayName,
  username: users.username,
  avatarUrl: users.avatarUrl,
  discordId: users.discordId,
};

function toSummary(row: {
  id: number;
  displayName: string | null;
  username: string | null;
  avatarUrl: string | null;
  discordId: string | null;
}): UserSummary {
  return { ...row, displayName: displayNameOf(row), avatarUrl: row.avatarUrl || null };
}

export async function findUserById(db: Db, id: number) {
  const [row] = await db
    .select({
      ...summaryColumns,
      role: roles.name,
      roleId: users.roleId,
      lastSyncedAt: users.lastSyncedAt,
    })
    .from(users)
    .leftJoin(roles, eq(roles.id, users.roleId))
    .where(eq(users.id, id));
  if (!row) {
    return null;
  }
  return {
    ...toSummary(row),
    role: toRole(row.role),
    roleId: row.roleId,
    lastSyncedAt: row.lastSyncedAt,
  };
}

export async function findUserByDiscordId(db: Db, discordId: string) {
  const [row] = await db.select({ id: users.id }).from(users).where(eq(users.discordId, discordId));
  return row ? findUserById(db, row.id) : null;
}

/** 鍵の譲渡先選択などに使うユーザー一覧（表示名順） */
export async function listUserSummaries(db: Db): Promise<Array<UserSummary>> {
  const rows = await db
    .select(summaryColumns)
    .from(users)
    .orderBy(sql`coalesce(nullif(${users.displayName}, ''), ${users.username})`, asc(users.id));
  return rows.map(toSummary);
}

export async function getUserSummariesByIds(db: Db, ids: Array<number>) {
  if (ids.length === 0) {
    return new Map<number, UserSummary>();
  }
  const rows = await db
    .select(summaryColumns)
    .from(users)
    .where(sql`${users.id} in ${ids}`);
  return new Map(rows.map((r) => [r.id, toSummary(r)]));
}

/** Discord から取得したプロフィール */
export interface DiscordProfile {
  discordId: string;
  username: string;
  globalName: string | null;
  avatarHash: string | null;
  guildNickname: string | null;
  guildRoles: Array<string>;
}

/**
 * Discord ログイン時にユーザーを作成または更新する。
 * - Discord のユーザーID（discord_id）で同一人物を判定するため、表示名が変わっても同じアカウントになる
 * - 表示名・アバターの算出方法は旧認証基盤（jyogi-auth）と同じ
 * - ADMIN_DISCORD_IDS に含まれるユーザーは admin になる（旧システムと同じ）
 */
export async function upsertDiscordUser(
  db: Db,
  profile: DiscordProfile,
  options: { adminDiscordIds: Array<string>; now: Date },
) {
  const displayName = profile.globalName || profile.username;
  const avatarUrl = profile.avatarHash
    ? `https://cdn.discordapp.com/avatars/${profile.discordId}/${profile.avatarHash}.png`
    : null;
  const isEnvAdmin = options.adminDiscordIds.includes(profile.discordId);

  return db.transaction(async (tx) => {
    const roleRows = await tx.select().from(roles);
    const roleIdOf = (name: Role) => roleRows.find((r) => r.name === name)?.id ?? null;

    const values = {
      username: profile.username,
      displayName,
      avatarUrl,
      guildNickname: profile.guildNickname,
      guildRoles: profile.guildRoles,
      lastSyncedAt: options.now,
      updatedAt: options.now,
    };
    const [row] = await tx
      .insert(users)
      .values({
        ...values,
        discordId: profile.discordId,
        roleId: roleIdOf(isEnvAdmin ? "admin" : "member"),
        createdAt: options.now,
      })
      .onConflictDoUpdate({
        target: users.discordId,
        set: isEnvAdmin ? { ...values, roleId: roleIdOf("admin") } : values,
      })
      .returning({ id: users.id });
    return row.id;
  });
}

/** Discord サーバーの所属情報だけを更新する（定期的な再確認用） */
export async function updateGuildMembership(
  db: Db,
  userId: number,
  data: { guildNickname: string | null; guildRoles: Array<string>; now: Date },
) {
  await db
    .update(users)
    .set({ guildNickname: data.guildNickname, guildRoles: data.guildRoles, lastSyncedAt: data.now })
    .where(eq(users.id, userId));
}
