// 鍵譲渡履歴（旧システムの admin/key_transfer_logs/index を移植したもの）
// 新しい順に最大100件
import { QueryState } from "../../components/QueryState.tsx";
import { formatDateTime } from "../../lib/format.ts";
import { atName, timeAgo } from "./AdminParts.tsx";
import { useAdminKeyTransferLogsQuery } from "./queries.ts";

function ArrowIcon({ className }: { className: string }) {
  return (
    <svg
      className={className}
      fill="none"
      stroke="currentColor"
      viewBox="0 0 24 24"
      aria-hidden="true"
    >
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 5l7 7-7 7" />
    </svg>
  );
}

export function AdminKeyTransferLogsPage() {
  const logs = useAdminKeyTransferLogsQuery();

  return (
    <div className="space-y-6">
      <h2 className="text-xl font-bold text-gray-800">鍵譲渡履歴</h2>

      <QueryState query={logs}>
        {(data) =>
          data.logs.length === 0 ? (
            <div className="card p-8 text-center text-gray-500">
              <p>譲渡履歴がありません</p>
            </div>
          ) : (
            <>
              {/* デスクトップ: テーブル表示 */}
              <div className="card hidden overflow-x-auto md:block">
                <table className="w-full text-sm">
                  <thead className="border-b border-gray-200 bg-gray-100">
                    <tr>
                      <th className="px-6 py-3 text-left font-semibold text-gray-700">部屋</th>
                      <th className="px-6 py-3 text-left font-semibold text-gray-700">譲渡元</th>
                      <th className="px-6 py-3 text-left font-semibold text-gray-700" />
                      <th className="px-6 py-3 text-left font-semibold text-gray-700">譲渡先</th>
                      <th className="px-6 py-3 text-left font-semibold text-gray-700">日時</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-200">
                    {data.logs.map((log) => (
                      <tr key={log.id} className="transition-colors hover:bg-gray-50">
                        <td className="px-6 py-4">
                          <p className="font-semibold text-gray-800">{log.room.name}</p>
                          <p className="text-xs text-gray-500">{log.room.roomNumber}</p>
                        </td>
                        <td className="px-6 py-4">
                          <p className="font-medium text-gray-800">{log.from.displayName}</p>
                          <p className="text-xs text-gray-500">{atName(log.from.username)}</p>
                        </td>
                        <td className="px-6 py-4">
                          <ArrowIcon className="h-5 w-5 text-gray-400" />
                        </td>
                        <td className="px-6 py-4">
                          <p className="font-medium text-gray-800">{log.to.displayName}</p>
                          <p className="text-xs text-gray-500">{atName(log.to.username)}</p>
                        </td>
                        <td className="px-6 py-4 text-sm text-gray-600">
                          <p className="font-medium text-gray-800">
                            {formatDateTime(log.createdAt)}
                          </p>
                          <p className="text-xs text-gray-500">{timeAgo(log.createdAt)}</p>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* モバイル: カード表示 */}
              <div className="space-y-3 md:hidden">
                {data.logs.map((log) => (
                  <div key={log.id} className="card p-4">
                    <div className="mb-2 flex items-center justify-between">
                      <p className="font-semibold text-gray-800">{log.room.name}</p>
                      <p className="text-xs text-gray-500">{timeAgo(log.createdAt)}</p>
                    </div>
                    <div className="flex items-center gap-2 text-sm">
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium text-gray-800">{log.from.displayName}</p>
                      </div>
                      <ArrowIcon className="h-4 w-4 shrink-0 text-gray-400" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium text-gray-800">{log.to.displayName}</p>
                      </div>
                    </div>
                    <p className="mt-2 text-xs text-gray-400">{formatDateTime(log.createdAt)}</p>
                  </div>
                ))}
              </div>

              <p className="mt-4 text-sm text-gray-600">
                合計: <span className="font-bold">{data.logs.length}</span> 件の譲渡履歴
              </p>
            </>
          )
        }
      </QueryState>
    </div>
  );
}
