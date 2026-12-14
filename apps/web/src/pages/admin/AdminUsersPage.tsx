// ユーザー管理（旧システムの admin/roles/index を移植したもの）
// ロールごとの人数と、全ユーザーの一覧を表示する
import { Link } from "react-router";
import { QueryState } from "../../components/QueryState.tsx";
import { RoleBadge } from "../../components/UserAvatar.tsx";
import { formatDateTime } from "../../lib/format.ts";
import { atName } from "./AdminParts.tsx";
import { useAdminRolesQuery, useAdminUsersQuery } from "./queries.ts";

export function AdminUsersPage() {
  const roles = useAdminRolesQuery();
  const users = useAdminUsersQuery();

  return (
    <div className="space-y-6">
      <h2 className="text-xl font-bold text-gray-800">ロール管理</h2>

      <QueryState query={roles}>
        {(data) => (
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {data.roles.map((role) => (
              <div key={role.id} className="card p-6">
                <div className="mb-4 flex items-start justify-between">
                  <h2 className="text-lg font-bold text-gray-800">{role.name}</h2>
                  <span className="rounded bg-blue-100 px-2 py-1 text-xs font-semibold text-blue-700">
                    {role.userCount} ユーザー
                  </span>
                </div>
                <Link
                  to={`/admin/roles/${role.name}`}
                  className="inline-flex items-center gap-2 text-sm font-medium text-primary hover:text-primary-hover"
                >
                  詳細を表示
                  <svg
                    className="h-4 w-4"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                    aria-hidden="true"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth="2"
                      d="M9 5l7 7-7 7"
                    />
                  </svg>
                </Link>
              </div>
            ))}
          </div>
        )}
      </QueryState>

      <h2 className="mt-8 text-xl font-bold text-gray-800">ユーザーリスト</h2>

      <QueryState query={users}>
        {(data) => (
          <>
            {/* デスクトップ: テーブル表示 */}
            <div className="card hidden overflow-x-auto md:block">
              <table className="w-full text-sm">
                <thead className="border-b border-gray-200 bg-gray-100">
                  <tr>
                    <th className="px-6 py-3 text-left font-semibold text-gray-700">ユーザー名</th>
                    <th className="px-6 py-3 text-left font-semibold text-gray-700">表示名</th>
                    <th className="px-6 py-3 text-left font-semibold text-gray-700">ロール</th>
                    <th className="px-6 py-3 text-left font-semibold text-gray-700">最終同期</th>
                    <th className="px-6 py-3 text-left font-semibold text-gray-700">操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200">
                  {data.users.map((user) => (
                    <tr key={user.id} className="transition-colors hover:bg-gray-50">
                      <td className="px-6 py-4 text-gray-800">{atName(user.username)}</td>
                      <td className="px-6 py-4 text-gray-800">{user.displayName}</td>
                      <td className="px-6 py-4">
                        <RoleBadge role={user.role} small />
                      </td>
                      <td className="px-6 py-4 text-sm text-gray-600">
                        {user.lastSyncedAt ? (
                          formatDateTime(user.lastSyncedAt)
                        ) : (
                          <span className="text-gray-400">-</span>
                        )}
                      </td>
                      <td className="px-6 py-4">
                        <Link
                          to={`/admin/users/${user.id}`}
                          className="text-sm font-medium text-primary hover:text-primary-hover"
                        >
                          詳細
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* モバイル: カード表示 */}
            <div className="space-y-3 md:hidden">
              {data.users.map((user) => (
                <Link
                  key={user.id}
                  to={`/admin/users/${user.id}`}
                  className="card block p-4 transition-colors hover:bg-gray-50"
                >
                  <div className="mb-2 flex items-center justify-between">
                    <div>
                      <p className="font-medium text-gray-800">{user.displayName}</p>
                      <p className="text-xs text-gray-500">{atName(user.username)}</p>
                    </div>
                    <RoleBadge role={user.role} small />
                  </div>
                  {user.lastSyncedAt && (
                    <p className="text-xs text-gray-400">
                      最終同期: {formatDateTime(user.lastSyncedAt)}
                    </p>
                  )}
                </Link>
              ))}
            </div>

            <p className="mt-4 text-sm text-gray-600">
              合計: <span className="font-bold">{data.users.length}</span> ユーザー
            </p>
          </>
        )}
      </QueryState>
    </div>
  );
}
