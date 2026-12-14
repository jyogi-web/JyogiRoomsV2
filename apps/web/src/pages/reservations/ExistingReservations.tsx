// 予約フォームの上に表示する「この日の予約状況」（空き時間を確認しながら予約するため）
import { Icon } from "../../components/Icons.tsx";
import { QueryState } from "../../components/QueryState.tsx";
import { useReservationsOfDateQuery } from "./queries.ts";
import { ReservationList } from "./ReservationList.tsx";

export function ExistingReservations({
  date,
  excludeId,
  showEmptyMessage,
}: {
  date: string;
  /** 編集中の予約自身は一覧に含めない */
  excludeId?: number;
  showEmptyMessage: boolean;
}) {
  const query = useReservationsOfDateQuery(date);

  return (
    <QueryState query={query}>
      {(data) => {
        const reservations = data.reservations.filter((r) => r.id !== excludeId);
        if (reservations.length > 0) {
          return (
            <div className="mb-8 rounded-xl border border-blue-100 bg-blue-50 p-4">
              <h2 className="mb-3 flex items-center gap-2 text-sm font-bold text-blue-800">
                <Icon name="clock" className="h-4 w-4" />
                この日の予約状況
              </h2>
              <ReservationList reservations={reservations} />
            </div>
          );
        }
        return showEmptyMessage ? (
          <div className="mb-8 rounded-xl border border-gray-100 bg-gray-50 p-4 text-center text-sm text-gray-500">
            この日の予約はまだありません
          </div>
        ) : null;
      }}
    </QueryState>
  );
}
