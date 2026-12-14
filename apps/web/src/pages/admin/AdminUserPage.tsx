// ユーザー詳細（旧システムの admin/users/show を移植したもの）
// ロールの変更と、ログイン中のセッションの無効化ができる
import { useState } from "react";
import { useParams } from "react-router";
import { Icon } from "../../components/Icons.tsx";
import { QueryState } from "../../components/QueryState.tsx";
import { RoleBadge } from "../../components/UserAvatar.tsx";
import { api, call } from "../../lib/api.ts";
import { useMe } from "../../lib/auth.tsx";
import { formatDateTime } from "../../lib/format.ts";
import { useApiMutation } from "../../lib/mutation.ts";
import { queryKeys, useRoomsQuery } from "../../lib/queries.ts";
import { atName, BackLink } from "./AdminParts.tsx";
import type { AdminUserDetail, RoleName } from "./queries.ts";
import { adminKeys, ROLE_NAMES, useAdminUserQuery } from "./queries.ts";

export function AdminUserPage() {
  const { id } = useParams();
  const user = useAdminUserQuery(Number(id));

  return (
    <div className="space-y-6">
      <QueryState query={user}>{(data) => <UserDetail user={data.user} />}</QueryState>
      <div className="mt-6">
        <BackLink to="/admin">ユーザー管理に戻る</BackLink>
      </div>
    </div>
  );
}

function UserDetail({ user }: { user: AdminUserDetail }) {
  const me = useMe();
  const rooms = useRoomsQuery();

  const revokeSessions = useApiMutation({
    mutationFn: () =>
      call(api.api.admin.users[":id"]["revoke-sessions"].$post({ param: { id: String(user.id) } })),
    successMessage: `${user.displayName}のログイン中のセッションをすべて無効にしました`,
    invalidate: [adminKeys.user(user.id)],
  });

  // 鍵を持っている部室の名前（部室の一覧が取得できたときだけ表示する）
  const keyRoomNames = user.keyRoomIds.flatMap((roomId) => {
    const room = rooms.data?.rooms.find((r) => r.room.id === roomId);
    return room ? [room.room.name] : [];
  });

  return (
    <div className="space-y-6">
      <h2 className="text-xl font-bold text-gray-800">ユーザー詳細: {user.displayName}</h2>

      <div className="grid gap-6 md:grid-cols-2">
        <div className="card p-6">
          <h2 className="mb-4 text-lg font-bold text-gray-800">基本情報</h2>

          <div className="space-y-3">
            <div>
              <p className="text-sm text-gray-600">ユーザー名</p>
              <p className="font-medium text-gray-800">{atName(user.username)}</p>
            </div>

            <div>
              <p className="text-sm text-gray-600">表示名</p>
              <p className="font-medium text-gray-800">{user.displayName}</p>
            </div>

            <div>
              <p className="mb-2 text-sm text-gray-600">ロール</p>
              <RoleForm user={user} />
              <div className="mt-2">
                <RoleBadge role={user.role} />
              </div>
            </div>

            <div>
              <p className="text-sm text-gray-600">登録日時</p>
              <p className="font-medium text-gray-800">{formatDateTime(user.createdAt)}</p>
            </div>

            <div>
              <p className="text-sm text-gray-600">最終同期</p>
              <p className="font-medium text-gray-800">
                {user.lastSyncedAt ? (
                  formatDateTime(user.lastSyncedAt)
                ) : (
                  <span className="text-gray-400">未同期</span>
                )}
              </p>
            </div>
          </div>
        </div>

        <div className="card p-6">
          <h2 className="mb-4 text-lg font-bold text-gray-800">統計情報</h2>

          <div className="space-y-4">
            <div className="flex items-center justify-between rounded-lg bg-green-50 p-3">
              <div>
                <p className="text-sm text-gray-600">保有中の鍵</p>
                <p className="text-2xl font-bold text-green-700">{user.keyRoomIds.length}</p>
                {keyRoomNames.length > 0 && (
                  <p className="mt-1 text-xs text-gray-500">{keyRoomNames.join("、")}</p>
                )}
              </div>
              <Icon name="key" className="h-8 w-8 text-green-200" />
            </div>

            <div className="flex items-center justify-between rounded-lg bg-purple-50 p-3">
              <div>
                <p className="text-sm text-gray-600">ログイン中のセッション</p>
                <p className="text-2xl font-bold text-purple-700">{user.activeSessionCount}</p>
              </div>
              <Icon name="shield" className="h-8 w-8 text-purple-200" />
            </div>

            <button
              type="button"
              disabled={revokeSessions.isPending}
              className="btn btn-danger w-full text-sm"
              onClick={() => {
                const self =
                  user.id === me.user.id
                    ? "\n自分自身のセッションも無効になるため、再度ログインが必要になります。"
                    : "";
                if (
                  window.confirm(
                    `${user.displayName}のログイン中のセッションをすべて無効にしますか？${self}`,
                  )
                ) {
                  revokeSessions.mutate();
                }
              }}
            >
              ログイン中のセッションをすべて無効にする
            </button>
          </div>
        </div>
      </div>

      <div className="card p-6">
        <h2 className="mb-4 text-lg font-bold text-gray-800">学生証情報</h2>
        {user.card ? (
          <div className="space-y-3">
            {user.card.studentId && (
              <div>
                <p className="text-sm text-gray-600">学籍番号</p>
                <p className="font-medium text-gray-800">{user.card.studentId}</p>
              </div>
            )}
            {user.card.studentName && (
              <div>
                <p className="text-sm text-gray-600">学生氏名</p>
                <p className="font-medium text-gray-800">{user.card.studentName}</p>
              </div>
            )}
            <div>
              <p className="text-sm text-gray-600">登録日時</p>
              <p className="font-medium text-gray-800">{formatDateTime(user.card.createdAt)}</p>
            </div>
          </div>
        ) : (
          <p className="text-sm text-gray-400">学生証未登録</p>
        )}
      </div>
    </div>
  );
}

