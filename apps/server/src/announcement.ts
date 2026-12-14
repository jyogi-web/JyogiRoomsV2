// 施錠アナウンス（毎日決まった時刻に Discord へ送るお知らせ）
//
// Cron Trigger で毎分起動し、設定した時刻（JST）と一致したら送信する。
// 毎分 DB に問い合わせると Neon が休止できず無料枠を使い切るため、
// 設定は KV にキャッシュし、管理画面で変更したときに更新する。
import type { Announcement } from "./domain/admin.ts";
import { getAnnouncement } from "./domain/admin.ts";
import { openDb } from "./db/client.ts";
import { sendMessages } from "./discord/notifier.ts";
import type { Env } from "./env.ts";
import { toJstParts } from "./lib/time.ts";
import { logError } from "./lib/log.ts";

const CACHE_KEY = "scheduled-announcement";

export async function syncAnnouncementCache(env: Env, value: Announcement) {
  try {
    await env.CACHE?.put(CACHE_KEY, JSON.stringify(value));
  } catch (error) {
    logError("施錠アナウンス設定のキャッシュ更新に失敗しました", error);
  }
}

async function loadAnnouncement(env: Env): Promise<Announcement> {
  const cached = await env.CACHE?.get(CACHE_KEY).catch(() => null);
  if (cached) {
    return JSON.parse(cached) as Announcement;
  }

  const { db, close } = await openDb(env.HYPERDRIVE.connectionString);
  try {
    const value = await getAnnouncement(db);
    await syncAnnouncementCache(env, value);
    return value;
  } finally {
    await close();
  }
}

/** Cron Trigger から毎分呼ばれる */
export async function runScheduledAnnouncement(env: Env, scheduledTime: Date) {
  const announcement = await loadAnnouncement(env);
  if (!announcement.enabled) {
    return;
  }
  const now = toJstParts(scheduledTime);
  if (now.hour !== announcement.hour || now.minute !== announcement.minute) {
    return;
  }
  // 施錠アナウンスは管理者が書く文面のため、ロールや @everyone へのメンションも有効にする
  await sendMessages(env, [
    {
      channel: "announce",
      body: {
        content: announcement.message,
        allowed_mentions: { parse: ["users", "roles", "everyone"] },
      },
    },
  ]);
}
