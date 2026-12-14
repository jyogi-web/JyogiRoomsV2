// ログインセッション
// - 端末ごとにセッションを作るため、PC とスマートフォンで同時にログインしていられる
// - Cookie にはランダムなトークンを保存し、DB にはその SHA-256 ハッシュのみを保存する
// - 30日間使われなければ失効する（使うたびに期限を延長するので、普段は再ログイン不要）
import { and, eq, gt, isNull } from "drizzle-orm";
import type { Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import type { Db } from "../db/client.ts";
import { roles, userSessions, users } from "../db/schema.ts";
import type { AppEnv } from "../env.ts";
import type { Role } from "../domain/users.ts";
import { displayNameOf, toRole } from "../domain/users.ts";

const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
/** 最終利用日時・有効期限の更新間隔（毎リクエストの書き込みを避ける） */
const RENEW_INTERVAL_MS = 24 * 60 * 60 * 1000;

export interface SessionUser {
  id: number;
  displayName: string;
  username: string | null;
  avatarUrl: string | null;
  discordId: string | null;
  role: Role | null;
  lastSyncedAt: Date | null;
  sessionId: number;
}

function randomToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
}

export async function hashToken(token: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function createSession(db: Db, userId: number, now: Date) {
  const token = randomToken();
  await db.insert(userSessions).values({
    userId,
    tokenHash: await hashToken(token),
    expiresAt: new Date(now.getTime() + SESSION_TTL_MS),
    lastUsedAt: now,
    createdAt: now,
    updatedAt: now,
  });
  return token;
}

/** セッションを検証してユーザーを返す。renewed が true なら Cookie の期限も延長すること */
export async function findSessionUser(
  db: Db,
  token: string,
  now: Date,
): Promise<{ user: SessionUser; renewed: boolean } | null> {
  const [row] = await db
    .select({
      sessionId: userSessions.id,
      lastUsedAt: userSessions.lastUsedAt,
      id: users.id,
      displayName: users.displayName,
      username: users.username,
      avatarUrl: users.avatarUrl,
      discordId: users.discordId,
      lastSyncedAt: users.lastSyncedAt,
      role: roles.name,
    })
    .from(userSessions)
    .innerJoin(users, eq(users.id, userSessions.userId))
    .leftJoin(roles, eq(roles.id, users.roleId))
    .where(
      and(
        eq(userSessions.tokenHash, await hashToken(token)),
        isNull(userSessions.revokedAt),
        gt(userSessions.expiresAt, now),
      ),
    );
  if (!row) {
    return null;
  }

  const renewed = now.getTime() - row.lastUsedAt.getTime() > RENEW_INTERVAL_MS;
  if (renewed) {
    await db
      .update(userSessions)
      .set({ lastUsedAt: now, expiresAt: new Date(now.getTime() + SESSION_TTL_MS), updatedAt: now })
      .where(eq(userSessions.id, row.sessionId));
  }

  return {
    renewed,
    user: {
      id: row.id,
      displayName: displayNameOf(row),
      username: row.username,
      avatarUrl: row.avatarUrl || null,
      discordId: row.discordId,
      role: toRole(row.role),
      lastSyncedAt: row.lastSyncedAt,
      sessionId: row.sessionId,
    },
  };
}

export async function revokeSession(db: Db, sessionId: number, now: Date) {
  await db
    .update(userSessions)
    .set({ revokedAt: now, updatedAt: now })
    .where(eq(userSessions.id, sessionId));
}

export async function revokeAllSessionsOf(db: Db, userId: number, now: Date) {
  await db
    .update(userSessions)
    .set({ revokedAt: now, updatedAt: now })
    .where(and(eq(userSessions.userId, userId), isNull(userSessions.revokedAt)));
}

// ---------------------------------------------------------------------------
// Cookie
// ---------------------------------------------------------------------------

/** HTTPS では __Host- 接頭辞付きの Secure Cookie を使う（ローカルの http では使えないため分ける） */
function cookieName(c: Context<AppEnv>) {
  return isSecure(c) ? "__Host-jr_session" : "jr_session";
}

function isSecure(c: Context<AppEnv>) {
  return new URL(c.req.url).protocol === "https:";
}

export function getSessionToken(c: Context<AppEnv>) {
  return getCookie(c, cookieName(c));
}

export function setSessionCookie(c: Context<AppEnv>, token: string) {
  setCookie(c, cookieName(c), token, {
    path: "/",
    httpOnly: true,
    secure: isSecure(c),
    sameSite: "Lax",
    maxAge: SESSION_TTL_MS / 1000,
  });
}

export function clearSessionCookie(c: Context<AppEnv>) {
  deleteCookie(c, cookieName(c), { path: "/", secure: isSecure(c) });
}
