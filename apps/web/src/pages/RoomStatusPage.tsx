// 部室状況（旧システムの room_statuses/index を移植したもの）
import { useEffect } from "react";
import { Link } from "react-router";
import { QueryState } from "../components/QueryState.tsx";
import { OpenBadge, UnknownBadge } from "../components/RoomBadge.tsx";
import { UserAvatar } from "../components/UserAvatar.tsx";
import { api, call } from "../lib/api.ts";
import { useMe } from "../lib/auth.tsx";
import { formatTime } from "../lib/format.ts";
import { useApiMutation } from "../lib/mutation.ts";
import type { OkRoom, RoomResult } from "../lib/queries.ts";
import { queryKeys, useRoomsQuery, useWifiQuery } from "../lib/queries.ts";

export function RoomStatusPage() {
  const rooms = useRoomsQuery();

  // 閲覧ログ（どれくらい部室状況が見られているかの把握に使う）
  useEffect(() => {
    void call(api.api["view-logs"].$post({ json: { category: "room_status" } })).catch(() => {});
  }, []);

  return (
    <div className="space-y-6 px-4 py-6 md:px-8">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold text-gray-800">🚪 部室状況</h1>
        <Link to="/rooms/logs" className="btn btn-secondary text-sm">
          📋 ログを見る
        </Link>
      </div>

      <QueryState query={rooms}>
        {(data) => (
          <div className="space-y-4">
            <WifiEntry rooms={data.rooms} />
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
              {data.rooms.map((room) =>
                room.ok ? (
                  <RoomCard key={room.room.id} room={room} />
                ) : (
                  <div key={room.room.id} className="card p-5">
                    <div className="flex items-center justify-between">
                      <h2 className="text-lg font-bold text-gray-800">{room.room.name}</h2>
                      <UnknownBadge />
                    </div>
                    <p className="mt-3 text-sm text-amber-700">{room.error}</p>
                  </div>
                ),
              )}
            </div>
          </div>
        )}
      </QueryState>
    </div>
  );
}

/**
 * 部室の Wi-Fi に接続している間だけ表示する入室ボタン（サーバーでも検証する）
 * Wi-Fi は全部室で共通のため、どの部室にいるかは本人が選ぶ。
 */
function WifiEntry({ rooms }: { rooms: Array<RoomResult> }) {
  const me = useMe();
  const wifi = useWifiQuery();
  const enter = useApiMutation({
    mutationFn: (room: { id: number; name: string }) =>
      call(api.api.rooms[":roomId"].enter.$post({ param: { roomId: String(room.id) } })),
    successMessage: (_, room) => `${room.name}に入室しました`,
    invalidate: [queryKeys.rooms, queryKeys.me, queryKeys.games],
  });

  const isInside = rooms.some((r) => r.ok && r.occupants.some((o) => o.user.id === me.user.id));
  const choices = rooms.filter((r) => wifi.data?.roomIds.includes(r.room.id));
  if (isInside || choices.length === 0) return null;

  return (
    <section className="card p-5">
      <h2 className="text-lg font-bold text-gray-800">📶 どの部室に入室しますか？</h2>
      <p className="mt-1 mb-3 text-sm text-gray-600">今いる部室を選んでください。</p>
      <div className="flex gap-2">
        {choices.map(({ room }) => (
          <button
            key={room.id}
            type="button"
            disabled={enter.isPending}
            className="btn btn-primary flex-1 !px-2 text-sm"
            onClick={() => enter.mutate(room)}
          >
            {room.name}
          </button>
        ))}
      </div>
    </section>
  );
}

