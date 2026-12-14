// 閲覧ログ（旧システムの admin/view_logs/index を移植したもの）
// 絞り込みのカテゴリは URL の ?category= で指定する
import { Link, useSearchParams } from "react-router";
import { QueryState } from "../../components/QueryState.tsx";
import { formatDateTime } from "../../lib/format.ts";
import { atName, timeAgo } from "./AdminParts.tsx";
import { useAdminViewLogsQuery, VIEW_CATEGORIES } from "./queries.ts";

const CATEGORY_META: Record<string, { label: string; emoji: string; badge: string }> = {
  room_status: { label: "部室状況", emoji: "🚪", badge: "bg-emerald-100 text-emerald-700" },
  ranking: { label: "ランキング", emoji: "👑", badge: "bg-amber-100 text-amber-700" },
  stats: { label: "統計", emoji: "📊", badge: "bg-sky-100 text-sky-700" },
  app: { label: "アプリ", emoji: "📱", badge: "bg-violet-100 text-violet-700" },
};

const SOURCE_META: Record<string, { label: string; badge: string }> = {
  web: { label: "Web", badge: "bg-blue-100 text-blue-700" },
  discord: { label: "Discord", badge: "bg-indigo-100 text-indigo-700" },
};

// 未知のカテゴリ・経路が来ても、そのままの名前で表示する
const categoryMeta = (category: string) =>
  CATEGORY_META[category] ?? { label: category, emoji: "", badge: "bg-gray-100 text-gray-600" };
const sourceMeta = (source: string) =>
  SOURCE_META[source] ?? { label: source, badge: "bg-gray-100 text-gray-600" };
const formatCount = (count: number) => count.toLocaleString("ja-JP");

