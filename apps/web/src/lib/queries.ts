// 複数の画面で使うデータ取得（React Query）
// queryKey は更新後の再取得（useApiMutation の invalidate）にも使う
import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { useIsUserActive } from "./activity.ts";
import { api, call } from "./api.ts";

export const queryKeys = {
  rooms: ["rooms"],
  keys: ["keys"],
  users: ["users"],
  upcomingReservations: ["reservations", "upcoming"],
  reservations: ["reservations"],
  card: ["card"],
  wifi: ["wifi"],
  me: ["me"],
} as const;

/**
 * 全部室の状況。画面を開いている間は定期的に更新する。
 * ただし、しばらく操作がない場合は更新を止める（再び操作すると再開し、すぐに最新の状態を取得する）
 */
export function useRoomsQuery() {
  const active = useIsUserActive();
  const query = useQuery({
    queryKey: queryKeys.rooms,
    queryFn: () => call(api.api.rooms.$get()),
    refetchInterval: active ? ROOMS_REFRESH_MS : false,
  });
  // 操作が再開されたとき、表示が古ければすぐに取得し直す
  const { refetch, dataUpdatedAt } = query;
  useEffect(() => {
    if (active && Date.now() - dataUpdatedAt > ROOMS_REFRESH_MS) void refetch();
  }, [active, dataUpdatedAt, refetch]);
  return query;
}

const ROOMS_REFRESH_MS = 30_000;

/** この端末が接続している Wi-Fi の部室（Web から入室できる部室）。部室状況と同じ間隔で更新する */
export function useWifiQuery() {
  const active = useIsUserActive();
  return useQuery({
    queryKey: queryKeys.wifi,
    queryFn: () => call(api.api.wifi.$get()),
    refetchInterval: active ? ROOMS_REFRESH_MS : false,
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
