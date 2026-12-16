// Rooms のアカウントや DB の更新を伴うコマンドで共通に使う処理
import type { Db } from "../db/client.ts";
import type { NotificationEvent } from "../discord/notifier.ts";
import { sendMessages } from "../discord/notifier.ts";
import { findUserByDiscordId } from "../domain/users.ts";
import { AppError } from "../lib/errors.ts";
import { logError } from "../lib/log.ts";
import { prepareMessages } from "../notify.ts";
import { reply } from "./options.ts";
import type { CommandContext, MessageData } from "./types.ts";

const WEB_URL = "https://rooms.jyogi.net";

/** 見つかった値か、見つからなかったときに利用者へ返すメッセージ */
export type Found<T> = { ok: true; value: T } | { ok: false; error: MessageData };

export type User = NonNullable<Awaited<ReturnType<typeof findUserByDiscordId>>>;

/** 実行した人の Rooms アカウント */
export async function findActor(ctx: CommandContext, db: Db): Promise<Found<User>> {
  const user = ctx.discordUserId ? await findUserByDiscordId(db, ctx.discordUserId) : null;
  if (!user) {
    return {
      ok: false,
      error: reply(
        `Rooms のアカウントが見つかりません。先に Web アプリ（${WEB_URL}）にログインしてください。`,
      ),
    };
  }
  return { ok: true, value: user };
}

/**
 * 業務エラー（権限がない・対象が見つからない・時間が重複しているなど）を利用者向けのメッセージにする。
 * ボタンから呼ばれた場合も、ボタンを消して結果だけを表示する。
 */
export async function replyOnAppError(
  run: () => Promise<MessageData>,
  failure: string,
): Promise<MessageData> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof AppError) {
      return { content: `${failure}\n・${error.message}`, components: [] };
    }
    throw error;
  }
}

/** 通知を応答の後に送る（通知の失敗で、成立した操作をエラーにしない） */
export async function notify(ctx: CommandContext, db: Db, events: Array<NotificationEvent>) {
  try {
    const messages = await prepareMessages(db, ctx.env, events, ctx.now);
    ctx.waitUntil(sendMessages(ctx.env, messages));
  } catch (error) {
    logError("通知の準備に失敗しました", error);
  }
}
