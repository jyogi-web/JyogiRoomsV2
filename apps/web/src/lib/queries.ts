// 複数の画面で使うデータ取得（React Query）
// queryKey は更新後の再取得（useApiMutation の invalidate）にも使う
import type { QueryKey } from "@tanstack/react-query";
import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { useIsUserActive } from "./activity.ts";
import { api, call } from "./api.ts";
import { addDays } from "./format.ts";

export const queryKeys = {
  rooms: ["rooms"],
  keys: ["keys"],
  users: ["users"],
  upcomingReservations: ["reservations", "upcoming"],
  reservations: ["reservations"],
  card: ["card"],
  device: ["device"],
  me: ["me"],
  games: ["games"],
  visitPlans: ["visit-plans"],
  gameStatus: ["games", "status"],
  gameTitles: ["games", "titles"],
  gameHistory: ["games", "history"],
} as const;

/**
 * 画面を開いている間は定期的に更新するデータ。
 * ただし、しばらく操作がない場合は更新を止める（再び操作すると再開し、すぐに最新の状態を取得する）
 */
function useLiveQuery<T>(queryKey: QueryKey, queryFn: () => Promise<T>) {
  const active = useIsUserActive();
  const query = useQuery({
    queryKey,
    queryFn,
    refetchInterval: active ? LIVE_REFRESH_MS : false,
  });
  // 操作が再開されたとき、表示が古ければすぐに取得し直す
  const { refetch, dataUpdatedAt } = query;
  useEffect(() => {
    if (active && Date.now() - dataUpdatedAt > LIVE_REFRESH_MS) void refetch();
  }, [active, dataUpdatedAt, refetch]);
  return query;
}

const LIVE_REFRESH_MS = 30_000;

/** 全部室の状況 */
export const useRoomsQuery = () => useLiveQuery(queryKeys.rooms, fetchRooms);

/** 自分の端末と、部室の Wi-Fi への接続を確認できている部室 */
export const useDeviceQuery = () => useLiveQuery(queryKeys.device, fetchDevice);

/** プレイ中のゲームと参加者 */
export const useGameStatusQuery = () => useLiveQuery(queryKeys.gameStatus, fetchGameStatus);

/** 選べるゲームの名前（よく遊ばれている順。管理者には候補から外したものも含む） */
export function useGameTitlesQuery() {
  return useQuery({
    queryKey: queryKeys.gameTitles,
    queryFn: () => call(api.api.games.titles.$get()),
  });
}

export function useUpcomingReservationsQuery() {
  return useQuery({
    queryKey: queryKeys.upcomingReservations,
    queryFn: () => call(api.api.reservations.upcoming.$get()),
  });
}

/** from（YYYY-MM-DD）から days 日分の来室予定 */
export function useVisitPlansQuery(from: string, days: number) {
  return useQuery({
    queryKey: [...queryKeys.visitPlans, from, days],
    queryFn: () => fetchVisitPlans(from, addDays(from, days)),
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
const fetchDevice = () => call(api.api.device.$get());
export type GameStatus = Awaited<ReturnType<typeof fetchGameStatus>>;
const fetchGameStatus = () => call(api.api.games.status.$get());
export type GameSession = GameStatus["sessions"][number];
const fetchVisitPlans = (from: string, to: string) =>
  call(api.api["visit-plans"].$get({ query: { from, to } }));
export type VisitPlan = Awaited<ReturnType<typeof fetchVisitPlans>>["plans"][number];
export type RoomResult = RoomsResponse["rooms"][number];
export type OkRoom = Extract<RoomResult, { ok: true }>;
