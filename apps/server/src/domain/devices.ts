// 部員の端末と、部室の Wi-Fi への接続確認（Cloudflare D1）
// 部室の Raspberry Pi（raspi/wifi_presence.py）が、Wi-Fi 上の端末の MAC アドレスを毎分送信する。
// 登録済みの端末だけを記録し、それ以外の MAC アドレスは保存しない。
// 注意: MAC アドレスは本人確認にはならない（同じ Wi-Fi にいれば他人の端末のものも分かる）。
// ログイン済みの本人が部室の近くにいることの目安として使う。
import type { D1Database } from "@cloudflare/workers-types/index.ts";
import { AppError, badRequest } from "../lib/errors.ts";

/** 最後の確認からこの時間だけ「接続中」とみなす（スマートフォンは画面を消すと応答しないことがある） */
export const CONNECTED_WINDOW_MS = 5 * 60 * 1000;

/** 小文字のコロン区切りにそろえる。端末に割り当てられない値は null */
export function normalizeMacAddress(value: string) {
  const trimmed = value.trim().toLowerCase();
  if (!/^([0-9a-f]{2}[:-]?){5}[0-9a-f]{2}$/.test(trimmed)) {
    return null;
  }
  const octets = trimmed.replace(/[:-]/g, "").match(/../g)!;
  const isMulticast = (parseInt(octets[0], 16) & 1) === 1;
  if (isMulticast || octets.every((octet) => octet === "00")) {
    return null;
  }
  return octets.join(":");
}

export async function getDeviceOf(db: D1Database, userId: number) {
  const row = await db
    .prepare("SELECT mac_address, registered_at FROM user_devices WHERE user_id = ?")
    .bind(userId)
    .first<{ mac_address: string; registered_at: string }>();
  return row ? { macAddress: row.mac_address, registeredAt: row.registered_at } : null;
}

/** 端末を登録する。登録済みの場合は置き換える */
export async function registerDevice(
  db: D1Database,
  args: { userId: number; macAddress: string; now: Date },
) {
  const macAddress = normalizeMacAddress(args.macAddress);
  if (!macAddress) {
    throw badRequest("MACアドレスの形式が正しくありません（例: a2:b3:c4:d5:e6:f7）");
  }
  try {
    // 前の端末の接続確認が残らないよう、同時に消す（batch は1つのトランザクションで実行される）
    await db.batch([
      db.prepare("DELETE FROM device_sightings WHERE user_id = ?").bind(args.userId),
      db
        .prepare(
          `INSERT INTO user_devices (user_id, mac_address, registered_at) VALUES (?, ?, ?)
           ON CONFLICT (user_id) DO UPDATE
           SET mac_address = excluded.mac_address, registered_at = excluded.registered_at`,
        )
        .bind(args.userId, macAddress, args.now.toISOString()),
    ]);
  } catch (error) {
    if (String(error).includes("UNIQUE constraint failed: user_devices.mac_address")) {
      throw new AppError(409, "この端末は他の部員が登録しています");
    }
    throw error;
  }
}

export async function removeDevice(db: D1Database, userId: number) {
  await db.batch([
    db.prepare("DELETE FROM device_sightings WHERE user_id = ?").bind(userId),
    db.prepare("DELETE FROM user_devices WHERE user_id = ?").bind(userId),
  ]);
}

/** 部室の Wi-Fi 上で見つかった端末を記録する */
export async function recordSightings(
  db: D1Database,
  args: { roomId: number; macAddresses: Array<string>; now: Date },
) {
  const macAddresses = args.macAddresses.map(normalizeMacAddress).filter((mac) => mac !== null);
  await db
    .prepare(
      `INSERT INTO device_sightings (user_id, room_id, seen_at)
       SELECT user_id, ?, ? FROM user_devices
       WHERE mac_address IN (SELECT value FROM json_each(?))
       ON CONFLICT (user_id, room_id) DO UPDATE SET seen_at = excluded.seen_at`,
    )
    .bind(args.roomId, args.now.toISOString(), JSON.stringify(macAddresses))
    .run();
}

/** 本人の端末の接続を確認できている部室 */
export async function connectedRoomIdsOf(db: D1Database, userId: number, now: Date) {
  const { results } = await db
    .prepare(
      "SELECT room_id FROM device_sightings WHERE user_id = ? AND seen_at > ? ORDER BY room_id",
    )
    .bind(userId, new Date(now.getTime() - CONNECTED_WINDOW_MS).toISOString())
    .all<{ room_id: number }>();
  return results.map((row) => row.room_id);
}
