// 部室の Wi-Fi に接続している部員の、Web からの入室
import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import type { SQLInputValue } from "node:sqlite";
import type { D1Database } from "@cloudflare/workers-types/index.ts";
import { beforeEach, expect, test } from "vite-plus/test";
import app from "../src/app.ts";
import { createSession } from "../src/auth/session.ts";
import { networkOf } from "../src/domain/room-networks.ts";
import type { Env } from "../src/env.ts";
import { TEST_DATABASE_URL, activeVisits, createUser, setupTestDb } from "./helpers.ts";

const db = setupTestDb();
const ROOM_IP = "192.0.2.10";
const OTHER_IP = "198.51.100.20";

/** 実際のマイグレーションを適用した SQLite で D1 を代用する */
function createD1() {
  const sqlite = new DatabaseSync(":memory:");
  const dir = new URL("../d1-migrations/", import.meta.url);
  for (const file of readdirSync(dir).sort()) {
    sqlite.exec(readFileSync(new URL(file, dir), "utf8"));
  }
  const prepare = (query: string, params: Array<SQLInputValue> = []) => ({
    bind: (...values: Array<SQLInputValue>) => prepare(query, values),
    all: async () => ({ results: sqlite.prepare(query).all(...params) }),
    run: async () => sqlite.prepare(query).run(...params),
  });
  const batch = async (statements: Array<{ run: () => Promise<unknown> }>) => {
    for (const statement of statements) await statement.run();
  };
  return { sqlite, d1: { prepare, batch } as unknown as D1Database };
}

let sqlite: DatabaseSync;
let env: Env;
beforeEach(() => {
  const created = createD1();
  sqlite = created.sqlite;
  env = {
    HYPERDRIVE: { connectionString: TEST_DATABASE_URL } as Env["HYPERDRIVE"],
    VIEW_LOGS_DB: created.d1,
    APP_ENV: "development",
    DISCORD_CLIENT_ID: "",
    DISCORD_GUILD_ID: "",
    READER_API_KEY: "reader-secret",
    WIFI_ENTRY_ENABLED: "true",
  };
});

async function request(
  method: string,
  path: string,
  headers: Record<string, string>,
  requestEnv = env,
) {
  const pending: Array<Promise<unknown>> = [];
  const response = await app.request(
    `http://localhost:8787/api${path}`,
    { method, headers },
    requestEnv,
    {
      waitUntil: (p: Promise<unknown>) => void pending.push(p),
      passThroughOnException: () => {},
      props: {},
    } as never,
  );
  await Promise.allSettled(pending);
  return response;
}

const report = (roomId: number, ip: string, options: { key?: string; env?: Env } = {}) =>
  request(
    "POST",
    `/rooms/${roomId}/network`,
    { "X-Api-Key": options.key ?? "reader-secret", "CF-Connecting-IP": ip },
    options.env,
  );

async function member() {
  const user = await createUser(db);
  const cookie = `jr_session=${await createSession(db, user.id, new Date())}`;
  const headers = (ip?: string): Record<string, string> => ({
    Origin: "http://localhost:8787",
    Cookie: cookie,
    ...(ip ? { "CF-Connecting-IP": ip } : {}),
  });
  return {
    id: user.id,
    roomIds: async (ip: string) => (await request("GET", "/wifi", headers(ip))).json(),
    enter: (roomId: number, ip?: string, requestEnv?: Env) =>
      request("POST", `/rooms/${roomId}/enter`, headers(ip), requestEnv),
    exit: (roomId: number, ip: string) => request("POST", `/rooms/${roomId}/exit`, headers(ip)),
  };
}

test("IPv6 は、同じルーターの端末で共通になる先頭64ビットで比べる", () => {
  expect(networkOf(ROOM_IP)).toBe(ROOM_IP);
  expect(networkOf("2001:db8:1:2:aaaa::1")).toBe(networkOf("2001:0DB8:1:2:b:c:d:e"));
  expect(networkOf("2001:db8::1")).toBe("2001:db8:0:0");
  expect(networkOf("2001:db8:1:2::1")).not.toBe(networkOf("2001:db8:1:3::1"));
});

test("部室と同じネットワークからだけ、その部室に入室できる", async () => {
  const user = await member();
  expect((await user.enter(1, ROOM_IP)).status).toBe(403);

  expect((await report(1, ROOM_IP)).status).toBe(200);
  expect((await report(2, OTHER_IP)).status).toBe(200);
  expect(await user.roomIds(ROOM_IP)).toEqual({ roomIds: [1] });

  expect((await user.enter(1, OTHER_IP)).status).toBe(403);
  expect((await user.enter(2, ROOM_IP)).status).toBe(403);
  expect((await user.enter(1)).status).toBe(403);
  expect(await activeVisits(db)).toEqual([]);

  expect((await user.enter(1, ROOM_IP)).status).toBe(200);
  expect(await activeVisits(db)).toEqual([{ roomId: 1, userId: user.id }]);

  // 学生証のタッチと違い、もう一度押しても退室にならない
  expect((await user.enter(1, ROOM_IP)).status).toBe(422);
  expect(await activeVisits(db)).toHaveLength(1);
});

