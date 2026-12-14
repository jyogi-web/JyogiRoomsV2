// 日時の表示（常に日本時間で表示する。閲覧する端末のタイムゾーンには依存しない）

const TIME_ZONE = "Asia/Tokyo";

type DateInput = string | Date;
const toDate = (value: DateInput) => (typeof value === "string" ? new Date(value) : value);

const formatters = {
  time: new Intl.DateTimeFormat("ja-JP", {
    timeZone: TIME_ZONE,
    hour: "2-digit",
    minute: "2-digit",
  }),
  monthDay: new Intl.DateTimeFormat("ja-JP", {
    timeZone: TIME_ZONE,
    month: "numeric",
    day: "numeric",
    weekday: "short",
  }),
  fullDate: new Intl.DateTimeFormat("ja-JP", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "numeric",
    day: "numeric",
    weekday: "short",
  }),
  dateTime: new Intl.DateTimeFormat("ja-JP", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }),
};

/** 13:05 */
export const formatTime = (value: DateInput) => formatters.time.format(toDate(value));
/** 12/14(月) */
export const formatMonthDay = (value: DateInput) => formatters.monthDay.format(toDate(value));
/** 2026/12/14(月) */
export const formatFullDate = (value: DateInput) => formatters.fullDate.format(toDate(value));
/** 2026/12/14 13:05 */
export const formatDateTime = (value: DateInput) => formatters.dateTime.format(toDate(value));

/** 日本時間の日付文字列（YYYY-MM-DD） */
export function jstDateString(value: DateInput = new Date()) {
  const d = new Date(toDate(value).getTime() + 9 * 60 * 60 * 1000);
  return d.toISOString().slice(0, 10);
}

/** YYYY-MM-DD に日数を加える */
export function addDays(date: string, days: number) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** 3時間5分 / 45分 */
export function formatDuration(totalSeconds: number) {
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  return hours > 0 ? `${hours}時間${minutes}分` : `${minutes}分`;
}

/** 入室からの経過時間（例: 1時間20分） */
export function elapsedSince(value: DateInput, now = new Date()) {
  return formatDuration(Math.max(0, Math.floor((now.getTime() - toDate(value).getTime()) / 1000)));
}
