// 統計の期間（旧システムの StatsHelper::PERIOD_OPTIONS と同じ）
// サーバーは「今日（today）」にも対応しているが、これは Discord 用なので Web では選べない
export const PERIOD_OPTIONS = [
  { value: "week", label: "1週間" },
  { value: "month", label: "1ヶ月" },
  { value: "half_year", label: "半年間" },
  { value: "year", label: "1年間" },
  { value: "all", label: "全期間" },
] as const;

export type Period = (typeof PERIOD_OPTIONS)[number]["value"];

/** URL の period を検証する。不正な値は全期間として扱う */
export function parsePeriod(value: string | null): Period {
  return PERIOD_OPTIONS.find((o) => o.value === value)?.value ?? "all";
}

export function periodLabel(period: Period) {
  return PERIOD_OPTIONS.find((o) => o.value === period)?.label ?? "全期間";
}

/** ヒートマップは過去1年分までしか表示しないため、全期間でも「1年間」と表示する */
export function heatmapPeriodLabel(period: Period) {
  return period === "all" ? "1年間" : periodLabel(period);
}
