// HTTP レベルのテスト（認証・権限・リーダーの API キー・CSRF・Discord の署名検証）
import { describe, expect, test } from "vite-plus/test";
import app from "../src/app.ts";
import type { Env } from "../src/env.ts";
import { InteractionType, ResponseType } from "../src/bot/types.ts";
import { TEST_DATABASE_URL, createUser, setupTestDb } from "./helpers.ts";

const db = setupTestDb();

function makeEnv(overrides: Partial<Env> = {}): Env {
  return {
    HYPERDRIVE: { connectionString: TEST_DATABASE_URL } as Env["HYPERDRIVE"],
    APP_ENV: "development",
    DISCORD_CLIENT_ID: "",
    DISCORD_GUILD_ID: "",
    READER_API_KEY: "reader-secret",
    ...overrides,
  };
}

/** Workers の ExecutionContext の代わり（waitUntil の処理を待てるようにする） */
function makeCtx() {
  const pending: Promise<unknown>[] = [];
  return {
    ctx: {
      waitUntil: (p: Promise<unknown>) => void pending.push(p),
      passThroughOnException: () => {},
      props: {},
    },
    settle: () => Promise.allSettled(pending),
  };
}

async function request(
  path: string,
  init: RequestInit = {},
  env = makeEnv(),
  origin = "http://localhost:8787",
) {
  const { ctx, settle } = makeCtx();
  const headers = new Headers(init.headers);
  if (init.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  if (init.method && init.method !== "GET" && !headers.has("Origin")) headers.set("Origin", origin);
  const response = await app.request(`${origin}${path}`, { ...init, headers }, env, ctx as never);
  await settle();
  return response;
}

/** 開発用ログインでセッション Cookie を得る */
async function login(userId: number) {
  const response = await request("/auth/dev/login", {
    method: "POST",
    body: JSON.stringify({ userId }),
  });
  expect(response.status).toBe(200);
  return response.headers.get("set-cookie")!.split(";")[0]!;
}

describe("ログイン", () => {
  test("ログインしていなければ API は 401 を返す", async () => {
    const response = await request("/api/me");
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: "ログインが必要です" });
  });

  test("開発用ログインは本番設定では使えない", async () => {
    const user = await createUser(db);
    const production = makeEnv({ APP_ENV: "production" });
    const response = await request(
      "/auth/dev/login",
      { method: "POST", body: JSON.stringify({ userId: user.id }) },
      production,
    );
    expect(response.status).toBe(403);
    expect((await request("/auth/dev/users", {}, production)).status).toBe(404);
  });

  test("開発用ログインは localhost 以外では使えない", async () => {
    const user = await createUser(db);
    const response = await request(
      "/auth/dev/login",
      { method: "POST", body: JSON.stringify({ userId: user.id }) },
      makeEnv(),
      "https://rooms.jyogi.net",
    );
    expect(response.status).toBe(403);
  });

  test("ログイン後は自分の情報を取得でき、ログアウトするとセッションは無効になる", async () => {
    const user = await createUser(db, { name: "テスト" });
    const cookie = await login(user.id);
    const me = await request("/api/me", { headers: { Cookie: cookie } });
    expect(me.status).toBe(200);
    expect(await me.json()).toMatchObject({ user: { id: user.id, displayName: "テスト" } });

    // 別の端末でログインしても、既存の端末のセッションは有効なまま
    const otherDevice = await login(user.id);
    expect((await request("/api/me", { headers: { Cookie: cookie } })).status).toBe(200);

    await request("/auth/logout", { method: "POST", headers: { Cookie: cookie } });
    expect((await request("/api/me", { headers: { Cookie: cookie } })).status).toBe(401);
    expect((await request("/api/me", { headers: { Cookie: otherDevice } })).status).toBe(200);
  });

  test("他サイトからの書き込みリクエストは拒否する（CSRF 対策）", async () => {
    const user = await createUser(db);
    const cookie = await login(user.id);
    const response = await request("/api/rooms/1/exit", {
      method: "POST",
      headers: {
        Cookie: cookie,
        Origin: "https://evil.example.com",
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: "",
    });
    expect(response.status).toBe(403);
  });

  test("ログイン後の遷移先は同じサイト内のパスに限る", async () => {
    const { safeReturnTo } = await import("../src/routes/auth.ts");
    expect(safeReturnTo("/reservations?month=2026-12")).toBe("/reservations?month=2026-12");
    expect(safeReturnTo("https://evil.example.com")).toBe("/");
    expect(safeReturnTo("//evil.example.com")).toBe("/");
    expect(safeReturnTo("/\\evil.example.com")).toBe("/");
    expect(safeReturnTo("/\t/evil.example.com")).toBe("/");
    expect(safeReturnTo("/%09/evil.example.com")).toBe("/%09/evil.example.com");
  });
});

