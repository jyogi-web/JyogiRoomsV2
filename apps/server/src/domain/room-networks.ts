// 部室の Wi-Fi に接続しているかの判定（Cloudflare D1）
// 同じルーターに接続した端末は、外部からは同じグローバル IP アドレスに見える。
// 部室の Raspberry Pi が毎分リクエストを送り、その接続元と同じネットワークからの操作を「部室の Wi-Fi」とみなす。
// 部員の IP アドレスは保存しない。
import type { D1Database } from "@cloudflare/workers-types/index.ts";

/** 最後の報告からこの時間だけ有効とする（通信の失敗が数回続いても使えるようにする） */
export const NETWORK_TTL_MS = 5 * 60 * 1000;

/** 同じルーターの端末で共通になる部分。IPv6 は端末ごとにアドレスが違うため、先頭 64 ビットを使う */
export function networkOf(ip: string) {
  if (!ip.includes(":")) {
    return ip;
  }
  const [head, tail] = ip.toLowerCase().split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const omitted = tail === undefined ? 0 : 8 - left.length - right.length;
  return [...left, ...Array.from({ length: omitted }, () => "0"), ...right]
    .slice(0, 4)
    .map((group) => parseInt(group, 16).toString(16))
    .join(":");
}

/** 部室の現在のネットワークを記録し、その部室の期限切れの記録を消す */
export async function recordRoomNetwork(
  db: D1Database,
  args: { roomId: number; ip: string; now: Date },
) {
  await db.batch([
    db
      .prepare("DELETE FROM room_networks WHERE room_id = ? AND seen_at <= ?")
      .bind(args.roomId, expiredAt(args.now)),
    db
      .prepare(
        `INSERT INTO room_networks (room_id, network, seen_at) VALUES (?, ?, ?)
         ON CONFLICT (room_id, network) DO UPDATE SET seen_at = excluded.seen_at`,
      )
      .bind(args.roomId, networkOf(args.ip), args.now.toISOString()),
  ]);
}

/** この IP アドレスと同じネットワークにある部室 */
export async function roomIdsOnNetwork(db: D1Database, ip: string, now: Date) {
  const { results } = await db
    .prepare("SELECT room_id FROM room_networks WHERE network = ? AND seen_at > ? ORDER BY room_id")
    .bind(networkOf(ip), expiredAt(now))
    .all<{ room_id: number }>();
  return results.map((row) => row.room_id);
}

const expiredAt = (now: Date) => new Date(now.getTime() - NETWORK_TTL_MS).toISOString();
