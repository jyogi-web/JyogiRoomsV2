// 学生証情報（旧システムの admin/nfc_cards/index を移植したもの）
// 旧システムにあった「カード UID」は、API が返さないため表示しない
import { Link } from "react-router";
import { QueryState } from "../../components/QueryState.tsx";
import { UserAvatar } from "../../components/UserAvatar.tsx";
import { formatDateTime } from "../../lib/format.ts";
import { atName } from "./AdminParts.tsx";
import { useAdminCardsQuery } from "./queries.ts";

export function AdminCardsPage() {
  const cards = useAdminCardsQuery();

  return (
    <div className="space-y-6">
      <h2 className="text-xl font-bold text-gray-800">学生証情報</h2>

      <QueryState query={cards}>
        {(data) =>
          data.cards.length === 0 ? (
            <div className="card p-8 text-center text-gray-400">
              登録されている学生証はありません
            </div>
          ) : (
            <>
              {/* デスクトップ: テーブル表示 */}
              <div className="card hidden overflow-x-auto md:block">
                <table className="w-full text-sm">
                  <thead className="border-b border-gray-200 bg-gray-100">
                    <tr>
                      <th className="px-6 py-3 text-left font-semibold text-gray-700">ユーザー</th>
                      <th className="px-6 py-3 text-left font-semibold text-gray-700">学籍番号</th>
                      <th className="px-6 py-3 text-left font-semibold text-gray-700">学生氏名</th>
                      <th className="px-6 py-3 text-left font-semibold text-gray-700">登録日時</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-200">
                    {data.cards.map((card) => (
                      <tr key={card.id} className="transition-colors hover:bg-gray-50">
                        <td className="px-6 py-4">
                          <Link
                            to={`/admin/users/${card.user.id}`}
                            className="flex items-center gap-2 hover:text-primary"
                          >
                            <UserAvatar user={card.user} size="small" />
                            <div>
                              <p className="font-medium text-gray-800">{card.user.displayName}</p>
                              <p className="text-xs text-gray-500">{atName(card.user.username)}</p>
                            </div>
                          </Link>
                        </td>
                        <td className="px-6 py-4 text-gray-800">{card.studentId || "-"}</td>
                        <td className="px-6 py-4 text-gray-800">{card.studentName || "-"}</td>
                        <td className="px-6 py-4 text-gray-600">
                          {formatDateTime(card.createdAt)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* モバイル: カード表示 */}
              <div className="space-y-3 md:hidden">
                {data.cards.map((card) => (
                  <Link
                    key={card.id}
                    to={`/admin/users/${card.user.id}`}
                    className="card block p-4 transition-colors hover:bg-gray-50"
                  >
                    <div className="mb-2 flex items-center gap-3">
                      <UserAvatar user={card.user} size="small" />
                      <div>
                        <p className="font-medium text-gray-800">{card.user.displayName}</p>
                        <p className="text-xs text-gray-500">{atName(card.user.username)}</p>
                      </div>
                    </div>
                    <div className="space-y-1 text-xs text-gray-600">
                      {card.studentId && (
                        <p>
                          学籍番号:{" "}
                          <span className="font-medium text-gray-800">{card.studentId}</span>
                        </p>
                      )}
                      {card.studentName && (
                        <p>
                          学生氏名:{" "}
                          <span className="font-medium text-gray-800">{card.studentName}</span>
                        </p>
                      )}
                      <p className="text-gray-400">登録: {formatDateTime(card.createdAt)}</p>
                    </div>
                  </Link>
                ))}
              </div>

              <p className="mt-4 text-sm text-gray-600">
                合計: <span className="font-bold">{data.cards.length}</span> 枚
              </p>
            </>
          )
        }
      </QueryState>
    </div>
  );
}
