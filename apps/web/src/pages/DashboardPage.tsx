// ホーム（旧システムの dashboard/index を移植したもの）
// 部室状況・今後の予約・鍵の所持者をまとめて表示する
import { Link } from "react-router";
import { Icon } from "../components/Icons.tsx";
import { QueryState } from "../components/QueryState.tsx";
import { ReservationRow } from "../components/ReservationItem.tsx";
import { OpenBadge, UnknownBadge } from "../components/RoomBadge.tsx";
import { UserAvatar } from "../components/UserAvatar.tsx";
import { useMe } from "../lib/auth.tsx";
import { useRoomsQuery, useUpcomingReservationsQuery } from "../lib/queries.ts";

const MAX_AVATARS = 5;

export function DashboardPage() {
  const me = useMe();
  const rooms = useRoomsQuery();
  const reservations = useUpcomingReservationsQuery();

  return (
    <div className="space-y-6 px-4 py-6 md:px-8">
      <div className="flex items-center justify-between">
        <h2 className="text-xl font-bold text-gray-800">🚪 部室状況</h2>
        {!me.hasCard && (
          <Link
            to="/card"
            className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-sm font-medium text-white transition-colors hover:bg-primary-hover"
          >
            <Icon name="card" className="h-4 w-4" />
            学生証を登録
          </Link>
        )}
      </div>

      <QueryState query={rooms}>
        {(data) => (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {data.rooms.map((room) =>
              room.ok ? (
                <Link
                  key={room.room.id}
                  to="/rooms"
                  className={`card flex items-center justify-between p-4 ${room.isOpen ? "" : "!border-gray-200 !bg-gray-100"}`}
                >
                  <h3 className="text-base font-bold text-gray-800">{room.room.name}</h3>
                  <div className="flex items-center gap-3">
                    <div className="flex items-center gap-1.5">
                      {room.occupants.length > 0 && (
                        <div className="flex -space-x-1.5">
                          {room.occupants.slice(0, MAX_AVATARS).map((o) => (
                            <UserAvatar key={o.user.id} user={o.user} size="xs" />
                          ))}
                          {room.occupants.length > MAX_AVATARS && (
                            <span className="flex h-6 w-6 items-center justify-center rounded-full border-2 border-white bg-gray-200 text-[10px] font-bold text-gray-600 shadow-sm">
                              +{room.occupants.length - MAX_AVATARS}
                            </span>
                          )}
                        </div>
                      )}
                      <span className="text-sm text-gray-600">{room.occupants.length}人</span>
                    </div>
                    <OpenBadge isOpen={room.isOpen} />
                  </div>
                </Link>
              ) : (
                <div key={room.room.id} className="card flex items-center justify-between p-4">
                  <h3 className="text-base font-bold text-gray-800">{room.room.name}</h3>
                  <UnknownBadge />
                </div>
              ),
            )}
          </div>
        )}
      </QueryState>

      <div className="my-6 h-px bg-gray-200" />

      <h2 className="text-xl font-bold text-gray-800">📅 今後の予約</h2>
      <QueryState query={reservations}>
        {(data) => (
          <div className="grid max-w-lg gap-2">
            {data.reservations.length > 0 ? (
              data.reservations.map((r) => <ReservationRow key={r.id} reservation={r} />)
            ) : (
              <div className="card py-8 text-center text-gray-500">予約はありません</div>
            )}
          </div>
        )}
      </QueryState>

      <div className="my-6 h-px bg-gray-200" />

      <h2 className="mb-4 text-xl font-bold text-gray-800">🔑 現在の鍵持ち</h2>
      <QueryState query={rooms}>
        {(data) => (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {data.rooms.map((room) => (
              <div key={room.room.id} className="card p-5">
                <h3 className="mb-4 text-lg font-bold text-gray-800">{room.room.name}</h3>
                {!room.ok ? (
                  <p className="text-sm text-amber-700">⚠️ 取得できませんでした</p>
                ) : room.keyHolders.length === 0 ? (
                  <p className="text-sm text-gray-400">鍵持ちはいません</p>
                ) : (
                  <div className="flex flex-wrap gap-x-2 gap-y-2">
                    {room.keyHolders.map((user) => (
                      <div
                        key={user.id}
                        className="flex w-14 flex-col items-center gap-2"
                        title={user.displayName}
                      >
                        <UserAvatar user={user} />
                        <p className="line-clamp-2 w-full text-center text-xs font-medium text-gray-700">
                          {user.displayName}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </QueryState>
    </div>
  );
}
