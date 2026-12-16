// 予約に関するコマンド: /list /check /reserve /cancel /edit
import type { Db } from "../../db/client.ts";
import { sendMessages } from "../../discord/notifier.ts";
import type { Reservation, ReservationEvent } from "../../domain/reservations.ts";
import {
  createReservation,
  deleteReservation,
  findReservation,
  listReservations,
  listUpcomingReservations,
  updateReservation,
} from "../../domain/reservations.ts";
import { findUserByDiscordId, isAdminOrManager } from "../../domain/users.ts";
import { AppError } from "../../lib/errors.ts";
import { logError } from "../../lib/log.ts";
import { DAY_MS, jstDateString, jstTimeString } from "../../lib/time.ts";
import { prepareMessages } from "../../notify.ts";
import {
  formatFullDate,
  formatMonthDay,
  formatTime,
  getFocusedValue,
  getInteger,
  getString,
  jstMidnight,
  mentionOf,
  parseDateInput,
  parseTimeInput,
  reply,
  replyEmbed,
} from "../options.ts";
import type { Command, CommandContext, ComponentHandler, MessageData } from "../types.ts";
import { ButtonStyle, ComponentType } from "../types.ts";

const MAX_LENGTH = 4096;
const WEB_URL = "https://rooms.jyogi.net";

/** 指定した日（JST）の予約。予約は日をまたがないため、開始日で数える */
function reservationsOfDay(db: Db, dayStart: Date) {
  return listReservations(db, { from: dayStart, to: new Date(dayStart.getTime() + DAY_MS) });
}

/** 見つかった値か、見つからなかったときに利用者へ返すメッセージ */
type Found<T> = { ok: true; value: T } | { ok: false; error: MessageData };

type User = NonNullable<Awaited<ReturnType<typeof findUserByDiscordId>>>;