test("最後の報告から5分を過ぎると入室できず、古い記録は次の報告で消える", async () => {
  const user = await member();
  await report(1, ROOM_IP);
  const seenAt = (minutesAgo: number) =>
    sqlite
      .prepare("UPDATE room_networks SET seen_at = ?")
      .run(new Date(Date.now() - minutesAgo * 60_000).toISOString());

  seenAt(6);
  expect((await user.enter(1, ROOM_IP)).status).toBe(403);
  await report(1, OTHER_IP);
  expect(sqlite.prepare("SELECT network FROM room_networks").all()).toEqual([
    { network: OTHER_IP },
  ]);
  seenAt(4);
  expect((await user.enter(1, OTHER_IP)).status).toBe(200);
});

test("入室後に Wi-Fi が切れても退室にならず、Wi-Fi の外からでも本人が退室できる", async () => {
  const user = await member();
  await report(1, ROOM_IP);
  expect((await user.enter(1, ROOM_IP)).status).toBe(200);
  const inside = [{ roomId: 1, userId: user.id }];

  // 部員がモバイル通信に切り替わる
  expect(await user.roomIds(OTHER_IP)).toEqual({ roomIds: [] });
  expect(await activeVisits(db)).toEqual(inside);

  // ルーターや Raspberry Pi が止まって報告が途絶え、別の IP アドレスで復帰する
  sqlite.prepare("UPDATE room_networks SET seen_at = ?").run("2020-01-01T00:00:00.000Z");
  await report(1, "203.0.113.30");
  expect(await user.roomIds(ROOM_IP)).toEqual({ roomIds: [] });
  expect(await activeVisits(db)).toEqual(inside);

  expect((await user.exit(1, OTHER_IP)).status).toBe(200);
  expect(await activeVisits(db)).toEqual([]);
});

test("学内 Wi-Fi からは、Raspberry Pi が誤ってつながっていても入室できない", async () => {
  const user = await member();
  const campus = "192.0.2.200";
  const campusV6 = "2001:db8:5:6::1";
  // 設定する前に学内 Wi-Fi から報告されていた場合も拒否する
  await report(1, campus);
  env = { ...env, WIFI_ENTRY_BLOCKED_IPS: `${campus}, ${campusV6}` };
  expect((await report(1, campus)).status).toBe(400);
  expect((await report(1, "2001:db8:5:6::99")).status).toBe(400);
  expect(await user.roomIds(campus)).toEqual({ roomIds: [] });
  expect((await user.enter(1, campus)).status).toBe(403);
  expect(await activeVisits(db)).toEqual([]);

  // 部室の Wi-Fi には影響しない
  expect((await report(1, ROOM_IP)).status).toBe(200);
  expect((await user.enter(1, ROOM_IP)).status).toBe(200);
});

test("固定の設定にあるネットワークからは、報告がなくても全部室に入室できる", async () => {
  const user = await member();
  const fixed = "203.0.113.30";
  env = { ...env, WIFI_ENTRY_FIXED_IPS: `${ROOM_IP}, ${fixed}`, WIFI_ENTRY_BLOCKED_IPS: ROOM_IP };
  expect(await user.roomIds(fixed)).toEqual({ roomIds: [1, 2, 3] });
  // 学内 Wi-Fi の設定を優先する
  expect(await user.roomIds(ROOM_IP)).toEqual({ roomIds: [] });
  expect(await user.roomIds(OTHER_IP)).toEqual({ roomIds: [] });
  expect((await user.enter(2, fixed)).status).toBe(200);
  expect(await activeVisits(db)).toMatchObject([{ roomId: 2, userId: user.id }]);
});

test("ログインしていなければ入室できず、API キーが正しくなければ報告できない", async () => {
  await report(1, ROOM_IP);
  const anonymous = await request("POST", "/rooms/1/enter", {
    Origin: "http://localhost:8787",
    "CF-Connecting-IP": ROOM_IP,
  });
  expect(anonymous.status).toBe(401);
  expect((await report(1, ROOM_IP, { key: "wrong" })).status).toBe(401);
});

test("報告では PostgreSQL に接続しない（毎分の報告で Neon を起動し続けないため）", async () => {
  const offline = {
    ...env,
    HYPERDRIVE: { connectionString: "postgres://localhost:1/none" } as Env["HYPERDRIVE"],
  };
  expect((await report(1, ROOM_IP, { env: offline })).status).toBe(200);
});

test("機能が無効な間は、部室のネットワークからでも入室できない", async () => {
  const user = await member();
  await report(1, ROOM_IP);
  const disabled = { ...env, WIFI_ENTRY_ENABLED: "false" };
  expect((await user.enter(1, ROOM_IP, disabled)).status).toBe(404);
  expect((await report(1, ROOM_IP, { env: disabled })).status).toBe(404);
  expect(await activeVisits(db)).toEqual([]);
});
