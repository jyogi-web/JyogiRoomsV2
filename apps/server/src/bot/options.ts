// コマンドのオプション取得・日付の解釈・メッセージ作成の共通処理
import { DAY_MS, JST_OFFSET_MS, toJstParts } from "../lib/time.ts";
import type { Embed, Interaction, MessageData } from "./types.ts";
import { OptionType } from "./types.ts";

/** 選ばれたサブコマンド（/game now の now） */
function subcommandOf(interaction: Interaction) {
  return interaction.data?.options?.find((o) => o.type === OptionType.SUB_COMMAND);
}
export const getSubcommand = (i: Interaction) => subcommandOf(i)?.name ?? null;

/** 入力されたオプション（サブコマンドがあれば、その中のオプション） */
function optionsOf(interaction: Interaction) {
  return (subcommandOf(interaction) ?? interaction.data)?.options;
}

function option(interaction: Interaction, name: string, type: number) {
  return optionsOf(interaction)?.find((o) => o.name === name && o.type === type)?.value;
}

export const getString = (i: Interaction, name: string) =>
  (option(i, name, OptionType.STRING) as string | undefined) ?? null;
export const getInteger = (i: Interaction, name: string) =>
  (option(i, name, OptionType.INTEGER) as number | undefined) ?? null;
export const getBoolean = (i: Interaction, name: string) =>
  (option(i, name, OptionType.BOOLEAN) as boolean | undefined) ?? null;
/** 選ばれたユーザーの Discord ID */
export const getUserId = (i: Interaction, name: string) =>
  (option(i, name, OptionType.USER) as string | undefined) ?? null;

/** オートコンプリートで入力中の文字列 */
export function getFocusedValue(interaction: Interaction) {
  const focused = optionsOf(interaction)?.find((o) => o.focused);
  return focused?.value === undefined ? "" : String(focused.value);
}

export function reply(content: string): MessageData {
  return { content };
}

export function replyEmbed(
  title: string,
  description: string,
  color = 0x0099ff,
  now = new Date(),
): MessageData {
  const embed: Embed = { title, description, color, timestamp: now.toISOString() };
  return { embeds: [embed] };
}

/** "today" / "tomorrow" / "MM/DD" / "YYYY/MM/DD"（区切りは / - .）を JST の日付として解釈する */
export function parseDateInput(
  input: string,
  now: Date,
): { year: number; month: number; day: number } | null {
  const value = input.toLowerCase().trim();
  const today = toJstParts(now);
  if (!value || value === "today") {
    return { year: today.year, month: today.month, day: today.day };
  }
  if (value === "tomorrow") {
    const t = toJstParts(new Date(now.getTime() + DAY_MS));
    return { year: t.year, month: t.month, day: t.day };
  }
  const ymd = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(value);
  const md = /^(\d{1,2})[-/.](\d{1,2})$/.exec(value);
  const [year, month, day] = ymd
    ? [Number(ymd[1]), Number(ymd[2]), Number(ymd[3])]
    : md
      ? [today.year, Number(md[1]), Number(md[2])]
      : [Number.NaN, Number.NaN, Number.NaN];
  if (!Number.isFinite(year)) {
    return null;
  }
  const d = new Date(Date.UTC(year, month - 1, day));
  if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) {
    return null;
  }
  return { year, month, day };
}

/** "13:00" / "13" を時・分にする */
export function parseTimeInput(input: string): { hour: number; minute: number } | null {
  const full = /^(\d{1,2}):(\d{2})$/.exec(input.trim());
  const hourOnly = /^(\d{1,2})$/.exec(input.trim());
  const [hour, minute] = full
    ? [Number(full[1]), Number(full[2])]
    : hourOnly
      ? [Number(hourOnly[1]), 0]
      : [Number.NaN, Number.NaN];
  if (!Number.isFinite(hour) || hour > 23 || minute > 59) {
    return null;
  }
  return { hour, minute };
}

const WEEKDAYS = ["日", "月", "火", "水", "木", "金", "土"];
const pad = (n: number) => String(n).padStart(2, "0");

/** 12/25(木) */
export function formatMonthDay(date: Date) {
  const p = toJstParts(date);
  return `${p.month}/${p.day}(${WEEKDAYS[p.weekday]})`;
}

/** 2026/12/25(木) */
export function formatFullDate(date: Date) {
  const p = toJstParts(date);
  return `${p.year}/${pad(p.month)}/${pad(p.day)}(${WEEKDAYS[p.weekday]})`;
}

/** 13:00 */
export function formatTime(date: Date) {
  const p = toJstParts(date);
  return `${pad(p.hour)}:${pad(p.minute)}`;
}

/** 3時間5分 / 45分 */
export function formatDuration(totalSeconds: number) {
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  return hours > 0 ? `${hours}時間${minutes}分` : `${minutes}分`;
}

export function mentionOf(user: { discordId: string | null; displayName: string }) {
  return user.discordId ? `<@${user.discordId}>` : user.displayName;
}

/** JST の日付の 0:00（UTC の Date） */
export function jstMidnight(date: { year: number; month: number; day: number }) {
  return new Date(Date.UTC(date.year, date.month - 1, date.day) - JST_OFFSET_MS);
}