/** 実行した人の Rooms アカウント */
async function findActor(ctx: CommandContext, db: Db): Promise<Found<User>> {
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

/** 通知を応答の後に送る（通知の失敗で、成立した操作をエラーにしない） */
async function notify(ctx: CommandContext, db: Db, event: ReservationEvent) {
  try {
    const messages = await prepareMessages(db, ctx.env, [event], ctx.now);
    ctx.waitUntil(sendMessages(ctx.env, messages));
  } catch (error) {
    logError("通知の準備に失敗しました", error);
  }
}

/** 12/25(木) 13:00 ~ 15:00 */
function periodText(r: { startAt: Date; endAt: Date }) {
  return `${formatMonthDay(r.startAt)} ${formatTime(r.startAt)} ~ ${formatTime(r.endAt)}`;
}

function summaryText(r: Reservation) {
  return `📅 **${periodText(r)}**\n👤 ${mentionOf(r.user)}\n📝 ${r.purpose || "なし"}`;
}

function entryText(r: Reservation, withDate: boolean) {
  const time = `${formatTime(r.startAt)} ~ ${formatTime(r.endAt)}`;
  const date = withDate ? `${formatMonthDay(r.startAt)} ` : "";
  return `**${date}${time}**\n${mentionOf(r.user)}\n📝 ${r.purpose || "なし"}\n\n`;
}

/** 一覧を Discord の文字数制限に収まるように組み立てる */
function buildList(
  list: Array<Reservation>,
  withDate: boolean,
  maxItems = Number.POSITIVE_INFINITY,
) {
  let description = "";
  let omitted = 0;
  for (const [i, r] of list.entries()) {
    const entry = entryText(r, withDate);
    if (i >= maxItems || description.length + entry.length + 50 > MAX_LENGTH) {
      omitted = list.length - i;
      break;
    }
    description += entry;
  }
  if (omitted > 0) {
    description += `...省略: 他 ${omitted} 件`;
  }
  return description;
}

export const listCommand: Command = {
  name: "list",
  async execute(ctx) {
    const db = await ctx.db();
    const list = await listReservations(db, {
      from: ctx.now,
      to: new Date(ctx.now.getTime() + 30 * DAY_MS),
    });
    if (list.length === 0) {
      return reply("今後の予約はありません。");
    }
    return replyEmbed("📅 今後の予約一覧", buildList(list, true, 10), undefined, ctx.now);
  },
};

export const checkCommand: Command = {
  name: "check",
  async execute(ctx) {
    const preset = getString(ctx.interaction, "preset");
    const dateInput = getString(ctx.interaction, "date");
    if (preset && dateInput) {
      return reply("`preset`と`date`は同時に指定できません。どちらか一方を指定してください。");
    }
    const parsed = parseDateInput(preset ?? dateInput ?? "today", ctx.now);
    if (!parsed) {
      return reply("日付の形式が正しくありません。\n例: `11/23`, `2025/01/01`, `today`");
    }

    const start = jstMidnight(parsed);
    const db = await ctx.db();
    const list = await reservationsOfDay(db, start);
    const title = `📅 ${formatFullDate(start)} の予約一覧`;
    if (list.length === 0) {
      return replyEmbed(title, "予約はありません。", undefined, ctx.now);
    }
    return replyEmbed(title, buildList(list, false), undefined, ctx.now);
  },
};

const pad2 = (n: number) => String(n).padStart(2, "0");

export const reserveCommand: Command = {
  name: "reserve",
  async execute(ctx) {
    const dateInput = getString(ctx.interaction, "date");
    const startInput = getString(ctx.interaction, "start");
    const endInput = getString(ctx.interaction, "end");
    const purpose = getString(ctx.interaction, "purpose");
    if (!dateInput || !startInput || !endInput) {
      return reply("必須パラメータが不足しています。");
    }

    const date = parseDateInput(dateInput, ctx.now);
    if (!date) {
      return reply("日付の形式が正しくありません。\n例: `12/25`, `2026/01/01`, `today`");
    }
    const start = parseTimeInput(startInput);
    const end = parseTimeInput(endInput);
    if (!start || !end) {
      return reply("時刻の形式が正しくありません。\n例: `10:00`, `10`");
    }

    const db = await ctx.db();
    const actor = await findActor(ctx, db);
    if (!actor.ok) {
      return actor.error;
    }
    const user = actor.value;

    try {
      const event = await createReservation(db, {
        userId: user.id,
        input: {
          date: `${date.year}-${pad2(date.month)}-${pad2(date.day)}`,
          startTime: `${start.hour}:${pad2(start.minute)}`,
          endTime: `${end.hour}:${pad2(end.minute)}`,
          purpose,
        },
        notifyKeyHolders: true,
        now: ctx.now,
      });
      await notify(ctx, db, event);

      const r = event.reservation;
      return reply(`予約を作成しました！\n📅 **${periodText(r)}**\n📝 ${r.purpose || "なし"}`);
    } catch (error) {
      if (!(error instanceof AppError)) {
        throw error;
      }
      if (!error.message.includes("既に予約が入っています")) {
        return reply(`予約を作成できませんでした。\n・${error.message}`);
      }
      // 重複している予約を表示する
      const dayStart = jstMidnight(date);
      const startAt = new Date(dayStart.getTime() + (start.hour * 60 + start.minute) * 60_000);
      const endAt = new Date(dayStart.getTime() + (end.hour * 60 + end.minute) * 60_000);
      const sameDay = await reservationsOfDay(db, dayStart);
      const overlapping = sameDay.filter((r) => r.startAt < endAt && r.endAt > startAt);
      let description = "指定された時間帯に既存の予約があります。\n\n";
      if (overlapping.length > 0) {
        description += `**重複している予約:**\n${buildList(overlapping, false)}`;
      }
      return replyEmbed("❌ 予約を作成できませんでした", description, 0xff3333, ctx.now);
    }
  },
};

// ---------------------------------------------------------------- 取り消し・編集

/** 操作できる今後の予約（本人の予約。admin / manager は全員の予約） */
async function reservationChoices(ctx: CommandContext) {
  const db = await ctx.db();
  const actor = await findActor(ctx, db);
  if (!actor.ok) {
    return [];
  }
  const user = actor.value;
  const query = getFocusedValue(ctx.interaction).trim();
  const upcoming = await listUpcomingReservations(db, { now: ctx.now, limit: 100 });
  return upcoming
    .filter((r) => r.user.id === user.id || isAdminOrManager(user))
    .map((r) => {
      const owner = r.user.id === user.id ? "" : ` （${r.user.displayName}）`;
      const name = `${periodText(r)} ${r.purpose ?? ""}${owner}`.trim();
      return { name: name.slice(0, 100), value: r.id };
    })
    .filter((choice) => choice.name.includes(query))
    .slice(0, 25);
}

/** オプションで指定された予約と、実行した人のアカウント。権限の最終的な確認は domain が行う */
async function findTarget(
  ctx: CommandContext,
  db: Db,
): Promise<Found<{ user: User; reservation: Reservation }>> {
  const id = getInteger(ctx.interaction, "reservation");
  if (id === null) {
    return { ok: false, error: reply("予約を指定してください。") };
  }
  const actor = await findActor(ctx, db);
  if (!actor.ok) {
    return actor;
  }
  const user = actor.value;
  const reservation = await findReservation(db, id);
  if (reservation.user.id !== user.id && !isAdminOrManager(user)) {
    return { ok: false, error: reply("他のユーザーの予約は編集・削除できません。") };
  }
  return { ok: true, value: { user, reservation } };
}

/** 業務エラー（予約がない・権限がない・時間が重複しているなど）を利用者向けのメッセージにする */
async function replyOnAppError(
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

const CANCEL_PREFIX = "reservation-cancel";
const KEEP_PREFIX = "reservation-keep";

export const cancelCommand: Command = {
  name: "cancel",
  privateByDefault: true,
  autocomplete: reservationChoices,
  async execute(ctx) {
    const db = await ctx.db();
    return replyOnAppError(async () => {
      const target = await findTarget(ctx, db);
      if (!target.ok) {
        return target.error;
      }
      const { reservation } = target.value;
      // 取り消しは元に戻せないため、ボタンで確認してから行う
      return {
        content: `この予約を取り消しますか？\n${summaryText(reservation)}`,
        components: [
          {
            type: ComponentType.ACTION_ROW,
            components: [
              {
                type: ComponentType.BUTTON,
                style: ButtonStyle.DANGER,
                label: "取り消す",
                custom_id: `${CANCEL_PREFIX}:${reservation.id}`,
              },
              {
                type: ComponentType.BUTTON,
                style: ButtonStyle.SECONDARY,
                label: "やめる",
                custom_id: KEEP_PREFIX,
              },
            ],
          },
        ],
      };
    }, "予約を取り消せませんでした。");
  },
};

export const reservationComponents: Array<ComponentHandler> = [
  {
    prefix: CANCEL_PREFIX,
    async execute(ctx, arg) {
      const id = Number(arg);
      if (!Number.isSafeInteger(id)) {
        return { content: "予約を取り消せませんでした。", components: [] };
      }
      const db = await ctx.db();
      return replyOnAppError(async () => {
        const actor = await findActor(ctx, db);
        if (!actor.ok) {
          return { ...actor.error, components: [] };
        }
        const event = await deleteReservation(db, { id, actor: actor.value });
        await notify(ctx, db, event);
        return {
          content: `予約を取り消しました。\n${summaryText(event.reservation)}`,
          components: [],
        };
      }, "予約を取り消せませんでした。");
    },
  },
  {
    prefix: KEEP_PREFIX,
    async execute() {
      return { content: "予約の取り消しをやめました。", components: [] };
    },
  },
];

export const editCommand: Command = {
  name: "edit",
  privateByDefault: true,
  autocomplete: reservationChoices,
  async execute(ctx) {
    const dateInput = getString(ctx.interaction, "date");
    const startInput = getString(ctx.interaction, "start");
    const endInput = getString(ctx.interaction, "end");
    const purpose = getString(ctx.interaction, "purpose");
    if (!dateInput && !startInput && !endInput && purpose === null) {
      return reply("変更する項目（`date` `start` `end` `purpose`）を指定してください。");
    }
    const date = dateInput ? parseDateInput(dateInput, ctx.now) : null;
    if (dateInput && !date) {
      return reply("日付の形式が正しくありません。\n例: `12/25`, `2026/01/01`, `today`");
    }
    const start = startInput ? parseTimeInput(startInput) : null;
    const end = endInput ? parseTimeInput(endInput) : null;
    if ((startInput && !start) || (endInput && !end)) {
      return reply("時刻の形式が正しくありません。\n例: `10:00`, `10`");
    }

    const db = await ctx.db();
    return replyOnAppError(async () => {
      const target = await findTarget(ctx, db);
      if (!target.ok) {
        return target.error;
      }
      const { user, reservation } = target.value;
      // 指定されなかった項目は今の値のままにする
      const event = await updateReservation(db, {
        id: reservation.id,
        input: {
          date: date
            ? `${date.year}-${pad2(date.month)}-${pad2(date.day)}`
            : jstDateString(reservation.startAt),
          startTime: start
            ? `${start.hour}:${pad2(start.minute)}`
            : jstTimeString(reservation.startAt),
          endTime: end ? `${end.hour}:${pad2(end.minute)}` : jstTimeString(reservation.endAt),
          purpose: purpose ?? reservation.purpose,
        },
        actor: user,
        now: ctx.now,
      });
      await notify(ctx, db, event);
      return reply(`予約を変更しました。\n${summaryText(event.reservation)}`);
    }, "予約を変更できませんでした。");
  },
};
