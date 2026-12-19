// 部員の端末の登録と、Wi-Fi の接続を確認できた部室への Web からの入室
// WIFI_ENTRY_ENABLED が "true" のときだけ有効
import type { D1Database } from "@cloudflare/workers-types/index.ts";
import { Hono } from "hono";
import { z } from "zod";
import * as devices from "../domain/devices.ts";
import { enterRoom } from "../domain/rooms.ts";
import type { AppEnv, Env } from "../env.ts";
import { forbidden, notFound } from "../lib/errors.ts";
import { requireUser, validate } from "../middleware.ts";
import { notifyAfterResponse } from "../notify.ts";
import { requireReaderKey } from "./reader.ts";

const roomParam = z.object({ roomId: z.coerce.number().int().positive() });

/** 機能が有効なら、端末を保存する D1 を返す */
function deviceDb(env: Env): D1Database | null {
  return env.WIFI_ENTRY_ENABLED === "true" ? (env.VIEW_LOGS_DB ?? null) : null;
}

function requireDeviceDb(env: Env) {
  const db = deviceDb(env);
  if (!db) {
    throw notFound("Wi-Fi による入室は現在利用できません");
  }
  return db;
}

/**
 * 部室の Raspberry Pi からの報告（学生証リーダーと同じ API キー）
 * 毎分呼ばれるため、Neon が休止できるよう PostgreSQL には接続しない（app.ts で withDb より前に登録する）
 */
export const deviceReportRoutes = new Hono<AppEnv>().post(
  "/rooms/:roomId/devices",
  requireReaderKey,
  validate("param", roomParam),
  validate("json", z.object({ mac_addresses: z.array(z.string().max(17)).max(1024) })),
  async (c) => {
    await devices.recordSightings(requireDeviceDb(c.env), {
      roomId: c.req.valid("param").roomId,
      macAddresses: c.req.valid("json").mac_addresses,
      now: new Date(),
    });
    // 誰の端末が見つかったかは返さない
    return c.json({ ok: true });
  },
);

// requireUser はルートごとに付ける（use で付けると、同じ /api 配下の他のルートにも適用されるため）
export const deviceRoutes = new Hono<AppEnv>()
  .get("/device", requireUser, async (c) => {
    const db = deviceDb(c.env);
    if (!db) {
      return c.json({ enabled: false, device: null, connectedRoomIds: [] as Array<number> });
    }
    const userId = c.get("user").id;
    const [device, connectedRoomIds] = await Promise.all([
      devices.getDeviceOf(db, userId),
      devices.connectedRoomIdsOf(db, userId, new Date()),
    ]);
    return c.json({ enabled: true, device, connectedRoomIds });
  })
  .put(
    "/device",
    requireUser,
    validate("json", z.object({ macAddress: z.string().max(50) })),
    async (c) => {
      await devices.registerDevice(requireDeviceDb(c.env), {
        userId: c.get("user").id,
        macAddress: c.req.valid("json").macAddress,
        now: new Date(),
      });
      return c.json({ ok: true });
    },
  )
  .delete("/device", requireUser, async (c) => {
    await devices.removeDevice(requireDeviceDb(c.env), c.get("user").id);
    return c.json({ ok: true });
  })
  .post("/rooms/:roomId/enter", requireUser, validate("param", roomParam), async (c) => {
    const { roomId } = c.req.valid("param");
    const userId = c.get("user").id;
    const now = new Date();
    const connected = await devices.connectedRoomIdsOf(requireDeviceDb(c.env), userId, now);
    if (!connected.includes(roomId)) {
      throw forbidden("部室の Wi-Fi への接続を確認できないため、入室できません");
    }
    const events = await enterRoom(c.get("db"), { roomId, userId, source: "web", now });
    await notifyAfterResponse(c, events);
    return c.json({ ok: true });
  });
