// ロール詳細（旧システムの admin/roles/show を移植したもの）
// 指定したロールのユーザー一覧を表示する。ロール名は URL の :role（admin など）
import { Link, useParams } from "react-router";
import { QueryState } from "../../components/QueryState.tsx";
import { atName, BackLink } from "./AdminParts.tsx";
import { useAdminUsersQuery } from "./queries.ts";

export function AdminRolePage() {
  const { role } = useParams();
  const users = useAdminUsersQuery();

  return (
    <div className="space-y-6">
      <h2 className="text-xl font-bold text-gray-800">ロール詳細: {role}</h2>

      <div className="card p-6">
        <h2 className="mb-4 text-lg font-bold text-gray-800">このロールに属するユーザー</h2>
        <QueryState query={users}>
          {(data) => {
            // 専用の API はないため、全ユーザーから絞り込む
            const members = data.users.filter((user) => user.role === role);
            return members.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-gray-100">
                    <tr>
                      <th className="px-4 py-2 text-left font-semibold text-gray-700">
                        ユーザー名
                      </th>
                      <th className="px-4 py-2 text-left font-semibold text-gray-700">表示名</th>
                      <th className="px-4 py-2 text-left font-semibold text-gray-700">操作</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-200">
                    {members.map((user) => (
                      <tr key={user.id} className="transition-colors hover:bg-gray-50">
                        <td className="px-4 py-3 text-gray-800">{atName(user.username)}</td>
                        <td className="px-4 py-3 text-gray-800">{user.displayName}</td>
                        <td className="px-4 py-3">
                          <Link
                            to={`/admin/users/${user.id}`}
                            className="text-xs font-medium text-primary hover:text-primary-hover"
                          >
                            詳細
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="text-gray-500">このロールに属するユーザーはいません</p>
            );
          }}
        </QueryState>
      </div>

      <div className="flex gap-4">
        <BackLink to="/admin">ロール一覧に戻る</BackLink>
      </div>
    </div>
  );
}
