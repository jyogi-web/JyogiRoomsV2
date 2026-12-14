// 閲覧ログ（Cloudflare D1）
// どの機能がどれくらい使われているかを把握するための記録。記録に失敗しても主要機能は止めない。
// 同じ利用者・同じカテゴリ・同じ経路の5分以内の閲覧は1回として数える。
import type { D1Database } from "@cloudflare/workers-types/index.ts";
import { logError } from "./lib/log.ts";

export type ViewCategory = "room_status" | "ranking" | "stats" | "app";
export const VIEW_CATEGORIES: Array<ViewCategory> = ["room_status", "ranking", "stats", "app"];

const THROTTLE_MS = 5 * 60 * 1000;

export type ViewLogEvent =
  | { source: "web"; category: ViewCategory; userId: number }
  | { source: "discord"; category: ViewCategory; discordId: string };

export async function recordView(
  db: D1Database | undefined,
  event: ViewLogEvent,
  now = new Date(),
) {
  if (!db) {
    return;
  }
  try {
    const identity = event.source === "web" ? event.userId : event.discordId;
    const column = event.source === "web" ? "user_id" : "discord_id";
    const since = new Date(now.getTime() - THROTTLE_MS).toISOString();
    const recent = await db
      .prepare(
        `SELECT 1 FROM view_logs WHERE ${column} = ? AND source = ? AND category = ? AND viewed_at > ? LIMIT 1`,
      )
      .bind(identity, event.source, event.category, since)
      .first();
    if (recent) {
      return;
    }

    await db
      .prepare(
        "INSERT INTO view_logs (user_id, discord_id, source, category, viewed_at) VALUES (?, ?, ?, ?, ?)",
      )
      .bind(
        event.source === "web" ? event.userId : null,
        event.source === "discord" ? event.discordId : null,
        event.source,
        event.category,
        now.toISOString(),
      )
      .run();
  } catch (error) {
    logError("閲覧ログの記録に失敗しました", error);
  }
}

/** 管理画面用の集計（旧 view-log-worker の /view-logs/stats と同じ内容） */
export async function getViewLogStats(
  db: D1Database,
  options: { days: number; recentLimit: number; category?: ViewCategory },
) {
  const cat = options.category;
  const where = cat ? " WHERE category = ?" : "";
  const binds = cat ? [cat] : [];
  const since = new Date(Date.now() - options.days * 86_400_000).toISOString();

  const total = await db
    .prepare(`SELECT COUNT(*) AS c FROM view_logs${where}`)
    .bind(...binds)
    .first<{ c: number }>();
  const bySource = await db
    .prepare(
      `SELECT source, COUNT(*) AS count FROM view_logs${where} GROUP BY source ORDER BY count DESC`,
    )
    .bind(...binds)
    .all<{ source: string; count: number }>();
  const byCategory = await db
    .prepare(
      "SELECT category, COUNT(*) AS count FROM view_logs GROUP BY category ORDER BY count DESC",
    )
    .all<{ category: string; count: number }>();
  const byDay = await db
    .prepare(
      // 日本時間の日付で集計する（viewed_at は UTC の ISO 8601 文字列）
      `SELECT date(viewed_at, '+9 hours') AS day, COUNT(*) AS count FROM view_logs
       WHERE viewed_at >= ?${cat ? " AND category = ?" : ""} GROUP BY day ORDER BY day DESC`,
    )
    .bind(since, ...binds)
    .all<{ day: string; count: number }>();
  const recent = await db
    .prepare(
      `SELECT id, user_id, discord_id, source, category, viewed_at FROM view_logs${where}
       ORDER BY viewed_at DESC, id DESC LIMIT ?`,
    )
    .bind(...binds, options.recentLimit)
    .all<{
      id: number;
      user_id: number | null;
      discord_id: string | null;
      source: string;
      category: string;
      viewed_at: string;
    }>();

  return {
    total: total?.c ?? 0,
    bySource: bySource.results ?? [],
    byCategory: byCategory.results ?? [],
    byDay: byDay.results ?? [],
    recent: recent.results ?? [],
  };
}
