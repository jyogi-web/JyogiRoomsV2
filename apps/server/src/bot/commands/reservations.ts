// 予約に関するコマンド: /list /check /reserve
import { and, asc, gte, lte } from "drizzle-orm";
import type { Db } from "../../db/client.ts";
import { reservations as reservationsTable } from "../../db/schema.ts";
import { sendMessages } from "../../discord/notifier.ts";
import type { Reservation } from "../../domain/reservations.ts";
import { createReservation } from "../../domain/reservations.ts";
import { findUserByDiscordId, getUserSummariesByIds } from "../../domain/users.ts";
import { AppError } from "../../lib/errors.ts";
import { DAY_MS } from "../../lib/time.ts";
import { prepareMessages } from "../../notify.ts";
import {
  formatFullDate,
  formatMonthDay,
  formatTime,
  getString,
  jstMidnight,
  mentionOf,
  parseDateInput,
  parseTimeInput,
  reply,
  replyEmbed,
} from "../options.ts";
import type { Command } from "../types.ts";

const MAX_LENGTH = 4096;
const WEB_URL = "https://rooms.jyogi.net";

/** 開始・終了がともに [from, to] に含まれる予約（旧 Bot と同じ条件） */
async function reservationsBetween(db: Db, from: Date, to: Date): Promise<Array<Reservation>> {
  const rows = await db
    .select()
    .from(reservationsTable)
    .where(and(gte(reservationsTable.startAt, from), lte(reservationsTable.endAt, to)))
    .orderBy(asc(reservationsTable.startAt));
  const users = await getUserSummariesByIds(db, [...new Set(rows.map((r) => r.userId))]);
  return rows.map((r) => ({
    id: r.id,
    startAt: r.startAt,
    endAt: r.endAt,
    purpose: r.purpose,
    user: users.get(r.userId)!,
  }));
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
    const list = await reservationsBetween(db, ctx.now, new Date(ctx.now.getTime() + 30 * DAY_MS));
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
    const list = await reservationsBetween(db, start, new Date(start.getTime() + DAY_MS - 1));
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
    if (!ctx.discordUserId) {
      return reply("ユーザー情報を取得できませんでした。");
    }

    const db = await ctx.db();
    const user = await findUserByDiscordId(db, ctx.discordUserId);
    if (!user) {
      return reply(
        `Rooms のアカウントが見つかりません。先に Web アプリ（${WEB_URL}）にログインしてください。`,
      );
    }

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
      const messages = await prepareMessages(db, ctx.env, [event], ctx.now);
      ctx.waitUntil(sendMessages(ctx.env, messages));

      const r = event.reservation;
      const when = `${formatMonthDay(r.startAt)} ${formatTime(r.startAt)} ~ ${formatTime(r.endAt)}`;
      return reply(`予約を作成しました！\n📅 **${when}**\n📝 ${r.purpose || "なし"}`);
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
      const sameDay = await reservationsBetween(
        db,
        dayStart,
        new Date(dayStart.getTime() + DAY_MS - 1),
      );
      const overlapping = sameDay.filter((r) => r.startAt < endAt && r.endAt > startAt);
      let description = "指定された時間帯に既存の予約があります。\n\n";
      if (overlapping.length > 0) {
        description += `**重複している予約:**\n${buildList(overlapping, false)}`;
      }
      return replyEmbed("❌ 予約を作成できませんでした", description, 0xff3333, ctx.now);
    }
  },
};
