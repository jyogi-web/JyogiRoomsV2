// HTTP レベルのテスト（認証・権限・リーダーの API キー・CSRF・Discord の署名検証）
import { describe, expect, test } from "vite-plus/test";
import app from "../src/app.ts";
import type { Env } from "../src/env.ts";
import { EPHEMERAL, InteractionType, OptionType, ResponseType } from "../src/bot/types.ts";
import { eq } from "drizzle-orm";
import { roomVisits } from "../src/db/schema.ts";
import { createGame, getGameStatus } from "../src/domain/games.ts";
import { keyHoldersOf } from "../src/domain/keys.ts";
import { createReservation, listUpcomingReservations } from "../src/domain/reservations.ts";
import { currentVisitOf, enterRoom } from "../src/domain/rooms.ts";
import { findUserById } from "../src/domain/users.ts";
import { DAY_MS, jstDateString } from "../src/lib/time.ts";
import { TEST_DATABASE_URL, createUser, giveKey, setupTestDb } from "./helpers.ts";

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

describe("ゲーム状況 API", () => {
  test("ログインしていなければ閲覧も操作もできない", async () => {
    for (const [method, path] of [
      ["GET", "/api/games/status"],
      ["GET", "/api/games/history"],
      ["POST", "/api/games/sessions"],
      ["POST", "/api/games/sessions/1/join"],
      ["POST", "/api/games/sessions/1/end"],
    ]) {
      const body = method === "POST" ? JSON.stringify({ gameId: 1 }) : undefined;
      expect((await request(path!, { method, body })).status).toBe(401);
    }
  });

  test("登録・開始・参加・終了ができ、履歴に残る。関係のない人は終了できない", async () => {
    const [a, b, other] = [await createUser(db), await createUser(db), await createUser(db)];
    const now = new Date();
    for (const user of [a, b]) {
      await enterRoom(db, { roomId: 2, userId: user.id, source: "web", now });
    }
    const cookies = new Map<number, string>();
    for (const user of [a, b, other]) {
      cookies.set(user.id, await login(user.id));
    }
    const send = async (userId: number, method: string, path: string, body?: object) => {
      const response = await request(`/api/games${path}`, {
        method,
        headers: { Cookie: cookies.get(userId)! },
        body: body && JSON.stringify(body),
      });
      return { status: response.status, body: (await response.json()) as any };
    };

    const created = await send(a.id, "POST", "/titles", { name: "スマブラSP" });
    expect(created.status).toBe(201);
    const duplicate = await send(b.id, "POST", "/titles", { name: "スマブラ sp" });
    expect(duplicate).toMatchObject({
      status: 409,
      body: { error: expect.stringContaining("「スマブラSP」") },
    });

    const gameId = created.body.game.id;
    expect((await send(other.id, "POST", "/sessions", { gameId })).status).toBe(422);
    expect((await send(a.id, "POST", "/sessions", { gameId })).status).toBe(200);
    const status = await send(b.id, "GET", "/status");
    expect(JSON.stringify(status.body)).not.toContain("discordId");
    const session = status.body.sessions[0];
    expect(session).toMatchObject({ isJoined: false, canManage: false });
    expect((await send(b.id, "POST", `/sessions/${session.id}/join`)).status).toBe(200);
    expect((await send(other.id, "POST", `/sessions/${session.id}/end`)).status).toBe(403);
    expect((await send(b.id, "POST", `/sessions/${session.id}/end`)).status).toBe(200);
    const history = await send(other.id, "GET", "/history");
    expect(history.body.sessions).toHaveLength(1);
    expect(history.body.sessions[0].participants).toHaveLength(2);
    expect((await send(a.id, "PATCH", `/titles/${gameId}`, { hidden: true })).status).toBe(403);
  });
});

