// 予約画面で使うデータ取得
// queryKey は ["reservations", ...] で始めて、予約を変更したあとに ["reservations"] でまとめて再取得できるようにする
import { useQuery } from "@tanstack/react-query";
import { api, call } from "../../lib/api.ts";
import { addDays } from "../../lib/format.ts";
import { queryKeys } from "../../lib/queries.ts";

/** 開始日が from 以上 to 未満（YYYY-MM-DD）の予約 */
export function useReservationsQuery(from: string, to: string) {
  return useQuery({
    queryKey: [...queryKeys.reservations, "range", from, to],
    queryFn: () => call(api.api.reservations.$get({ query: { from, to } })),
  });
}

/** 指定した1日の予約 */
export function useReservationsOfDateQuery(date: string) {
  return useReservationsQuery(date, addDays(date, 1));
}

/** 予約1件と、ログイン中のユーザーが編集できるか */
export function useReservationQuery(id: string) {
  return useQuery({
    queryKey: [...queryKeys.reservations, "detail", id],
    queryFn: () => call(api.api.reservations[":id"].$get({ param: { id } })),
  });
}
