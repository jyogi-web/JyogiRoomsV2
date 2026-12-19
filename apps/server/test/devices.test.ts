// 部室の Wi-Fi への接続確認と、Web からの入室
import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import type { SQLInputValue } from "node:sqlite";
import type { D1Database } from "@cloudflare/workers-types/index.ts";
import { beforeEach, describe, expect, test } from "vite-plus/test";
import app from "../src/app.ts";
import { createSession } from "../src/auth/session.ts";
import { normalizeMacAddress } from "../src/domain/devices.ts";
import type { Env } from "../src/env.ts";
import { TEST_DATABASE_URL, activeVisits, createUser, setupTestDb } from "./helpers.ts";

const db = setupTestDb();
const MAC = "a2:b3:c4:d5:e6:f7";
const OTHER_MAC = "a2:b3:c4:d5:e6:00";

/** 実際のマイグレーションを適用した SQLite で D1 を代用する */
function createD1() {
  const sqlite = new DatabaseSync(":memory:");
  const dir = new URL("../d1-migrations/", import.meta.url);
  for (const file of readdirSync(dir).sort()) {
    sqlite.exec(readFileSync(new URL(file, dir), "utf8"));
  }
  const prepare = (query: string, params: Array<SQLInputValue> = []) => ({
    bind: (...values: Array<SQLInputValue>) => prepare(query, values),
    first: async () => sqlite.prepare(query).get(...params) ?? null,
    all: async () => ({ results: sqlite.prepare(query).all(...params) }),
    run: async () => sqlite.prepare(query).run(...params),
  });
  const batch = async (statements: Array<{ run: () => Promise<unknown> }>) => {
    sqlite.exec("BEGIN");
    try {
      for (const statement of statements) await statement.run();
      sqlite.exec("COMMIT");
    } catch (error) {
      sqlite.exec("ROLLBACK");
      throw error;
    }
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
  options: { headers?: Record<string, string>; body?: unknown; env?: Env } = {},
) {
  const pending: Array<Promise<unknown>> = [];
  const response = await app.request(
    `http://localhost:8787/api${path}`,
    {
      method,
      headers: {
        "Content-Type": "application/json",
        Origin: "http://localhost:8787",
        ...options.headers,
      },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    },
    options.env ?? env,
    {
      waitUntil: (p: Promise<unknown>) => void pending.push(p),
      passThroughOnException: () => {},
      props: {},
    } as never,
  );
  await Promise.allSettled(pending);
  return response;
}

const report = (roomId: number, macs: Array<string>, key = "reader-secret", e = env) =>
  request("POST", `/rooms/${roomId}/devices`, {
    headers: { "X-Api-Key": key },
    body: { mac_addresses: macs },
    env: e,
  });

async function member() {
  const user = await createUser(db);
  const token = await createSession(db, user.id, new Date());
  const headers = { Cookie: `jr_session=${token}` };
  return {
    id: user.id,
    register: (macAddress: string) => request("PUT", "/device", { headers, body: { macAddress } }),
    remove: () => request("DELETE", "/device", { headers }),
    status: async () => (await request("GET", "/device", { headers })).json(),
    enter: (roomId: number, e = env) =>
      request("POST", `/rooms/${roomId}/enter`, { headers, env: e }),
  };
}

test("MACアドレスの表記をそろえ、端末に割り当てられない値は受け付けない", () => {
  expect(normalizeMacAddress(" A2-B3-C4-D5-E6-F7 ")).toBe(MAC);
  expect(normalizeMacAddress("a2b3c4d5e6f7")).toBe(MAC);
  for (const value of ["", "a2:b3:c4", "ff:ff:ff:ff:ff:ff", "00:00:00:00:00:00", `${MAC}:00`]) {
    expect(normalizeMacAddress(value)).toBeNull();
  }
});

describe("Web からの入室", () => {
  test("自分の端末を確認できた部室にだけ入室できる", async () => {
    const user = await member();
    const other = await member();
    expect((await user.register(MAC)).status).toBe(200);
    expect((await other.register(OTHER_MAC)).status).toBe(200);
    expect((await user.enter(1)).status).toBe(403);

    expect((await report(1, [MAC.toUpperCase()])).status).toBe(200);
    expect(await user.status()).toMatchObject({ enabled: true, connectedRoomIds: [1] });

    expect((await other.enter(1)).status).toBe(403);
    expect((await user.enter(2)).status).toBe(403);
    expect((await user.enter(1)).status).toBe(200);
    expect(await activeVisits(db)).toEqual([{ roomId: 1, userId: user.id }]);

    // 学生証のタッチと違い、もう一度押しても退室にならない
    expect((await user.enter(1)).status).toBe(422);
    expect(await activeVisits(db)).toHaveLength(1);
  });

  test("最後の確認から5分を過ぎると入室できない", async () => {
    const user = await member();
    await user.register(MAC);
    await report(1, [MAC]);
    const seenAt = (minutesAgo: number) =>
      sqlite
        .prepare("UPDATE device_sightings SET seen_at = ?")
        .run(new Date(Date.now() - minutesAgo * 60_000).toISOString());

    seenAt(6);
    expect((await user.enter(1)).status).toBe(403);
    seenAt(4);
    expect((await user.enter(1)).status).toBe(200);
  });

  test("端末を変更・削除すると、前の端末の接続確認は使えない", async () => {
    const user = await member();
    await user.register(MAC);
    await report(1, [MAC]);
    await user.register(OTHER_MAC);
    expect((await user.enter(1)).status).toBe(403);

    await report(1, [OTHER_MAC]);
    await user.remove();
    expect((await user.enter(1)).status).toBe(403);
    expect(await user.status()).toMatchObject({ device: null, connectedRoomIds: [] });
  });

  test("他の部員が登録した端末は登録できず、元の登録は変わらない", async () => {
    const user = await member();
    const other = await member();
    await user.register(MAC);
    await other.register(OTHER_MAC);
    expect((await other.register(MAC)).status).toBe(409);
    expect(await other.status()).toMatchObject({ device: { macAddress: OTHER_MAC } });
  });
});

describe("Raspberry Pi からの報告", () => {
  test("API キーが正しくなければ受け付けない", async () => {
    expect((await report(1, [MAC], "wrong")).status).toBe(401);
  });

  test("登録されていない端末は保存しない", async () => {
    expect((await report(1, [MAC])).status).toBe(200);
    expect(sqlite.prepare("SELECT * FROM device_sightings").all()).toEqual([]);
  });

  test("PostgreSQL に接続しない（毎分の報告で Neon を起動し続けないため）", async () => {
    const offline = {
      ...env,
      HYPERDRIVE: { connectionString: "postgres://localhost:1/none" } as Env["HYPERDRIVE"],
    };
    expect((await report(1, [MAC], "reader-secret", offline)).status).toBe(200);
  });
});

test("機能が無効な間は、接続を確認済みでも入室できない", async () => {
  const user = await member();
  await user.register(MAC);
  await report(1, [MAC]);
  const disabled = { ...env, WIFI_ENTRY_ENABLED: "false" };
  expect((await user.enter(1, disabled)).status).toBe(404);
  expect((await report(1, [MAC], "reader-secret", disabled)).status).toBe(404);
  expect(await activeVisits(db)).toEqual([]);
});
