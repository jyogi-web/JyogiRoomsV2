// 操作の結果（出来事）を Discord 通知として送る
import type { Context } from "hono";
import type { Db } from "./db/client.ts";
import type { NotificationEvent, OutgoingMessage } from "./discord/notifier.ts";
import { buildMessages, sendMessages } from "./discord/notifier.ts";
import { keyHoldersOf } from "./domain/keys.ts";
import type { AppEnv, Env } from "./env.ts";
import { logError } from "./lib/log.ts";

/** 通知メッセージを組み立てる（予約作成時は鍵の所持者を DB から取得する） */
export async function prepareMessages(
  db: Db,
  env: Env,
  events: Array<NotificationEvent>,
  now: Date,
): Promise<Array<OutgoingMessage>> {
  const messages: Array<OutgoingMessage> = [];
  for (const event of events) {
    const keyHolders =
      event.type === "reservation_created" && event.notifyKeyHolders
        ? await keyHoldersOf(db, Number(env.NOTIFY_ROOM_ID ?? 3))
        : undefined;
    messages.push(...buildMessages(event, { now, keyHolders }));
  }
  return messages;
}

/**
 * レスポンスを返した後に通知を送る。
 * メッセージの組み立て（DB 参照）はこの関数の中で先に済ませる。
 */
export async function notifyAfterResponse(c: Context<AppEnv>, events: Array<NotificationEvent>) {
  if (events.length === 0) {
    return;
  }
  try {
    const messages = await prepareMessages(c.get("db"), c.env, events, new Date());
    c.executionCtx.waitUntil(sendMessages(c.env, messages));
  } catch (error) {
    // 通知の失敗で、成立した操作をエラーにしない
    logError("通知の準備に失敗しました", error);
  }
}
