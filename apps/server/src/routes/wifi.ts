// 部室の Wi-Fi に接続している部員の、Web からの入室
// WIFI_ENTRY_ENABLED が "true" のときだけ有効
import type { D1Database } from "@cloudflare/workers-types/index.ts";
import type { Context } from "hono";
import { Hono } from "hono";
import { z } from "zod";
import { networkOf, recordRoomNetwork, roomIdsOnNetwork } from "../domain/room-networks.ts";
import { enterRoom, listRooms } from "../domain/rooms.ts";
import type { AppEnv } from "../env.ts";
import { badRequest, forbidden, notFound } from "../lib/errors.ts";
import { requireUser, validate } from "../middleware.ts";
import { notifyAfterResponse } from "../notify.ts";
import { requireReaderKey } from "./reader.ts";

const roomParam = z.object({ roomId: z.coerce.number().int().positive() });

/**
 * 接続元の IP アドレス。Cloudflare が設定するため、本番では利用者が偽ることはできない。
 * 対象外のネットワーク（学内 Wi-Fi など）の場合は undefined を返す。報告と入室の両方で使うため、
 * Raspberry Pi が誤って学内 Wi-Fi につながっても、学内全体から入室できる状態にはならない。
 */
function clientIp(c: Context<AppEnv>) {
  const ip = c.req.header("CF-Connecting-IP");
  return ip && !networksOf(c.env.WIFI_ENTRY_BLOCKED_IPS).includes(networkOf(ip)) ? ip : undefined;
}

/** カンマ区切りの IP アドレスの設定 */
function networksOf(setting: string | undefined) {
  return (setting ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .map(networkOf);
}

/**
 * この IP アドレスから入室できる部室。
 * WIFI_ENTRY_FIXED_IPS のネットワークは、Raspberry Pi の報告がなくても常に全部室の Wi-Fi とみなす
 * （報告する端末を置いていない部室の Wi-Fi のため）
 */
async function enterableRoomIds(c: Context<AppEnv>, db: D1Database, ip: string, now: Date) {
  if (networksOf(c.env.WIFI_ENTRY_FIXED_IPS).includes(networkOf(ip))) {
    return (await listRooms(c.get("db"))).map((room) => room.id);
  }
  return roomIdsOnNetwork(db, ip, now);
}

function networkDb(c: Context<AppEnv>): D1Database {
  if (c.env.WIFI_ENTRY_ENABLED !== "true" || !c.env.VIEW_LOGS_DB) {
    throw notFound("Wi-Fi による入室は現在利用できません");
  }
  return c.env.VIEW_LOGS_DB;
}

/**
 * 部室の Raspberry Pi からの報告（学生証リーダーと同じ API キー）。接続元の IP アドレスだけを使う。
 * 毎分呼ばれるため、Neon が休止できるよう PostgreSQL には接続しない（app.ts 参照）
 */
export const networkReportRoutes = new Hono<AppEnv>().post(
  "/rooms/:roomId/network",
  requireReaderKey,
  validate("param", roomParam),
  async (c) => {
    const db = networkDb(c);
    const ip = clientIp(c);
    if (!ip) {
      throw badRequest("接続元を確認できないか、対象外のネットワークです");
    }
    await recordRoomNetwork(db, { roomId: c.req.valid("param").roomId, ip, now: new Date() });
    return c.json({ ok: true });
  },
);

// requireUser はルートごとに付ける（use で付けると、同じ /api 配下の他のルートにも適用されるため）
export const wifiRoutes = new Hono<AppEnv>()
  .get("/wifi", requireUser, async (c) => {
    const ip = clientIp(c);
    const roomIds =
      c.env.WIFI_ENTRY_ENABLED === "true" && ip
        ? await enterableRoomIds(c, networkDb(c), ip, new Date())
        : [];
    return c.json({ roomIds });
  })
  .post("/rooms/:roomId/enter", requireUser, validate("param", roomParam), async (c) => {
    const { roomId } = c.req.valid("param");
    const now = new Date();
    const db = networkDb(c);
    const ip = clientIp(c);
    if (!ip || !(await enterableRoomIds(c, db, ip, now)).includes(roomId)) {
      throw forbidden("部室の Wi-Fi に接続していないため、入室できません");
    }
    const events = await enterRoom(c.get("db"), {
      roomId,
      userId: c.get("user").id,
      source: "web",
      now,
    });
    await notifyAfterResponse(c, events);
    return c.json({ ok: true });
  });
