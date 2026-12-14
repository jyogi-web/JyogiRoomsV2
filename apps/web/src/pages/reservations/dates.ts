// 予約画面で使う日付の計算
// 日付は YYYY-MM-DD、月は YYYY-MM の文字列のまま扱い、閲覧する端末のタイムゾーンに左右されないようにする
import { addDays } from "../../lib/format.ts";

const WEEKDAYS = ["日", "月", "火", "水", "木", "金", "土"];

/** YYYY-MM-DD の形式で、実在する日付か（2026-02-31 などは false） */
export function isDateString(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/** YYYY-MM の形式か */
export function isMonthString(value: string) {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
}

/** 曜日（0: 日曜 〜 6: 土曜） */
function weekdayOf(date: string) {
  return new Date(`${date}T00:00:00Z`).getUTCDay();
}

/** 2026年12月14日 (月) */
export function formatDateWithWeekday(date: string) {
  const [year, month, day] = date.split("-");
  return `${year}年${month}月${day}日 (${WEEKDAYS[weekdayOf(date)]})`;
}

/** YYYY-MM に月数を加える */
export function addMonths(month: string, count: number) {
  const [year, monthNumber] = month.split("-").map(Number);
  const index = year * 12 + (monthNumber - 1) + count;
  const newYear = String(Math.floor(index / 12)).padStart(4, "0");
  const newMonth = String((index % 12) + 1).padStart(2, "0");
  return `${newYear}-${newMonth}`;
}

/** カレンダーに表示する日付の一覧（日曜始まり。前後の月の日付も含めて週単位で埋める） */
export function calendarDays(month: string) {
  const first = `${month}-01`;
  const last = addDays(`${addMonths(month, 1)}-01`, -1);
  const start = addDays(first, -weekdayOf(first));
  const end = addDays(last, 6 - weekdayOf(last));
  const days: string[] = [];
  for (let day = start; day <= end; day = addDays(day, 1)) days.push(day);
  return days;
}

/** その日付を含む月のカレンダーへのリンク */
export function monthLink(date: string) {
  return `/reservations?month=${date.slice(0, 7)}`;
}
