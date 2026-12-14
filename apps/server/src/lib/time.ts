// 日時の扱い
// - DB には UTC で保存し、業務上の判定（日付・期間・予約時刻）は日本時間（JST）で行う
// - JST は夏時間がないため、UTC+9 の固定オフセットとして計算する

const HOUR_MS = 60 * 60 * 1000;
export const JST_OFFSET_MS = 9 * HOUR_MS;
export const DAY_MS = 24 * HOUR_MS;

export interface JstParts {
  year: number;
  /** 1〜12 */
  month: number;
  day: number;
  hour: number;
  minute: number;
  /** 0 = 日曜 */
  weekday: number;
}

export function toJstParts(date: Date): JstParts {
  const d = new Date(date.getTime() + JST_OFFSET_MS);
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
    hour: d.getUTCHours(),
    minute: d.getUTCMinutes(),
    weekday: d.getUTCDay(),
  };
}

/** JST の年月日時分から Date（UTC）を作る */
export function fromJst(year: number, month: number, day: number, hour = 0, minute = 0): Date {
  return new Date(Date.UTC(year, month - 1, day, hour, minute) - JST_OFFSET_MS);
}

/** JST での日付文字列（YYYY-MM-DD） */
export function jstDateString(date: Date): string {
  const p = toJstParts(date);
  return `${p.year}-${pad2(p.month)}-${pad2(p.day)}`;
}

/** JST での時刻文字列（HH:MM） */
export function jstTimeString(date: Date): string {
  const p = toJstParts(date);
  return `${pad2(p.hour)}:${pad2(p.minute)}`;
}

/** 日本時間のオフセット付き ISO 8601 文字列（例: 2026-03-25T15:00:00+09:00） */
export function toJstIso(date: Date): string {
  const p = toJstParts(date);
  const seconds = new Date(date.getTime() + JST_OFFSET_MS).getUTCSeconds();
  return `${jstDateString(date)}T${pad2(p.hour)}:${pad2(p.minute)}:${pad2(seconds)}+09:00`;
}

/** その日の JST 0:00 */
export function startOfJstDay(date: Date): Date {
  const p = toJstParts(date);
  return fromJst(p.year, p.month, p.day);
}

/** "YYYY-MM-DD" を JST の 0:00 として解釈する。不正な日付は null */
export function parseJstDate(value: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) {
    return null;
  }
  const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = fromJst(year, month, day);
  const p = toJstParts(date);
  if (p.year !== year || p.month !== month || p.day !== day) {
    return null;
  }
  return date;
}

/** "HH:MM"（または "H:MM"）を時・分に分解する。不正な値は null */
export function parseTime(value: string): { hour: number; minute: number } | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(value);
  if (!m) {
    return null;
  }
  const hour = Number(m[1]);
  const minute = Number(m[2]);
  if (hour > 23 || minute > 59) {
    return null;
  }
  return { hour, minute };
}

/**
 * JST のカレンダー上で月を加減する（旧システムの Rails `n.months.ago` と同じ挙動）。
 * 移動先の月に同じ日が無い場合は月末に丸める（例: 3/31 の1か月前は 2/28 または 2/29）。
 */
export function addJstMonths(date: Date, months: number): Date {
  const p = toJstParts(date);
  const totalMonths = p.year * 12 + (p.month - 1) + months;
  const year = Math.floor(totalMonths / 12);
  const month = (totalMonths % 12) + 1;
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const day = Math.min(p.day, lastDay);
  const seconds = new Date(date.getTime() + JST_OFFSET_MS).getUTCSeconds();
  return new Date(
    fromJst(year, month, day, p.hour, p.minute).getTime() +
      seconds * 1000 +
      (date.getTime() % 1000),
  );
}

/** JST の日付文字列に日数を加える */
export function addDaysToDateString(value: string, days: number): string {
  const date = parseJstDate(value);
  if (!date) {
    throw new Error(`invalid date: ${value}`);
  }
  return jstDateString(new Date(date.getTime() + days * DAY_MS));
}

function pad2(n: number) {
  return String(n).padStart(2, "0");
}
