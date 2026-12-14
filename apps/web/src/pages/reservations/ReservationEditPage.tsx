// 予約の編集（旧システムの reservations/edit を移植したもの）
// 日付は変更できない（旧システムと同じ）。時間と利用目的のみ変更する。
import { useEffect } from "react";
import { useNavigate, useParams } from "react-router";
import { QueryState } from "../../components/QueryState.tsx";
import { useToast } from "../../components/Toast.tsx";
import { api, call } from "../../lib/api.ts";
import { formatTime, jstDateString } from "../../lib/format.ts";
import { useApiMutation } from "../../lib/mutation.ts";
import { queryKeys } from "../../lib/queries.ts";
import { BackHeader } from "./BackHeader.tsx";
import { monthLink } from "./dates.ts";
import { ExistingReservations } from "./ExistingReservations.tsx";
import { useReservationQuery } from "./queries.ts";
import type { ReservationFormValues } from "./ReservationForm.tsx";
import { ReservationForm } from "./ReservationForm.tsx";

export function ReservationEditPage() {
  const { id = "" } = useParams();
  const query = useReservationQuery(id);
  const navigate = useNavigate();
  const toast = useToast();

  // 他のユーザーの予約は（管理者以外）編集できないので、カレンダーに戻す
  const canEdit = query.data?.canEdit;
  useEffect(() => {
    if (canEdit === false) {
      toast.error("他のユーザーの予約は編集・削除できません");
      void navigate("/reservations", { replace: true });
    }
  }, [canEdit, toast, navigate]);

  return (
    <div className="mx-auto max-w-md px-4 py-8">
      <BackHeader
        backTo={
          query.data ? monthLink(jstDateString(query.data.reservation.startAt)) : "/reservations"
        }
        title="📅 予約の編集"
      />

      <QueryState query={query}>
        {(data) => (data.canEdit ? <EditContent reservation={data.reservation} /> : null)}
      </QueryState>
    </div>
  );
}

function EditContent({
  reservation,
}: {
  reservation: { id: number; startAt: string; endAt: string; purpose: string | null };
}) {
  const navigate = useNavigate();
  const date = jstDateString(reservation.startAt);

  const update = useApiMutation({
    mutationFn: (values: ReservationFormValues) =>
      call(
        api.api.reservations[":id"].$patch({
          param: { id: String(reservation.id) },
          json: {
            date,
            startTime: values.startTime,
            endTime: values.endTime,
            purpose: values.purpose,
          },
        }),
      ),
    successMessage: "予約を更新しました",
    invalidate: [queryKeys.reservations],
    onSuccess: () => void navigate("/reservations"),
  });

  return (
    <>
      <ExistingReservations date={date} excludeId={reservation.id} showEmptyMessage={false} />

      <div className="card p-6">
        <ReservationForm
          date={date}
          initialValues={{
            startTime: formatTime(reservation.startAt),
            endTime: formatTime(reservation.endAt),
            purpose: reservation.purpose ?? "",
            notifyKeyHolders: false,
          }}
          submitText="予約を更新する"
          showNotifyOption={false}
          isPending={update.isPending}
          onSubmit={(values) => update.mutate(values)}
        />
      </div>
    </>
  );
}
