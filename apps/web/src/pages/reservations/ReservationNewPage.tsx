// 予約の作成（旧システムの reservations/new を移植したもの）
// 予約する日付は ?date=YYYY-MM-DD で指定する（省略・不正な場合は今日）
import { useNavigate, useSearchParams } from "react-router";
import { api, call } from "../../lib/api.ts";
import { jstDateString } from "../../lib/format.ts";
import { useApiMutation } from "../../lib/mutation.ts";
import { queryKeys } from "../../lib/queries.ts";
import { BackHeader } from "./BackHeader.tsx";
import { isDateString, monthLink } from "./dates.ts";
import { ExistingReservations } from "./ExistingReservations.tsx";
import type { ReservationFormValues } from "./ReservationForm.tsx";
import { ReservationForm } from "./ReservationForm.tsx";

const INITIAL_VALUES: ReservationFormValues = {
  startTime: "13:00",
  endTime: "13:00",
  purpose: "",
  notifyKeyHolders: true,
};

export function ReservationNewPage() {
  const [searchParams] = useSearchParams();
  const dateParam = searchParams.get("date");
  const date = dateParam && isDateString(dateParam) ? dateParam : jstDateString();
  const navigate = useNavigate();

  const create = useApiMutation({
    mutationFn: (values: ReservationFormValues) =>
      call(api.api.reservations.$post({ json: { date, ...values } })),
    successMessage: "予約を作成しました",
    invalidate: [queryKeys.reservations],
    onSuccess: () => void navigate("/reservations"),
  });

  return (
    <div className="mx-auto max-w-md px-4 py-8">
      <BackHeader backTo={monthLink(date)} title="📅 予約" />

      <ExistingReservations date={date} showEmptyMessage />

      <div className="card overflow-hidden p-4 sm:p-6">
        <ReservationForm
          date={date}
          initialValues={INITIAL_VALUES}
          submitText="予約を作成する"
          showNotifyOption
          isPending={create.isPending}
          onSubmit={(values) => create.mutate(values)}
        />
      </div>
    </div>
  );
}
