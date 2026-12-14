// カレンダーの1日分のマス（旧システムの Calendar::DayComponent を移植したもの）
// 過去の日はその日の予約一覧、今日以降は予約の作成画面へ移動する
import { Link } from "react-router";
import { Icon } from "../../components/Icons.tsx";
import type { ReservationView } from "../../components/ReservationItem.tsx";
import { UserAvatar } from "../../components/UserAvatar.tsx";
import { formatTime } from "../../lib/format.ts";

export function CalendarDay({
  date,
  month,
  today,
  reservations,
}: {
  /** YYYY-MM-DD */
  date: string;
  /** 表示中の月（YYYY-MM） */
  month: string;
  today: string;
  reservations: ReservationView[];
}) {
  const isToday = date === today;
  const isPast = date < today;
  const isCurrentMonth = date.startsWith(month);

  const baseClass = "relative flex min-h-[120px] flex-col gap-0.5 p-1 md:gap-1 md:p-2";
  const containerClass = isPast
    ? `${baseClass} bg-gray-100/50 text-gray-400 transition-colors hover:bg-gray-100`
    : isCurrentMonth
      ? `${baseClass} group bg-white transition-colors hover:bg-gray-50`
      : `${baseClass} bg-gray-50/30 opacity-50 hover:bg-gray-50`;

  const circleBase = "flex h-7 w-7 items-center justify-center rounded-full text-sm font-medium";
  const circleClass = isToday
    ? `${circleBase} bg-primary text-white`
    : isCurrentMonth
      ? `${circleBase} text-gray-700`
      : `${circleBase} text-gray-400`;

  return (
    <Link
      to={isPast ? `/reservations/date/${date}` : `/reservations/new?date=${date}`}
      className={containerClass}
    >
      <div className="flex items-start justify-between">
        <span className={circleClass}>{Number(date.slice(8))}</span>
        {/* 今日以降の日は、ホバーで「予約を追加できる」ことを示す */}
        {!isPast && (
          <span className="text-primary opacity-0 transition-opacity group-hover:opacity-100">
            <Icon name="plus" />
          </span>
        )}
      </div>

      <div className="mt-0.5 flex flex-1 flex-col gap-0.5 overflow-hidden px-0.5 md:mt-1 md:gap-1 md:px-1">
        {reservations.map((reservation) => (
          <div
            key={reservation.id}
            className="flex cursor-default items-center justify-between rounded-sm bg-indigo-50 py-0.5 pr-0.5 pl-0.5 text-[10px] text-indigo-700 shadow-sm transition-shadow hover:shadow-md md:pl-1"
          >
            <span className="w-full leading-tight font-bold whitespace-nowrap md:mr-1 md:w-auto md:truncate">
              {formatTime(reservation.startAt)}
              <span className="hidden md:inline">~{formatTime(reservation.endAt)}</span>
            </span>
            <div className="ml-0.5 flex-shrink-0 md:ml-0">
              <UserAvatar
                user={reservation.user}
                size="xs"
                borderless
                className="!h-3 !w-3 !text-[7px] !shadow-none md:!h-6 md:!w-6 md:!text-[10px]"
              />
            </div>
          </div>
        ))}
      </div>
    </Link>
  );
}