describe("来室予定 API", () => {
  test("ログインした部員が登録・閲覧でき、本人以外は変更・削除できない", async () => {
    const [user, other] = [await createUser(db), await createUser(db)];
    const date = jstDateString(new Date());
    const query = `?from=${date}&to=${jstDateString(new Date(Date.now() + DAY_MS))}`;
    expect((await request(`/api/visit-plans${query}`)).status).toBe(401);

    const [mine, others] = [await login(user.id), await login(other.id)];
    const send = (cookie: string, method: string, path: string, body?: object) =>
      request(`/api/visit-plans${path}`, {
        method,
        headers: { Cookie: cookie },
        body: body && JSON.stringify(body),
      });
    const time = { slots: [2, 4], openEnded: true };
    expect((await send(mine, "POST", "", { date, roomId: 2, ...time })).status).toBe(201);

    const response = await send(others, "GET", query);
    const text = await response.text();
    expect(text).not.toContain("discordId");
    const { plans } = JSON.parse(text) as { plans: Array<{ id: number }> };
    expect(plans).toMatchObject([{ ...time, date, canEdit: false, user: { id: user.id } }]);
    const path = `/${plans[0]!.id}`;
    expect((await send(others, "PATCH", path, time)).status).toBe(403);
    expect((await send(others, "DELETE", path)).status).toBe(403);
    expect((await send(mine, "PATCH", path, { slots: [], openEnded: false })).status).toBe(400);
    expect((await send(mine, "DELETE", path)).status).toBe(200);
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

  describe("予約の取り消し・変更（/cancel /edit）", () => {
    interface InteractionResponse {
      type: number;
      data: {
        content?: string;
        flags?: number;
        components?: Array<{ components: Array<{ custom_id: string }> }>;
        choices?: Array<{ name: string; value: number }>;
      };
    }

    async function setup(overrides: Partial<Env> = {}) {
      const keyPair = (await crypto.subtle.generateKey({ name: "Ed25519" }, true, [
        "sign",
        "verify",
      ])) as CryptoKeyPair;
      const publicKey = Buffer.from(
        await crypto.subtle.exportKey("raw", keyPair.publicKey),
      ).toString("hex");
      const env = makeEnv({ DISCORD_PUBLIC_KEY: publicKey, ...overrides });
      return async (
        discordId: string,
        type: number,
        data: object,
        extra: object = {},
      ): Promise<InteractionResponse> => {
        const { text, headers } = await signedRequest(
          {
            id: "1",
            type,
            token: "t",
            application_id: "a",
            data,
            member: { user: { id: discordId } },
            ...extra,
          },
          keyPair,
        );
        const response = await request(
          "/interactions",
          { method: "POST", headers, body: text },
          env,
        );
        return (await response.json()) as InteractionResponse;
      };
    }

    /** 明日の予約を作り、予約者の Discord ID を返す */
    async function reserve(userId: number, startTime: string, endTime: string) {
      const event = await createReservation(db, {
        userId,
        input: {
          date: jstDateString(new Date(Date.now() + DAY_MS)),
          startTime,
          endTime,
          purpose: "勉強会",
        },
        notifyKeyHolders: false,
        now: new Date(),
      });
      return event.reservation;
    }

    const discordIdOf = async (userId: number) => (await findUserById(db, userId))!.discordId!;

    const reservationOption = (value: number | string, focused = false) => ({
      name: "reservation",
      type: OptionType.INTEGER,
      value,
      ...(focused ? { focused } : {}),
    });

    test("候補には自分の予約だけが出て、admin / manager には全員の予約が出る", async () => {
      const interact = await setup();
      const owner = await createUser(db);
      const other = await createUser(db, { name: "他の部員" });
      const manager = await createUser(db, { role: "manager" });
      const own = await reserve(owner.id, "10:00", "11:00");
      const others = await reserve(other.id, "13:00", "14:00");

      const autocomplete = async (userId: number) => {
        const body = await interact(
          await discordIdOf(userId),
          InteractionType.APPLICATION_COMMAND_AUTOCOMPLETE,
          {
            name: "cancel",
            options: [reservationOption("", true)],
          },
        );
        expect(body.type).toBe(ResponseType.AUTOCOMPLETE_RESULT);
        return body.data.choices!;
      };
      expect((await autocomplete(owner.id)).map((c) => c.value)).toEqual([own.id]);
      const all = await autocomplete(manager.id);
      expect(all.map((c) => c.value)).toEqual([own.id, others.id]);
      expect(all[1]!.name).toContain("他の部員");
    });

    test("じょぎの Discord サーバー以外からの候補の要求やボタンの操作には応じない", async () => {
      const interact = await setup({ DISCORD_GUILD_ID: "100" });
      const owner = await createUser(db);
      const reservation = await reserve(owner.id, "10:00", "11:00");
      const discordId = await discordIdOf(owner.id);

      const autocomplete = await interact(
        discordId,
        InteractionType.APPLICATION_COMMAND_AUTOCOMPLETE,
        { name: "cancel", options: [reservationOption("", true)] },
        { guild_id: "999" },
      );
      expect(autocomplete.data.choices).toEqual([]);
      const button = await interact(
        discordId,
        InteractionType.MESSAGE_COMPONENT,
        { custom_id: `reservation-cancel:${reservation.id}`, component_type: 2 },
        { guild_id: "999" },
      );
      expect(button.data.content).toContain("じょぎの Discord サーバーでのみ");
      expect(await listUpcomingReservations(db, { now: new Date(), limit: 10 })).toHaveLength(1);
    });

    test("確認のボタンを押すと取り消され、他の部員が押しても取り消されない", async () => {
      const interact = await setup();
      const owner = await createUser(db);
      const other = await createUser(db);
      const reservation = await reserve(owner.id, "10:00", "11:00");

      const confirm = await interact(
        await discordIdOf(owner.id),
        InteractionType.APPLICATION_COMMAND,
        {
          name: "cancel",
          options: [reservationOption(reservation.id)],
        },
      );
      expect(confirm.type).toBe(ResponseType.CHANNEL_MESSAGE);
      expect(confirm.data.flags).toBe(EPHEMERAL);
      expect(confirm.data.content).toContain("取り消しますか");
      const customId = confirm.data.components![0]!.components[0]!.custom_id;

      const press = (discordId: string) =>
        interact(discordId, InteractionType.MESSAGE_COMPONENT, {
          custom_id: customId,
          component_type: 2,
        });
      const denied = await press(await discordIdOf(other.id));
      expect(denied.type).toBe(ResponseType.UPDATE_MESSAGE);
      expect(denied.data.content).toContain("他のユーザーの予約");
      expect(await listUpcomingReservations(db, { now: new Date(), limit: 10 })).toHaveLength(1);

      const done = await press(await discordIdOf(owner.id));
      expect(done.type).toBe(ResponseType.UPDATE_MESSAGE);
      expect(done.data.content).toContain("予約を取り消しました");
      expect(done.data.components).toEqual([]);
      expect(await listUpcomingReservations(db, { now: new Date(), limit: 10 })).toEqual([]);

      // 取り消し済みの予約のボタンをもう一度押した場合
      expect((await press(await discordIdOf(owner.id))).data.content).toContain(
        "予約が見つかりません",
      );
    });

    test("/edit は指定した項目だけを変更する", async () => {
      const interact = await setup();
      const owner = await createUser(db);
      const reservation = await reserve(owner.id, "10:00", "11:00");

      const body = await interact(
        await discordIdOf(owner.id),
        InteractionType.APPLICATION_COMMAND,
        {
          name: "edit",
          options: [
            reservationOption(reservation.id),
            { name: "end", type: OptionType.STRING, value: "12:30" },
          ],
        },
      );
      expect(body.data.flags).toBe(EPHEMERAL);
      expect(body.data.content).toContain("予約を変更しました");
      const [updated] = await listUpcomingReservations(db, { now: new Date(), limit: 10 });
      expect(updated).toMatchObject({
        startAt: reservation.startAt,
        endAt: new Date(reservation.startAt.getTime() + 150 * 60_000),
        purpose: "勉強会",
      });
    });

    test("/exit は本人を入室中の部室から退室させ、退室方法を Discord と記録する", async () => {
      const interact = await setup();
      const user = await createUser(db);
      const discordId = await discordIdOf(user.id);
      const exit = () => interact(discordId, InteractionType.APPLICATION_COMMAND, { name: "exit" });

      expect((await exit()).data.content).toContain("入室していません");

      await enterRoom(db, { roomId: 2, userId: user.id, source: "nfc", now: new Date() });
      const body = await exit();
      expect(body.data.flags).toBe(EPHEMERAL);
      expect(body.data.content).toContain("第２部室から退室しました");
      expect(body.data.content).toContain("閉室");
      expect(await currentVisitOf(db, user.id)).toBeNull();
      const [visit] = await db
        .select({ source: roomVisits.source })
        .from(roomVisits)
        .where(eq(roomVisits.userId, user.id));
      expect(visit!.source).toBe("discord");
    });

    test("/game で開始・確認・終了ができ、通知のボタンを押すと本人が参加する", async () => {
      const send = await setup();
      const [a, b] = [await createUser(db), await createUser(db)];
      const [aId, bId] = [await discordIdOf(a.id), await discordIdOf(b.id)];
      const now = new Date();
      const game = await createGame(db, { name: "スマブラSP", actor: a, now });
      await createGame(db, { name: "桃太郎電鉄", actor: a, now });
      const command = (user: string, name: string, options: object[] = [], type = 2) =>
        send(user, type, {
          name: "game",
          options: [{ name, type: OptionType.SUB_COMMAND, options }],
        });
      const gameOption = { name: "game", type: OptionType.INTEGER };

      const candidates = await command(
        aId,
        "start",
        [{ ...gameOption, value: "ｽﾏﾌﾞﾗ", focused: true }],
        InteractionType.APPLICATION_COMMAND_AUTOCOMPLETE,
      );
      expect(candidates.data.choices).toEqual([{ name: "スマブラSP", value: game.id }]);

      const start = () => command(aId, "start", [{ ...gameOption, value: game.id }]);
      expect((await start()).data.content).toContain("入室中の人だけ");
      await enterRoom(db, { roomId: 2, userId: a.id, source: "web", now });
      const started = await start();
      expect(started.data.content).toContain("「スマブラSP」を開始しました");
      expect(started.data.flags).toBe(EPHEMERAL);

      // 状況は全員に表示し、参加のボタンを付ける
      const status = await command(bId, "now");
      expect(status.data.flags).toBeUndefined();
      const customId = status.data.components![0]!.components[0]!.custom_id;
      const press = () => send(bId, InteractionType.MESSAGE_COMPONENT, { custom_id: customId });

      // ボタンのあるメッセージは書き換えず、押した人にだけ結果を返す
      const refused = await press();
      expect(refused.type).toBe(ResponseType.CHANNEL_MESSAGE);
      expect(refused.data.flags).toBe(EPHEMERAL);
      expect(refused.data.content).toContain("入室中の人だけ");
      await enterRoom(db, { roomId: 2, userId: b.id, source: "web", now });
      expect((await press()).data.content).toContain("「スマブラSP」に参加しました");
      expect((await getGameStatus(db, now)).sessions[0]!.participants).toHaveLength(2);

      expect((await command(aId, "leave")).data.content).toContain("抜けました");
      expect((await command(bId, "end")).data.content).toContain("終了しました");
      expect((await getGameStatus(db, now)).sessions).toEqual([]);
      expect((await press()).data.content).toContain("既に終了しています");
    });

    test("/give は確認のボタンで自分の鍵を渡し、他の部員が押しても渡されない", async () => {
      const interact = await setup();
      const holder = await createUser(db);
      const receiver = await createUser(db, { name: "受け取る部員" });
      const other = await createUser(db);
      const give = async (userId: number, options: Array<object>) =>
        interact(await discordIdOf(userId), InteractionType.APPLICATION_COMMAND, {
          name: "give",
          options,
        });
      const to = { name: "to", type: OptionType.USER, value: await discordIdOf(receiver.id) };
      const holdersOf = async (roomId: number) => (await keyHoldersOf(db, roomId)).map((u) => u.id);

      expect((await give(holder.id, [to])).data.content).toContain("鍵を持っていません");

      // 鍵が1つなら部室を省略できる。複数なら部室の指定が必要
      await giveKey(db, 2, holder.id);
      const confirm = await give(holder.id, [to]);
      expect(confirm.data.flags).toBe(EPHEMERAL);
      expect(confirm.data.content).toContain("第２部室");
      await giveKey(db, 3, holder.id);
      expect((await give(holder.id, [to])).data.content).toContain("`room` で部室を指定");

      const press = async (userId: number) =>
        interact(await discordIdOf(userId), InteractionType.MESSAGE_COMPONENT, {
          custom_id: confirm.data.components![0]!.components[0]!.custom_id,
          component_type: 2,
        });
      expect((await press(other.id)).data.content).toContain("鍵を渡せませんでした");
      expect(await holdersOf(2)).toEqual([holder.id]);

      const done = await press(holder.id);
      expect(done.type).toBe(ResponseType.UPDATE_MESSAGE);
      expect(done.data.content).toContain("渡しました");
      expect(await holdersOf(2)).toEqual([receiver.id]);
      expect(await holdersOf(3)).toEqual([holder.id]);

      // 渡した後にもう一度押しても、二重に渡されない
      expect((await press(holder.id)).data.content).toContain("鍵を渡せませんでした");
      expect(await holdersOf(2)).toEqual([receiver.id]);
    });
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
