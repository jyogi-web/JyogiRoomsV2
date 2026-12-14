// 期間の選択（自分の統計・ランキングで共通）
import type { Period } from "./periods.ts";
import { PERIOD_OPTIONS, parsePeriod } from "./periods.ts";

export function PeriodSelect({
  value,
  onChange,
}: {
  value: Period;
  onChange: (value: Period) => void;
}) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium text-gray-600">期間</span>
      <select
        className="input text-sm shadow-sm"
        value={value}
        onChange={(e) => onChange(parsePeriod(e.target.value))}
      >
        {PERIOD_OPTIONS.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}
