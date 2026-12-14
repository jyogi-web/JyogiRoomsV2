// 鍵の譲渡（旧システムの keys/transfer_form を移植したもの）
// 一般部員は自分の鍵のみ譲渡できる。開発者・管理者は ?from=<ユーザーID> で他の所持者の鍵を代理で譲渡できる
import { useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router";
import { QueryState } from "../../components/QueryState.tsx";
import { UserAvatar } from "../../components/UserAvatar.tsx";
import { api, call } from "../../lib/api.ts";
import { useMe } from "../../lib/auth.tsx";
import { useApiMutation } from "../../lib/mutation.ts";
import { useKeysQuery, useUsersQuery } from "../../lib/queries.ts";
import { KeyFormLayout, KeyNotice, keyMutationInvalidate } from "./KeyPageParts.tsx";
import type { PickerUser } from "./UserPicker.tsx";
import { UserPicker } from "./UserPicker.tsx";

export function KeyTransferPage() {
  const me = useMe();
  const { roomId } = useParams();
  const [searchParams] = useSearchParams();
  const fromParam = searchParams.get("from");
  const fromUserId = fromParam ? Number(fromParam) : me.user.id;

  return (
    <KeyFormLayout title="🔑 鍵の譲渡">
      {fromUserId !== me.user.id && !me.permissions.adminOrManager ? (
        <KeyNotice message="権限がありません" />
      ) : (
        <TransferContent roomId={Number(roomId)} fromUserId={fromUserId} />
      )}
    </KeyFormLayout>
  );
}

function TransferContent({ roomId, fromUserId }: { roomId: number; fromUserId: number }) {
  const keys = useKeysQuery();
  const users = useUsersQuery();

  return (
    <QueryState query={keys}>
      {(keysData) => (
        <QueryState query={users}>
          {(usersData) => {
            const room = keysData.rooms.find((r) => r.room.id === roomId);
            if (!room) return <KeyNotice message="指定された部屋が見つかりません" />;

            const fromUser = room.keys.find((k) => k.holder?.id === fromUserId)?.holder;
            if (!fromUser) {
              return <KeyNotice message="指定したユーザーはこの部屋の鍵を保持していません" />;
            }

            // 譲渡先は、この部屋の鍵をまだ持っていないユーザー（譲渡元自身も除く）
            const holderIds = new Set(room.keys.flatMap((k) => (k.holder ? [k.holder.id] : [])));
            const eligibleUsers = usersData.users.filter((u) => !holderIds.has(u.id));
            return (
              <TransferForm room={room.room} fromUser={fromUser} eligibleUsers={eligibleUsers} />
            );
          }}
        </QueryState>
      )}
    </QueryState>
  );
}

function TransferForm({
  room,
  fromUser,
  eligibleUsers,
}: {
  room: { id: number; name: string };
  fromUser: PickerUser;
  eligibleUsers: PickerUser[];
}) {
  const me = useMe();
  const navigate = useNavigate();
  const [toUser, setToUser] = useState<PickerUser | null>(null);

  // 自分の唯一の鍵を譲渡すると鍵管理を使えなくなるため、その場合はホームへ戻る
  const losesKeyAccess =
    !me.permissions.adminOrManager && fromUser.id === me.user.id && me.keyRoomIds.length <= 1;

  const transfer = useApiMutation({
    mutationFn: (toUserId: number) =>
      call(
        api.api.rooms[":roomId"].key.transfer.$post({
          param: { roomId: String(room.id) },
          json: { fromUserId: fromUser.id, toUserId },
        }),
      ),
    successMessage: "鍵を譲渡しました",
    invalidate: keyMutationInvalidate,
    onSuccess: () => void navigate(losesKeyAccess ? "/" : "/keys"),
  });

  return (
    <div className="card space-y-6 p-6">
      <div className="space-y-2">
        <p className="text-sm text-gray-600">部屋</p>
        <p className="text-lg font-semibold text-gray-900">{room.name}</p>
      </div>

      <div className="space-y-3">
        <p className="text-sm text-gray-600">譲渡元</p>
        <div className="flex items-center gap-3 rounded-lg border border-gray-200 bg-gray-50 p-3">
          <UserAvatar user={fromUser} size="small" />
          <div>
            <p className="text-sm font-semibold text-gray-800">{fromUser.displayName}</p>
            <p className="text-xs text-gray-500">現在この部屋の鍵を保持</p>
          </div>
        </div>
      </div>

      <div className="space-y-3">
        <p className="text-sm text-gray-600">譲渡先</p>
        {eligibleUsers.length > 0 ? (
          <form
            className="space-y-4"
            onSubmit={(event) => {
              event.preventDefault();
              if (toUser) transfer.mutate(toUser.id);
            }}
          >
            <UserPicker users={eligibleUsers} selected={toUser} onSelect={setToUser} />
            <button
              type="submit"
              disabled={!toUser || transfer.isPending}
              className="btn btn-primary w-full text-sm"
            >
              譲渡する
            </button>
          </form>
        ) : (
          <p className="text-sm text-gray-500">譲渡可能なユーザーがいません。</p>
        )}
      </div>
    </div>
  );
}