function RoomCard({ room }: { room: OkRoom }) {
  const me = useMe();
  const roomId = String(room.room.id);
  // 退室・閉室するとゲームからも抜けるため、ゲーム状況も更新する
  const invalidate = [queryKeys.rooms, queryKeys.me, queryKeys.games];
  const isInside = room.occupants.some((o) => o.user.id === me.user.id);

  const exit = useApiMutation({
    mutationFn: () => call(api.api.rooms[":roomId"].exit.$post({ param: { roomId } })),
    successMessage: `${room.room.name}から退室しました`,
    invalidate,
  });
  const close = useApiMutation({
    mutationFn: () => call(api.api.rooms[":roomId"].close.$post({ param: { roomId } })),
    successMessage: `${room.room.name}を閉室しました`,
    invalidate,
  });
  const open = useApiMutation({
    mutationFn: () => call(api.api.rooms[":roomId"].open.$post({ param: { roomId } })),
    successMessage: `${room.room.name}を開室しました`,
    invalidate,
  });
  const forceExit = useApiMutation({
    mutationFn: (user: { id: number; displayName: string }) =>
      call(
        api.api.rooms[":roomId"]["force-exit"].$post({
          param: { roomId },
          json: { userId: user.id },
        }),
      ),
    successMessage: (_, user) => `${user.displayName}を${room.room.name}から退室させました`,
    invalidate,
  });
  const busy = exit.isPending || close.isPending || open.isPending || forceExit.isPending;

  return (
    <div className={`card p-5 ${room.isOpen ? "" : "!border-gray-200 !bg-gray-100"}`}>
      <div className="mb-4 flex items-center justify-between">
        <h2 className="text-lg font-bold text-gray-800">{room.room.name}</h2>
        <OpenBadge isOpen={room.isOpen} large />
      </div>

      {room.isOpen && room.openedBy && room.openedAt && (
        <p className="mb-3 text-xs text-gray-500">
          {room.openedBy.displayName}が{formatTime(room.openedAt)}に開室
        </p>
      )}

      <div className="mb-4">
        <p className="mb-2 text-sm font-medium text-gray-600">入室中 ({room.occupants.length}人)</p>
        {room.occupants.length > 0 ? (
          <div className="space-y-2">
            {room.occupants.map((occupant) => (
              <div key={occupant.user.id} className="flex items-center gap-2">
                <UserAvatar user={occupant.user} size="small" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-gray-800">
                    {occupant.user.displayName}
                  </p>
                  <p className="text-xs text-gray-500">{formatTime(occupant.enteredAt)} 入室</p>
                </div>
                {occupant.user.id === me.user.id && (
                  <span className="text-xs font-medium text-blue-600">あなた</span>
                )}
                {me.permissions.forceExit && (
                  <button
                    type="button"
                    disabled={busy}
                    className="rounded bg-red-100 px-2 py-1 text-xs font-medium text-red-700 transition-colors hover:bg-red-200"
                    onClick={() => {
                      if (
                        window.confirm(
                          `${occupant.user.displayName}を${room.room.name}から退室させますか？`,
                        )
                      ) {
                        forceExit.mutate(occupant.user);
                      }
                    }}
                  >
                    代理退室
                  </button>
                )}
              </div>
            ))}
          </div>
        ) : (
          <p className="text-sm text-gray-400">入室者はいません</p>
        )}
      </div>

      <div className="flex gap-2">
        {isInside && (
          <button
            type="button"
            disabled={busy}
            className="btn flex-1 bg-orange-500 text-sm text-white hover:bg-orange-600"
            onClick={() => {
              if (window.confirm(`${room.room.name}から退室しますか？`)) exit.mutate();
            }}
          >
            退室する
          </button>
        )}
        {room.canClose && (
          <button
            type="button"
            disabled={busy}
            className="btn flex-1 bg-red-500 text-sm text-white hover:bg-red-600"
            onClick={() => {
              if (
                window.confirm(
                  `${room.room.name}を閉室しますか？\n入室中のメンバーは全員退室されます。`,
                )
              )
                close.mutate();
            }}
          >
            閉室する
          </button>
        )}
        {room.canOpen && (
          <button
            type="button"
            disabled={busy}
            className="btn btn-secondary flex-1 text-sm"
            onClick={() => {
              if (window.confirm(`${room.room.name}を開室しますか？`)) open.mutate();
            }}
          >
            開室する
          </button>
        )}
      </div>
    </div>
  );
}
