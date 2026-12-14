// 鍵管理（旧システムの keys/index を移植したもの）
// 全部室の鍵の所持者を表示し、譲渡・割り当て・解除の画面へ案内する
import { Link } from "react-router";
import { QueryState } from "../../components/QueryState.tsx";
import { UserAvatar } from "../../components/UserAvatar.tsx";
import { api, call } from "../../lib/api.ts";
import { useMe } from "../../lib/auth.tsx";
import { useApiMutation } from "../../lib/mutation.ts";
import { useKeysQuery } from "../../lib/queries.ts";
import { KeyNotice, keyMutationInvalidate } from "./KeyPageParts.tsx";

type RoomKeys = NonNullable<ReturnType<typeof useKeysQuery>["data"]>["rooms"][number];

export function KeysPage() {
  const me = useMe();

  // 鍵持ちと管理者のみ利用できる（ナビにも同じ条件で表示している）
  if (!me.permissions.adminOrManager && me.keyRoomIds.length === 0) {
    return (
      <div className="space-y-6 px-4 py-6 md:px-8">
        <KeyNotice
          message="鍵持ちまたは開発者/管理者のみアクセスできます"
          link={{ to: "/", label: "ホームへ戻る" }}
        />
      </div>
    );
  }
  return <KeyRooms />;
}

function KeyRooms() {
  const keys = useKeysQuery();
  return (
    <div className="space-y-6 px-4 py-6 md:px-8">
      <h1 className="text-2xl font-bold text-gray-800">🔑 鍵管理</h1>
      <QueryState query={keys}>
        {(data) => (
          <div className="space-y-4">
            {data.rooms.map((room) => (
              <RoomKeysCard key={room.room.id} room={room} />
            ))}
          </div>
        )}
      </QueryState>
    </div>
  );
}

function RoomKeysCard({ room }: { room: RoomKeys }) {
  const me = useMe();
  const canManage = me.permissions.adminOrManager;
  const roomId = String(room.room.id);

  const unassign = useApiMutation({
    mutationFn: (userId: number) =>
      call(api.api.rooms[":roomId"].key.unassign.$post({ param: { roomId }, json: { userId } })),
    successMessage: "鍵の割り当てを解除しました",
    invalidate: keyMutationInvalidate,
  });

  const holders = room.keys.flatMap((key) =>
    key.holder ? [{ keyId: key.id, user: key.holder }] : [],
  );
  const unassignedCount = room.keys.length - holders.length;

  return (
    <div className="card p-5">
      <div className="md:flex md:items-center md:gap-6">
        <h2 className="mb-3 text-lg font-bold text-gray-800 md:mb-0 md:w-28 md:shrink-0">
          {room.room.name}
        </h2>

        <div className="flex-1">
          {holders.length > 0 ? (
            <div className="grid grid-cols-2 gap-3 md:flex md:flex-wrap md:gap-3">
              {holders.map(({ keyId, user }) => {
                // 一般部員は自分の鍵だけ譲渡できる。解除は開発者・管理者のみ
                const canTransfer = canManage || user.id === me.user.id;
                return (
                  <div
                    key={keyId}
                    className="flex flex-col rounded-lg border border-gray-200 bg-gray-50 p-3 md:w-36"
                  >
                    <div className="flex flex-col items-center gap-2">
                      <UserAvatar user={user} size="small" />
                      <p
                        className="line-clamp-2 text-center text-xs font-medium text-gray-700"
                        title={user.displayName}
                      >
                        {user.displayName}
                      </p>
                    </div>

                    {canTransfer && (
                      <div className="mt-2 flex items-center gap-2 border-t border-gray-200 pt-2">
                        <Link
                          to={`/keys/${room.room.id}/transfer?from=${user.id}`}
                          className="flex-1 rounded-md bg-primary px-2.5 py-1.5 text-center text-xs font-medium text-white transition-colors hover:bg-primary-hover"
                        >
                          譲渡
                        </Link>
                        {canManage && (
                          <button
                            type="button"
                            disabled={unassign.isPending}
                            className="flex-1 rounded-md bg-red-500 px-2.5 py-1.5 text-center text-xs font-medium text-white transition-colors hover:bg-red-600 disabled:opacity-50"
                            onClick={() => {
                              if (
                                window.confirm(`${user.displayName} の鍵の割り当てを解除しますか？`)
                              ) {
                                unassign.mutate(user.id);
                              }
                            }}
                          >
                            解除
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="text-sm text-gray-400">未設定</p>
          )}
        </div>

        {canManage && unassignedCount > 0 && (
          <div className="mt-3 flex items-center gap-2 md:mt-0 md:shrink-0">
            <p className="text-sm text-gray-500">未割り当て: {unassignedCount}本</p>
            <Link
              to={`/keys/${room.room.id}/assign`}
              className="rounded-md bg-green-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-green-700"
            >
              割り当て
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}
