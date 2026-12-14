// 日付ごとの予約一覧（旧システムの reservations/show_date を移植したもの）
import { Navigate, useParams } from "react-router";
import { QueryState } from "../../components/QueryState.tsx";
import { BackHeader } from "./BackHeader.tsx";
import { formatDateWithWeekday, isDateString, monthLink } from "./dates.ts";
import { useReservationsOfDateQuery } from "./queries.ts";
import { ReservationList } from "./ReservationList.tsx";

export function ReservationDatePage() {
  const { date = "" } = useParams();
  // 日付として正しくない URL はカレンダーに戻す
  if (!isDateString(date)) return <Navigate to="/reservations" replace />;
  return <DateContent date={date} />;
}

function DateContent({ date }: { date: string }) {
  const query = useReservationsOfDateQuery(date);

  return (
    <div className="mx-auto max-w-md px-4 py-8">
      <BackHeader backTo={monthLink(date)} title={`📅 ${formatDateWithWeekday(date)}`} />

      <QueryState query={query}>
        {(data) =>
          data.reservations.length > 0 ? (
            <ReservationList reservations={data.reservations} />
          ) : (
            <div className="card py-8 text-center text-gray-500">この日の予約はありません</div>
          )
        }
      </QueryState>
    </div>
  );
}
