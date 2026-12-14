// 複数の画面で使うデータ取得（React Query）
// queryKey は更新後の再取得（useApiMutation の invalidate）にも使う
import { useQuery } from "@tanstack/react-query";
import { api, call } from "./api.ts";

export const queryKeys = {
  rooms: ["rooms"],
  keys: ["keys"],
  users: ["users"],
  upcomingReservations: ["reservations", "upcoming"],
  reservations: ["reservations"],
  card: ["card"],
  me: ["me"],
} as const;

/** 全部室の状況。部室状況は変化するため、画面を開いている間は定期的に更新する */
export function useRoomsQuery() {
  return useQuery({
    queryKey: queryKeys.rooms,
    queryFn: () => call(api.api.rooms.$get()),
    refetchInterval: 30_000,
  });
}

export function useUpcomingReservationsQuery() {
  return useQuery({
    queryKey: queryKeys.upcomingReservations,
    queryFn: () => call(api.api.reservations.upcoming.$get()),
  });
}

export function useKeysQuery() {
  return useQuery({ queryKey: queryKeys.keys, queryFn: () => call(api.api.keys.$get()) });
}

/** ユーザー一覧（鍵の譲渡先の選択など） */
export function useUsersQuery() {
  return useQuery({
    queryKey: queryKeys.users,
    queryFn: () => call(api.api.users.$get()),
    staleTime: 5 * 60_000,
  });
}

export type RoomsResponse = Awaited<ReturnType<typeof fetchRooms>>;
const fetchRooms = () => call(api.api.rooms.$get());
export type RoomResult = RoomsResponse["rooms"][number];
export type OkRoom = Extract<RoomResult, { ok: true }>;