describe("権限", () => {
  test("管理 API は admin / manager のみ。開発者向けの設定は admin のみ", async () => {
    const member = await login((await createUser(db)).id);
    const manager = await login((await createUser(db, { role: "manager" })).id);
    const admin = await login((await createUser(db, { role: "admin" })).id);

    expect((await request("/api/admin/users", { headers: { Cookie: member } })).status).toBe(403);
    expect((await request("/api/admin/users", { headers: { Cookie: manager } })).status).toBe(200);

    const patch = (cookie: string) =>
      request("/api/admin/settings", {
        method: "PATCH",
        headers: { Cookie: cookie },
        body: JSON.stringify({ statsEnabled: false }),
      });
    expect((await patch(manager)).status).toBe(403);
    expect((await patch(admin)).status).toBe(200);
  });

  test("manager は admin ロールを付与できない", async () => {
    const manager = await login((await createUser(db, { role: "manager" })).id);
    const target = await createUser(db);
    const response = await request(`/api/admin/users/${target.id}`, {
      method: "PATCH",
      headers: { Cookie: manager },
      body: JSON.stringify({ role: "admin" }),
    });
    expect(response.status).toBe(403);
  });

  test("Web の API は Discord ID を返さない", async () => {
    const cookie = await login((await createUser(db)).id);
    const body = JSON.stringify(
      await (await request("/api/users", { headers: { Cookie: cookie } })).json(),
    );
    expect(body).not.toContain("discordId");
  });
});

describe("学生証リーダー API", () => {
  const touch = (headers: Record<string, string>, env = makeEnv()) =>
    request(
      "/api/rooms/1/touch",
      { method: "POST", headers, body: JSON.stringify({ card_uid: "CARD1" }) },
      env,
    );

  test("API キーがない・誤っている場合は 401", async () => {
    await createUser(db, { cardUid: "CARD1" });
    expect((await touch({})).status).toBe(401);
    expect((await touch({ "X-Api-Key": "wrong" })).status).toBe(401);
    // サーバー側にキーが設定されていない場合も受け付けない
    expect((await touch({ "X-Api-Key": "" }, makeEnv({ READER_API_KEY: undefined }))).status).toBe(
      401,
    );
  });

  test("正しい API キーで旧システムと同じ形式の結果を返す（ログインは不要）", async () => {
    const user = await createUser(db, { cardUid: "CARD1", name: "タロウ" });
    const response = await touch({ "X-Api-Key": "reader-secret" });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      action: "enter",
      user: { id: user.id, display_name: "タロウ" },
      room: { id: 1, name: "第１部室" },
      timestamp: expect.stringMatching(/\+09:00$/),
    });
  });

  test("未登録の学生証は 422 とエラーメッセージを返す", async () => {
    const response = await touch({ "X-Api-Key": "reader-secret" });
    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({ error: "未登録のカードです" });
  });
});

