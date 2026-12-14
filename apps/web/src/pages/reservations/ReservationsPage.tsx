// 部室予約のカレンダー（旧システムの reservations/index を移植したもの）
// 表示する月は ?month=YYYY-MM で指定する（省略時は今月）
import { Link, useSearchParams } from "react-router";
import { Icon } from "../../components/Icons.tsx";
import { QueryState } from "../../components/QueryState.tsx";
import type { ReservationView } from "../../components/ReservationItem.tsx";
import { addDays, jstDateString } from "../../lib/format.ts";
import { CalendarDay } from "./CalendarDay.tsx";
import { addMonths, calendarDays, isMonthString } from "./dates.ts";
import { useReservationsQuery } from "./queries.ts";

const WEEKDAY_LABELS = ["日", "月", "火", "水", "木", "金", "土"];

export function ReservationsPage() {
  const [searchParams] = useSearchParams();
  const today = jstDateString();
  const thisMonth = today.slice(0, 7);
  const monthParam = searchParams.get("month");
  const month = monthParam && isMonthString(monthParam) ? monthParam : thisMonth;

  const days = calendarDays(month);
  // 表示するマスの範囲（前後の月の日付を含む）の予約をまとめて取得する
  const reservations = useReservationsQuery(days[0], addDays(days[days.length - 1], 1));

  const [year, monthNumber] = month.split("-").map(Number);

  return (
    <div className="space-y-6 px-1 py-6 md:px-8">
      <div className="px-4 md:px-0">
        <h1 className="text-2xl font-bold text-gray-800">📅 部室予約</h1>
        <p className="mt-1 text-sm text-gray-600">予約を作成/編集したい日付をタップ</p>
      </div>

      <div className="mb-4 flex items-end justify-between gap-3">
        <h2 className="text-xl font-semibold whitespace-nowrap text-gray-700">
          {year}年 {monthNumber}月
        </h2>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {month !== thisMonth && (
            <Link
              to="/reservations"
              className="inline-flex items-center rounded-lg bg-primary px-3 py-1.5 text-sm font-medium whitespace-nowrap text-white transition-colors hover:bg-primary-hover"
            >
              今月
            </Link>
          )}
          <Link
            to={`/reservations?month=${addMonths(month, -1)}`}
            className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-sm font-medium whitespace-nowrap text-gray-700 transition-colors hover:bg-gray-50"
          >
            <Icon name="arrowLeft" className="h-4 w-4 text-gray-600" />
            <span>前の月</span>
          </Link>
          <Link
            to={`/reservations?month=${addMonths(month, 1)}`}
            className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-sm font-medium whitespace-nowrap text-gray-700 transition-colors hover:bg-gray-50"
          >
            <span>次の月</span>
            <Icon name="arrowLeft" className="h-4 w-4 rotate-180 text-gray-600" />
          </Link>
        </div>
      </div>

      <div className="overflow-hidden rounded-xl border border-gray-100 bg-white shadow-sm">
        <div className="grid grid-cols-7 border-b border-gray-100 bg-gray-50/50 py-2 text-center">
          {WEEKDAY_LABELS.map((label, index) => (
            <div
              key={label}
              className={`text-xs font-semibold ${
                index === 0 ? "text-red-500" : index === 6 ? "text-blue-500" : "text-gray-500"
              }`}
            >
              {label}
            </div>
          ))}
        </div>

        <QueryState query={reservations}>
          {(data) => {
            // 日付ごとにまとめる（サーバーから開始時刻順で返る）
            const byDate = new Map<string, ReservationView[]>();
            for (const reservation of data.reservations) {
              const date = jstDateString(reservation.startAt);
              byDate.set(date, [...(byDate.get(date) ?? []), reservation]);
            }
            return (
              <div className="grid auto-rows-min grid-cols-7 gap-px border-b border-gray-100 bg-gray-100">
                {days.map((date) => (
                  <CalendarDay
                    key={date}
                    date={date}
                    month={month}
                    today={today}
                    reservations={byDate.get(date) ?? []}
                  />
                ))}
              </div>
            );
          }}
        </QueryState>
      </div>
    </div>
  );
}