/** ロールの変更フォーム。管理者（manager）は開発者（admin）に関するロール変更ができない */
function RoleForm({ user }: { user: AdminUserDetail }) {
  const me = useMe();
  const [role, setRole] = useState<RoleName | "">(user.role ?? "");

  const changeRole = useApiMutation({
    mutationFn: (newRole: RoleName) =>
      call(
        api.api.admin.users[":id"].$patch({
          param: { id: String(user.id) },
          json: { role: newRole },
        }),
      ),
    successMessage: `ユーザー「${user.displayName}」のロールを変更しました`,
    // 自分自身のロールを変えた場合に備えて、ログイン中のユーザー情報も更新する
    invalidate: [adminKeys.all, queryKeys.me],
  });

  if (!me.permissions.admin && user.role === "admin") {
    return <p className="text-sm text-amber-700">管理者は開発者ユーザーのロールを変更できません</p>;
  }
  const selectableRoles = me.permissions.admin
    ? ROLE_NAMES
    : ROLE_NAMES.filter((name) => name !== "admin");

  return (
    <form
      className="flex items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (role) changeRole.mutate(role);
      }}
    >
      <select
        aria-label="ロール"
        value={role}
        onChange={(e) => setRole(e.target.value as RoleName | "")}
        className="rounded border border-gray-300 px-3 py-1 text-sm focus:ring-2 focus:ring-primary focus:outline-none"
      >
        {user.role === null && <option value="">未設定</option>}
        {selectableRoles.map((name) => (
          <option key={name} value={name}>
            {name}
          </option>
        ))}
      </select>
      <button
        type="submit"
        disabled={role === "" || role === user.role || changeRole.isPending}
        className="cursor-pointer rounded bg-primary px-3 py-1 text-sm font-medium text-white transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-50"
      >
        変更
      </button>
    </form>
  );
}
