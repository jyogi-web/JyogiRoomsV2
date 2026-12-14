// 予約の一覧（予約者本人・管理者には編集・削除ボタンを表示する）
import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { Icon } from "../../components/Icons.tsx";
import type { ReservationView } from "../../components/ReservationItem.tsx";
import { ReservationListItem } from "../../components/ReservationItem.tsx";
import { api, call } from "../../lib/api.ts";
import { useMe } from "../../lib/auth.tsx";
import { useApiMutation } from "../../lib/mutation.ts";
import { queryKeys } from "../../lib/queries.ts";

export function ReservationList({ reservations }: { reservations: ReservationView[] }) {
  const me = useMe();
  // 表示した時点の時刻（開始済みの予約かどうかの判定に使う）
  const [now] = useState(() => Date.now());
  return (
    <div className="space-y-2">
      {reservations.map((reservation) => {
        const canManage = reservation.user.id === me.user.id || me.permissions.adminOrManager;
        return (
          <ReservationListItem
            key={reservation.id}
            reservation={reservation}
            actions={
              canManage ? (
                <ReservationActions
                  reservation={reservation}
                  started={new Date(reservation.startAt).getTime() <= now}
                />
              ) : undefined
            }
          />
        );
      })}
    </div>
  );
}

function ReservationActions({
  reservation,
  started,
}: {
  reservation: ReservationView;
  /** 開始済みの予約はサーバー側で更新できない（開始時刻が過去になる）ため、編集ボタンを出さない */
  started: boolean;
}) {
  const navigate = useNavigate();
  const remove = useApiMutation({
    mutationFn: () =>
      call(api.api.reservations[":id"].$delete({ param: { id: String(reservation.id) } })),
    successMessage: "予約を削除しました",
    invalidate: [queryKeys.reservations],
    onSuccess: () => void navigate("/reservations"),
  });

  return (
    <>
      {!started && (
        <Link
          to={`/reservations/${reservation.id}/edit`}
          title="編集"
          className="rounded-full p-1 text-gray-400 transition-colors hover:bg-blue-50 hover:text-blue-500"
        >
          <Icon name="pencil" className="h-4 w-4" />
        </Link>
      )}
      <button
        type="button"
        title="削除"
        disabled={remove.isPending}
        className="flex cursor-pointer items-center justify-center rounded-full border-0 bg-transparent p-1 text-gray-400 transition-colors hover:bg-red-50 hover:text-red-500 disabled:cursor-not-allowed disabled:opacity-50"
        onClick={() => {
          if (window.confirm("予約を削除しますか？\nこの操作は取り消せません。")) remove.mutate();
        }}
      >
        <Icon name="trash" className="h-4 w-4" />
      </button>
    </>
  );
}
