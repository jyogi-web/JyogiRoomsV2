// ログイン・ログアウト（Discord OAuth2）
//
// 1. /auth/login で Discord の認可画面へリダイレクトする（scope: identify）
// 2. /auth/callback で Discord のユーザーIDを取得する（取得後、Discord のトークンはすぐ失効させる）
// 3. Bot トークンでじょぎ Discord サーバーへの所属を確認し、メンバーであればログインさせる
//
// 開発環境（APP_ENV=development かつ localhost）では、Discord を使わない開発用ログインを使える。
import { Hono } from "hono";
import type { Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { z } from "zod";
import {
  clearSessionCookie,
  createSession,
  findSessionUser,
  getSessionToken,
  revokeSession,
  setSessionCookie,
} from "../auth/session.ts";
import { exchangeCode, fetchCurrentUser, fetchGuildMember, revokeToken } from "../discord/rest.ts";
import { findUserById, listUserSummaries, upsertDiscordUser } from "../domain/users.ts";
import type { AppEnv } from "../env.ts";
import { adminDiscordIds, isDevelopment } from "../env.ts";
import { forbidden, notFound } from "../lib/errors.ts";
import { validate } from "../middleware.ts";
import { publicUser } from "./api.ts";
import { logError } from "../lib/log.ts";

const STATE_COOKIE = "jr_oauth_state";

/** ログイン後の遷移先として許可するのは同じサイト内のパスのみ（オープンリダイレクト対策） */
export function safeReturnTo(value: string | undefined | null) {
  if (!value || value.length > 1024) {
    return "/";
  }
  // 制御文字（タブ・改行など）はブラウザが URL から取り除くため、"/\t/evil.example" が "//evil.example" になる
  // oxlint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(value)) {
    return "/";
  }
  // 同じサイト内のパスとして解釈できることを確認する
  const base = "https://rooms.invalid";
  let parsed: URL;
  try {
    parsed = new URL(value, base);
  } catch {
    return "/";
  }
  if (parsed.origin !== base) {
    return "/";
  }
  if (
    !value.startsWith("/") ||
    value.startsWith("//") ||
    value.includes("\\") ||
    /[\r\n]/.test(value)
  ) {
    return "/";
  }
  if (value.startsWith("/auth/")) {
    return "/";
  }
  return value;
}

function redirectUri(c: Context<AppEnv>) {
  return `${new URL(c.req.url).origin}/auth/callback`;
}

function loginErrorRedirect(c: Context<AppEnv>, reason: "not_member" | "failed" | "config") {
  return c.redirect(`/login?error=${reason}`);
}

/** 開発用ログインを使えるか（本番では常に false） */
function devLoginAllowed(c: Context<AppEnv>) {
  const host = new URL(c.req.url).hostname;
  return isDevelopment(c.env) && ["localhost", "127.0.0.1"].includes(host);
}

export const authRoutes = new Hono<AppEnv>()
  .get("/login", async (c) => {
    const { DISCORD_CLIENT_ID: clientId } = c.env;
    if (!clientId || !c.env.DISCORD_CLIENT_SECRET) {
      // ローカル開発では Discord の設定がないため開発用ログインへ案内する
      return devLoginAllowed(c) ? c.redirect("/login?dev=1") : loginErrorRedirect(c, "config");
    }
    const state = crypto.randomUUID();
    const returnTo = safeReturnTo(c.req.query("return_to"));
    setCookie(c, STATE_COOKIE, JSON.stringify({ state, returnTo }), {
      path: "/auth",
      httpOnly: true,
      secure: new URL(c.req.url).protocol === "https:",
      sameSite: "Lax",
      maxAge: 600,
    });
    const url = new URL("https://discord.com/oauth2/authorize");
    url.search = new URLSearchParams({
      response_type: "code",
      client_id: clientId,
      scope: "identify",
      redirect_uri: redirectUri(c),
      state,
      prompt: "none",
    }).toString();
    return c.redirect(url.toString());
  })

  .get("/callback", async (c) => {
    const env = c.env;
    const saved = getCookie(c, STATE_COOKIE);
    deleteCookie(c, STATE_COOKIE, { path: "/auth" });
    let expected: { state: string; returnTo: string } | null = null;
    try {
      expected = saved ? JSON.parse(saved) : null;
    } catch {
      expected = null;
    }
    const code = c.req.query("code");
    if (!code || !expected || c.req.query("state") !== expected.state) {
      return loginErrorRedirect(c, "failed");
    }
    if (!env.DISCORD_CLIENT_SECRET || !env.DISCORD_BOT_TOKEN || !env.DISCORD_GUILD_ID) {
      return loginErrorRedirect(c, "config");
    }

    try {
      const credentials = {
        clientId: env.DISCORD_CLIENT_ID,
        clientSecret: env.DISCORD_CLIENT_SECRET,
      };
      const { access_token: accessToken } = await exchangeCode({
        ...credentials,
        code,
        redirectUri: redirectUri(c),
      });
      const discordUser = await fetchCurrentUser(accessToken);
      // Rooms は Discord のトークンを保存しないため、用が済んだら失効させる
      c.executionCtx.waitUntil(revokeToken({ ...credentials, token: accessToken }).catch(() => {}));

      const member = await fetchGuildMember(
        env.DISCORD_BOT_TOKEN,
        env.DISCORD_GUILD_ID,
        discordUser.id,
      );
      if (!member) {
        return loginErrorRedirect(c, "not_member");
      }

      const db = c.get("db");
      const now = new Date();
      const userId = await upsertDiscordUser(
        db,
        {
          discordId: discordUser.id,
          username: discordUser.username,
          globalName: discordUser.global_name,
          avatarHash: discordUser.avatar,
          guildNickname: member.nick,
          guildRoles: member.roles,
        },
        { adminDiscordIds: adminDiscordIds(env), now },
      );
      setSessionCookie(c, await createSession(db, userId, now));
      return c.redirect(expected.returnTo);
    } catch (error) {
      logError("Discord ログインに失敗しました", error);
      return loginErrorRedirect(c, "failed");
    }
  })

  .post("/logout", async (c) => {
    const token = getSessionToken(c);
    if (token) {
      const found = await findSessionUser(c.get("db"), token, new Date());
      if (found) {
        await revokeSession(c.get("db"), found.user.sessionId, new Date());
      }
    }
    clearSessionCookie(c);
    return c.json({ ok: true });
  })

  // ---------------------------------------------------------------- 開発用ログイン（ローカル専用）
  .get("/dev/users", async (c) => {
    if (!devLoginAllowed(c)) {
      throw notFound("Not Found");
    }
    const users = await listUserSummaries(c.get("db"));
    const detailed = await Promise.all(users.map((u) => findUserById(c.get("db"), u.id)));
    return c.json({
      users: detailed.flatMap((u) => (u ? [{ ...publicUser(u), role: u.role }] : [])),
    });
  })
  .post(
    "/dev/login",
    validate("json", z.object({ userId: z.number().int().positive() })),
    async (c) => {
      if (!devLoginAllowed(c)) {
        throw forbidden();
      }
      const user = await findUserById(c.get("db"), c.req.valid("json").userId);
      if (!user) {
        throw notFound("ユーザーが見つかりません");
      }
      setSessionCookie(c, await createSession(c.get("db"), user.id, new Date()));
      return c.json({ ok: true });
    },
  );
