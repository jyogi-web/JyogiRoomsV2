// 鍵の割り当て（旧システムの keys/assign_form を移植したもの）
// 未割り当ての鍵をユーザーに割り当てる。開発者・管理者のみ
import { useState } from "react";
import { useNavigate, useParams } from "react-router";
import { QueryState } from "../../components/QueryState.tsx";
import { api, call } from "../../lib/api.ts";
import { useMe } from "../../lib/auth.tsx";
import { useApiMutation } from "../../lib/mutation.ts";
import { useKeysQuery, useUsersQuery } from "../../lib/queries.ts";
import { KeyFormLayout, KeyNotice, keyMutationInvalidate } from "./KeyPageParts.tsx";

export function KeyAssignPage() {
  const me = useMe();
  const { roomId } = useParams();

  return (
    <KeyFormLayout title="🔑 鍵の割り当て">
      {me.permissions.adminOrManager ? (
        <AssignContent roomId={Number(roomId)} />
      ) : (
        <KeyNotice message="権限がありません" />
      )}
    </KeyFormLayout>
  );
}

function AssignContent({ roomId }: { roomId: number }) {
  const keys = useKeysQuery();
  const users = useUsersQuery();

  return (
    <QueryState query={keys}>
      {(keysData) => (
        <QueryState query={users}>
          {(usersData) => {
            const room = keysData.rooms.find((r) => r.room.id === roomId);
            if (!room) return <KeyNotice message="指定された部屋が見つかりません" />;

            const unassignedCount = room.keys.filter((k) => !k.holder).length;
            if (unassignedCount === 0) {
              return <KeyNotice message="この部屋には未割り当ての鍵がありません" />;
            }

            // 割り当て先は、この部屋の鍵をまだ持っていないユーザー
            const holderIds = new Set(room.keys.flatMap((k) => (k.holder ? [k.holder.id] : [])));
            const eligibleUsers = usersData.users.filter((u) => !holderIds.has(u.id));
            return (
              <AssignForm
                room={room.room}
                unassignedCount={unassignedCount}
                eligibleUsers={eligibleUsers}
              />
            );
          }}
        </QueryState>
      )}
    </QueryState>
  );
}

function AssignForm({
  room,
  unassignedCount,
  eligibleUsers,
}: {
  room: { id: number; name: string };
  unassignedCount: number;
  eligibleUsers: Array<{ id: number; displayName: string }>;
}) {
  const navigate = useNavigate();
  const [toUserId, setToUserId] = useState("");

  const assign = useApiMutation({
    mutationFn: (userId: number) =>
      call(
        api.api.rooms[":roomId"].key.assign.$post({
          param: { roomId: String(room.id) },
          json: { toUserId: userId },
        }),
      ),
    successMessage: "鍵を割り当てました",
    invalidate: keyMutationInvalidate,
    onSuccess: () => void navigate("/keys"),
  });

  return (
    <div className="card space-y-6 p-6">
      <div className="space-y-2">
        <p className="text-sm text-gray-600">部屋</p>
        <p className="text-lg font-semibold text-gray-900">{room.name}</p>
      </div>

      <div className="space-y-2">
        <p className="text-sm text-gray-600">未割り当ての鍵</p>
        <p className="text-sm text-gray-800">{unassignedCount}本</p>
      </div>

      <div className="space-y-3">
        <p className="text-sm text-gray-600">割り当て先</p>
        {eligibleUsers.length > 0 ? (
          <form
            className="space-y-4"
            onSubmit={(event) => {
              event.preventDefault();
              if (toUserId) assign.mutate(Number(toUserId));
            }}
          >
            <div>
              <label htmlFor="to-user-id" className="sr-only">
                割り当て先
              </label>
              <select
                id="to-user-id"
                required
                value={toUserId}
                onChange={(event) => setToUserId(event.target.value)}
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-transparent focus:ring-2 focus:ring-primary focus:outline-none"
              >
                <option value="">ユーザーを選択</option>
                {eligibleUsers.map((user) => (
                  <option key={user.id} value={user.id}>
                    {user.displayName}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="submit"
              disabled={assign.isPending}
              className="btn w-full bg-green-600 text-sm text-white hover:bg-green-700"
            >
              割り当てる
            </button>
          </form>
        ) : (
          <p className="text-sm text-gray-500">割り当て可能なユーザーがいません。</p>
        )}
      </div>
    </div>
  );
}