export function AdminViewLogsPage() {
  const [searchParams] = useSearchParams();
  const category = VIEW_CATEGORIES.find((c) => c === searchParams.get("category"));
  const viewLogs = useAdminViewLogsQuery(category);

  const tabClass = (active: boolean) =>
    `rounded-full px-3 py-1 text-sm font-medium ${
      active ? "bg-primary text-white" : "bg-gray-100 text-gray-700 hover:bg-gray-200"
    }`;

  return (
    <div className="space-y-6">
      <h2 className="text-xl font-bold text-gray-800">閲覧ログ</h2>

      {/* カテゴリ絞り込みタブ */}
      <div className="flex flex-wrap gap-2">
        <Link to="/admin/view-logs" className={tabClass(category === undefined)}>
          全体
        </Link>
        {VIEW_CATEGORIES.map((c) => (
          <Link key={c} to={`/admin/view-logs?category=${c}`} className={tabClass(category === c)}>
            {categoryMeta(c).emoji} {categoryMeta(c).label}
          </Link>
        ))}
      </div>

      <QueryState query={viewLogs}>
        {(data) => {
          if (!data.available) {
            return (
              <div className="card p-6 text-center text-gray-600">
                <p className="font-medium text-red-600">⚠️ 閲覧ログを利用できません</p>
                <p className="mt-2 text-sm text-gray-500">
                  閲覧ログは Cloudflare
                  D1（VIEW_LOGS_DB）に保存されます。連携設定を確認してください。
                </p>
              </div>
            );
          }

          const countOfCategory = (c: string) =>
            data.byCategory.find((row) => row.category === c)?.count ?? 0;
          const totalAll = data.byCategory.reduce((sum, row) => sum + row.count, 0);
          const maxDayCount = Math.max(0, ...data.byDay.map((d) => d.count));

          return (
            <>
              {/* カテゴリ別サマリー（絞り込みに関わらず常に全体） */}
              <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
                <div className="card p-4">
                  <p className="text-xs text-gray-500">累計（全カテゴリ）</p>
                  <p className="text-2xl font-bold text-gray-900">{formatCount(totalAll)}</p>
                </div>
                {VIEW_CATEGORIES.map((c) => (
                  <div
                    key={c}
                    className={`card p-4 ${category === c ? "ring-2 ring-primary" : ""}`}
                  >
                    <p className="text-xs text-gray-500">
                      {categoryMeta(c).emoji} {categoryMeta(c).label}
                    </p>
                    <p className="text-2xl font-bold text-gray-900">
                      {formatCount(countOfCategory(c))}
                    </p>
                  </div>
                ))}
              </div>

              {/* 経路別（現在の絞り込みを反映） */}
              <div className="flex flex-wrap gap-3">
                {data.bySource.map((s) => (
                  <div key={s.source} className="card flex items-center gap-2 px-4 py-2">
                    <span className="text-xs text-gray-500">{sourceMeta(s.source).label}</span>
                    <span className="text-lg font-bold text-gray-900">{formatCount(s.count)}</span>
                  </div>
                ))}
                {category && (
                  <span className="self-center text-sm text-gray-500">
                    （絞り込み: {categoryMeta(category).emoji} {categoryMeta(category).label}）
                  </span>
                )}
              </div>

              {/* 日別 */}
              <div className="card p-4">
                <h3 className="mb-3 font-semibold text-gray-800">
                  日別閲覧数（直近{data.days}日{category && `・${categoryMeta(category).label}`}）
                </h3>
                {data.byDay.length > 0 ? (
                  <div className="space-y-1">
                    {data.byDay.map((d) => (
                      <div key={d.day} className="flex items-center gap-3 text-sm">
                        <span className="w-24 shrink-0 text-gray-600 tabular-nums">{d.day}</span>
                        <div className="h-4 flex-1 overflow-hidden rounded bg-gray-100">
                          <div
                            className="h-4 bg-primary"
                            style={{ width: `${Math.round((d.count / maxDayCount) * 100)}%` }}
                          />
                        </div>
                        <span className="w-12 shrink-0 text-right font-medium text-gray-800 tabular-nums">
                          {d.count}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-sm text-gray-500">データがありません</p>
                )}
              </div>

              {/* 最近の閲覧 */}
              <div className="card">
                <h3 className="p-4 pb-0 font-semibold text-gray-800">最近の閲覧（最大100件）</h3>
                {data.recent.length > 0 ? (
                  <div className="overflow-x-auto">
                    <table className="mt-3 w-full text-sm">
                      <thead className="border-b border-gray-200 bg-gray-100">
                        <tr>
                          <th className="px-6 py-3 text-left font-semibold text-gray-700">
                            ユーザー
                          </th>
                          <th className="px-6 py-3 text-left font-semibold text-gray-700">
                            カテゴリ
                          </th>
                          <th className="px-6 py-3 text-left font-semibold text-gray-700">経路</th>
                          <th className="px-6 py-3 text-left font-semibold text-gray-700">日時</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-200">
                        {data.recent.map((row) => {
                          const cat = categoryMeta(row.category);
                          const source = sourceMeta(row.source);
                          return (
                            <tr key={row.id} className="transition-colors hover:bg-gray-50">
                              <td className="px-6 py-3">
                                {row.user ? (
                                  <>
                                    <p className="font-medium text-gray-800">
                                      {row.user.displayName}
                                    </p>
                                    <p className="text-xs text-gray-500">
                                      {atName(row.user.username)}
                                    </p>
                                  </>
                                ) : (
                                  <p className="text-gray-500">未解決のユーザー</p>
                                )}
                              </td>
                              <td className="px-6 py-3">
                                <span
                                  className={`inline-block rounded px-2 py-0.5 text-xs ${cat.badge}`}
                                >
                                  {cat.emoji} {cat.label}
                                </span>
                              </td>
                              <td className="px-6 py-3">
                                <span
                                  className={`inline-block rounded px-2 py-0.5 text-xs ${source.badge}`}
                                >
                                  {source.label}
                                </span>
                              </td>
                              <td className="px-6 py-3 text-gray-600">
                                <p className="font-medium text-gray-800">
                                  {formatDateTime(row.viewedAt)}
                                </p>
                                <p className="text-xs text-gray-500">{timeAgo(row.viewedAt)}</p>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div className="p-8 text-center text-gray-500">
                    <p>閲覧ログがまだありません</p>
                  </div>
                )}
              </div>
            </>
          );
        }}
      </QueryState>
    </div>
  );
}
