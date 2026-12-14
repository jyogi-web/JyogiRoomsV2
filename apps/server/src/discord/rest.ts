// Discord REST API の呼び出し
const API_BASE = "https://discord.com/api/v10";
const TIMEOUT_MS = 5000;

export class DiscordApiError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "DiscordApiError";
    this.status = status;
  }
}

async function request(path: string, init: RequestInit & { botToken?: string; bearer?: string }) {
  const headers = new Headers(init.headers);
  if (init.botToken) {
    headers.set("Authorization", `Bot ${init.botToken}`);
  }
  if (init.bearer) {
    headers.set("Authorization", `Bearer ${init.bearer}`);
  }
  const response = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers,
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) {
    // レスポンス本文にトークンは含まれないが、念のため先頭だけ記録する
    const body = (await response.text()).slice(0, 300);
    throw new DiscordApiError(
      response.status,
      `Discord API ${path} -> ${response.status}: ${body}`,
    );
  }
  return response;
}

export async function postChannelMessage(botToken: string, channelId: string, body: unknown) {
  await request(`/channels/${channelId}/messages`, {
    method: "POST",
    botToken,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

export interface DiscordUser {
  id: string;
  username: string;
  global_name: string | null;
  avatar: string | null;
}

export interface GuildMember {
  nick: string | null;
  roles: Array<string>;
}

/** OAuth2 の認可コードをアクセストークンに交換する */
export async function exchangeCode(args: {
  clientId: string;
  clientSecret: string;
  code: string;
  redirectUri: string;
}) {
  const response = await request("/oauth2/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code: args.code,
      redirect_uri: args.redirectUri,
      client_id: args.clientId,
      client_secret: args.clientSecret,
    }),
  });
  return (await response.json()) as { access_token: string };
}

/** 取得し終えたアクセストークンを失効させる（Rooms は Discord のトークンを保存しない） */
export async function revokeToken(args: { clientId: string; clientSecret: string; token: string }) {
  await request("/oauth2/token/revoke", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      token: args.token,
      token_type_hint: "access_token",
      client_id: args.clientId,
      client_secret: args.clientSecret,
    }),
  });
}

export async function fetchCurrentUser(accessToken: string) {
  const response = await request("/users/@me", { bearer: accessToken });
  return (await response.json()) as DiscordUser;
}

/**
 * Bot トークンでサーバーのメンバー情報を取得する。メンバーでなければ null。
 * （この API は特権インテントを必要としない）
 */
export async function fetchGuildMember(botToken: string, guildId: string, userId: string) {
  try {
    const response = await request(`/guilds/${guildId}/members/${userId}`, { botToken });
    const member = (await response.json()) as { nick?: string | null; roles?: Array<string> };
    return { nick: member.nick ?? null, roles: member.roles ?? [] } satisfies GuildMember;
  } catch (error) {
    if (error instanceof DiscordApiError && error.status === 404) {
      return null;
    }
    throw error;
  }
}

/** Interaction の応答を後から編集する（3秒以内に応答できなかった場合） */
export async function editOriginalResponse(
  applicationId: string,
  interactionToken: string,
  body: unknown,
) {
  await request(`/webhooks/${applicationId}/${interactionToken}/messages/@original`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}