describe("Discord Bot", () => {
  async function signedRequest(body: object, keyPair: CryptoKeyPair) {
    const text = JSON.stringify(body);
    const timestamp = String(Math.floor(Date.now() / 1000));
    const signature = Buffer.from(
      await crypto.subtle.sign(
        "Ed25519",
        keyPair.privateKey,
        new TextEncoder().encode(timestamp + text),
      ),
    ).toString("hex");
    return {
      text,
      headers: { "X-Signature-Ed25519": signature, "X-Signature-Timestamp": timestamp },
    };
  }

  test("署名が正しいリクエストのみ受け付ける", async () => {
    const keyPair = (await crypto.subtle.generateKey({ name: "Ed25519" }, true, [
      "sign",
      "verify",
    ])) as CryptoKeyPair;
    const publicKey = Buffer.from(await crypto.subtle.exportKey("raw", keyPair.publicKey)).toString(
      "hex",
    );
    const env = makeEnv({ DISCORD_PUBLIC_KEY: publicKey });

    const ping = await signedRequest({ type: InteractionType.PING }, keyPair);
    const ok = await request(
      "/interactions",
      { method: "POST", headers: ping.headers, body: ping.text },
      env,
    );
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ type: ResponseType.PONG });

    const tampered = await request(
      "/interactions",
      { method: "POST", headers: ping.headers, body: JSON.stringify({ type: 2 }) },
      env,
    );
    expect(tampered.status).toBe(401);
  });

  test("じょぎの Discord サーバー以外からのコマンドには応じない", async () => {
    const keyPair = await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"]);
    const publicKey = Buffer.from(await crypto.subtle.exportKey("raw", keyPair.publicKey)).toString(
      "hex",
    );
    const env = makeEnv({ DISCORD_PUBLIC_KEY: publicKey, DISCORD_GUILD_ID: "100" });
    for (const guild of [{ guild_id: "999" }, {}]) {
      const { text, headers } = await signedRequest(
        {
          id: "1",
          type: InteractionType.APPLICATION_COMMAND,
          token: "t",
          application_id: "a",
          data: { name: "status" },
          member: { user: { id: "123" } },
          ...guild,
        },
        keyPair,
      );
      const response = await request("/interactions", { method: "POST", headers, body: text }, env);
      const json = (await response.json()) as { data: { content?: string; embeds?: unknown } };
      expect(json.data.content).toContain("じょぎの Discord サーバーでのみ");
      expect(json.data.embeds).toBeUndefined();
    }
  });

  test("コマンドを実行して応答する（/status）", async () => {
    const keyPair = (await crypto.subtle.generateKey({ name: "Ed25519" }, true, [
      "sign",
      "verify",
    ])) as CryptoKeyPair;
    const publicKey = Buffer.from(await crypto.subtle.exportKey("raw", keyPair.publicKey)).toString(
      "hex",
    );
    const { text, headers } = await signedRequest(
      {
        id: "1",
        type: InteractionType.APPLICATION_COMMAND,
        token: "t",
        application_id: "a",
        data: { name: "status" },
        member: { user: { id: "123" } },
      },
      keyPair,
    );
    const response = await request(
      "/interactions",
      { method: "POST", headers, body: text },
      makeEnv({ DISCORD_PUBLIC_KEY: publicKey }),
    );
    const body = (await response.json()) as {
      type: number;
      data: { embeds: { title: string; description: string }[] };
    };
    expect(body.type).toBe(ResponseType.CHANNEL_MESSAGE);
    expect(body.data.embeds[0]!.title).toBe("🏠 部室状況");
    expect(body.data.embeds[0]!.description).toContain("第１部室");
  });
});

describe("更新情報", () => {
  test("全ロールが閲覧でき、作成・編集・削除は admin のみ", async () => {
    const body = JSON.stringify({
      title: "お知らせ",
      description: "本文",
      releasedOn: "2026-12-20",
    });
    for (const role of ["member", "observer", "manager"] as const) {
      const cookie = await login((await createUser(db, { role })).id);
      expect((await request("/api/app-updates", { headers: { Cookie: cookie } })).status).toBe(200);
      const created = await request("/api/admin/app-updates", {
        method: "POST",
        headers: { Cookie: cookie },
        body,
      });
      expect(created.status).toBe(403);
    }
    const admin = await login((await createUser(db, { role: "admin" })).id);
    expect(
      (
        await request("/api/admin/app-updates", {
          method: "POST",
          headers: { Cookie: admin },
          body,
        })
      ).status,
    ).toBe(201);
  });
});
