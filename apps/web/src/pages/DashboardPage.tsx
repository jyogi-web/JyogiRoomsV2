// ホーム（旧システムの dashboard/index を移植したもの）
// 部室状況・今後の予約・鍵の所持者をまとめて表示する
import { Link } from "react-router";
import { Icon } from "../components/Icons.tsx";
import { QueryState } from "../components/QueryState.tsx";
import { ReservationRow } from "../components/ReservationItem.tsx";
import { OpenBadge, UnknownBadge } from "../components/RoomBadge.tsx";
import { UserAvatar } from "../components/UserAvatar.tsx";
import { useMe } from "../lib/auth.tsx";
import { jstDateString } from "../lib/format.ts";
import { formatSlots } from "./plans/slots.ts";
import {
  useGameStatusQuery,
  useRoomsQuery,
  useUpcomingReservationsQuery,
  useVisitPlansQuery,
} from "../lib/queries.ts";

const MAX_AVATARS = 5;

export function DashboardPage() {
  const me = useMe();
  const rooms = useRoomsQuery();
  const games = useGameStatusQuery();
  const plans = useVisitPlansQuery(jstDateString(), 1);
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

      <h2 className="text-xl font-bold text-gray-800">🎮 ゲーム状況</h2>
      <QueryState query={games}>
        {(data) => (
          <div className="grid max-w-lg gap-2">
            {data.sessions.map((s) => (
              <Link key={s.id} to="/games" className="card flex items-center justify-between gap-3">
                <span className="min-w-0">
                  <span className="block truncate font-bold text-gray-800">{s.game.name}</span>
                  {s.note && <span className="block truncate text-xs text-gray-500">{s.note}</span>}
                </span>
                <span className="shrink-0 text-sm text-gray-600">
                  {s.recruitCount && `📣 @${s.recruitCount} 募集中・`}
                  {s.participants.length}人
                </span>
              </Link>
            ))}
            {data.sessions.length === 0 && (
              <div className="card py-8 text-center text-gray-500">
                プレイ中のゲームはありません
              </div>
            )}
            {/* 報告し忘れを減らすため、第２部室にいてゲームに参加していない人に案内する */}
            {data.isInside && !data.sessions.some((s) => s.isJoined) && (
              <Link to="/games" className="btn btn-primary">
                ゲームを始める・参加する
              </Link>
            )}
          </div>
        )}
      </QueryState>

      <div className="my-6 h-px bg-gray-200" />

      <div className="flex max-w-lg items-center justify-between">
        <h2 className="text-xl font-bold text-gray-800">🙋 今日の来室予定</h2>
        <Link to="/plans" className="btn btn-secondary text-sm">
          予定を見る・登録
        </Link>
      </div>
      <QueryState query={plans}>
        {(data) => (
          <div className="grid max-w-lg gap-2">
            {data.plans.length > 0 ? (
              data.plans.map((p) => (
                <div key={p.id} className="card flex items-center gap-3 py-3">
                  <UserAvatar user={p.user} size="small" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-gray-800">
                      {p.user.displayName}
                    </p>
                    <p className="text-xs text-gray-500">{p.room.name}</p>
                  </div>
                  <span className="shrink-0 text-sm text-gray-600">{formatSlots(p)}</span>
                </div>
              ))
            ) : (
              <div className="card py-8 text-center text-gray-500">今日の来室予定はありません</div>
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
