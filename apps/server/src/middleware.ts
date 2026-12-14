// 共通のミドルウェア（DB 接続・ログイン確認・エラー処理・入力検証）
import { zValidator } from "@hono/zod-validator";
import type { Context, ErrorHandler } from "hono";
import { createMiddleware } from "hono/factory";
import { HTTPException } from "hono/http-exception";
import type { ZodType } from "zod";
import { openDb } from "./db/client.ts";
import { fetchGuildMember } from "./discord/rest.ts";
import { updateGuildMembership } from "./domain/users.ts";
import type { AppEnv } from "./env.ts";
import { AppError } from "./lib/errors.ts";
import {
  clearSessionCookie,
  findSessionUser,
  getSessionToken,
  revokeAllSessionsOf,
  setSessionCookie,
} from "./auth/session.ts";
import { logError } from "./lib/log.ts";

/** Discord サーバーへの所属を確認し直す間隔 */
const MEMBERSHIP_CHECK_INTERVAL_MS = 10 * 60 * 1000;

/** リクエストごとに DB 接続を開き、レスポンス後に閉じる */
export const withDb = createMiddleware<AppEnv>(async (c, next) => {
  let connection: Awaited<ReturnType<typeof openDb>>;
  try {
    connection = await openDb(c.env.HYPERDRIVE.connectionString);
  } catch (error) {
    logError("DB への接続に失敗しました", error);
    throw new AppError(503, "データベースに接続できません。しばらくしてから再度お試しください");
  }
  c.set("db", connection.db);
  try {
    await next();
  } finally {
    c.executionCtx.waitUntil(connection.close().catch(() => {}));
  }
});

/**
 * ログインしていなければ 401 を返す。
 * 一定時間ごとに Discord サーバーへの所属を確認し、退会していればセッションを失効させる。
 */
export const requireUser = createMiddleware<AppEnv>(async (c, next) => {
  const token = getSessionToken(c);
  const db = c.get("db");
  const now = new Date();
  const found = token ? await findSessionUser(db, token, now) : null;
  if (!found) {
    if (token) {
      clearSessionCookie(c);
    }
    throw new AppError(401, "ログインが必要です");
  }
  const { user } = found;
  if (found.renewed) {
    setSessionCookie(c, token!);
  }

  const { DISCORD_BOT_TOKEN: botToken, DISCORD_GUILD_ID: guildId } = c.env;
  const stale =
    !user.lastSyncedAt ||
    now.getTime() - user.lastSyncedAt.getTime() > MEMBERSHIP_CHECK_INTERVAL_MS;
  if (stale && botToken && guildId && user.discordId) {
    try {
      const member = await fetchGuildMember(botToken, guildId, user.discordId);
      if (!member) {
        await revokeAllSessionsOf(db, user.id, now);
        clearSessionCookie(c);
        throw new AppError(401, "じょぎの Discord サーバーに参加していないため利用できません");
      }
      await updateGuildMembership(db, user.id, {
        guildNickname: member.nick,
        guildRoles: member.roles,
        now,
      });
    } catch (error) {
      if (error instanceof AppError) {
        throw error;
      }
      // Discord の障害時は、前回確認した情報のまま利用を続ける
      logError("Discord サーバーへの所属確認に失敗しました", error);
    }
  }

  c.set("user", user);
  await next();
});

export const errorHandler: ErrorHandler<AppEnv> = (error, c) => {
  if (error instanceof AppError) {
    return c.json({ error: error.message }, error.status);
  }
  // Hono 標準のミドルウェア（CSRF 対策など）が返すエラー
  if (error instanceof HTTPException) {
    return c.json(
      { error: error.status === 403 ? "この操作は許可されていません" : error.message },
      error.status,
    );
  }
  logError("予期しないエラー", error);
  return c.json({ error: "サーバーでエラーが発生しました。時間をおいて再度お試しください" }, 500);
};

/** 入力検証。不正な入力は 400 と最初のエラー内容を返す */
export function validate<T extends ZodType, Target extends "json" | "query" | "param">(
  target: Target,
  schema: T,
) {
  return zValidator(target, schema, (result, c: Context) => {
    if (!result.success) {
      const issue = result.error.issues[0];
      const path = issue?.path.join(".");
      return c.json({ error: `入力内容が正しくありません${path ? `（${path}）` : ""}` }, 400);
    }
  });
}
