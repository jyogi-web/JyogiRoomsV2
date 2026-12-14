// ランキング（旧システムの stats/ranking を移植したもの）
// 訪問日数または滞在時間の多い順に、期間・部室で絞り込んで表示する
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router";
import { QueryState } from "../../components/QueryState.tsx";
import { UserAvatar } from "../../components/UserAvatar.tsx";
import { api, call } from "../../lib/api.ts";
import { formatDuration } from "../../lib/format.ts";
import { useRoomsQuery } from "../../lib/queries.ts";
import { PeriodSelect } from "./PeriodSelect.tsx";
import { parsePeriod, periodLabel } from "./periods.ts";
import { StatsDisabled } from "./StatsDisabled.tsx";

const MEDALS = ["🥇", "🥈", "🥉"];

export function RankingPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const type = searchParams.get("type") === "duration" ? "duration" : "visits";
  const period = parsePeriod(searchParams.get("period"));
  // room は「all」または部室の ID。それ以外は全部室として扱う
  const roomParam = /^[1-9]\d*$/.test(searchParams.get("room") ?? "")
    ? searchParams.get("room")!
    : "all";

  const rooms = useRoomsQuery();
  const query = useQuery({
    queryKey: ["stats", "ranking", type, period, roomParam],
    queryFn: () =>
      call(
        api.api.stats.ranking.$get({
          query: { type, period, roomId: roomParam === "all" ? undefined : roomParam },
        }),
      ),
    // 条件を切り替えている間は、前の結果を表示したままにする（フィルターを消さない）
    placeholderData: keepPreviousData,
    // 取得のたびにサーバーへ閲覧ログが記録されるため、タブに戻っただけでは再取得しない
    refetchOnWindowFocus: false,
  });

  function changeParam(key: string, value: string) {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.set(key, value);
        return next;
      },
      { replace: true },
    );
  }

  const roomLabel =
    rooms.data?.rooms.find((r) => String(r.room.id) === roomParam)?.room.name ?? "全部室";

  return (
    <QueryState query={query}>
      {(data) =>
        !data.enabled ? (
          <StatsDisabled />
        ) : (
          <div className="space-y-6 px-4 py-6 md:px-8">
            <div className="flex items-center justify-between">
              <h1 className="text-2xl font-bold text-gray-800">👑 ランキング</h1>
              <Link to="/stats" className="btn btn-secondary text-sm">
                📊 自分の統計を見る
              </Link>
            </div>

            <div className="card p-4">
              <div className="flex flex-wrap items-end gap-3">
                <label className="block">
                  <span className="mb-1 block text-xs font-medium text-gray-600">種類</span>
                  <select
                    className="input text-sm shadow-sm"
                    value={type}
                    onChange={(e) => changeParam("type", e.target.value)}
                  >
                    <option value="visits">訪問日数</option>
                    <option value="duration">滞在時間</option>
                  </select>
                </label>
                <PeriodSelect value={period} onChange={(value) => changeParam("period", value)} />
                <label className="block">
                  <span className="mb-1 block text-xs font-medium text-gray-600">部室</span>
                  <select
                    className="input text-sm shadow-sm"
                    value={roomParam}
                    onChange={(e) => changeParam("room", e.target.value)}
                  >
                    <option value="all">全部室</option>
                    {rooms.data?.rooms.map((r) => (
                      <option key={r.room.id} value={r.room.id}>
                        {r.room.name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            </div>

            <div className={`card ${query.isPlaceholderData ? "opacity-60" : ""}`}>
              <div className="border-b border-gray-100 px-5 py-4">
                <h2 className="text-lg font-bold text-gray-800">
                  {type === "visits" ? "訪問日数" : "滞在時間"}ランキング
                  <br className="md:hidden" />
                  <span className="text-sm font-normal whitespace-nowrap text-gray-500">
                    （{periodLabel(period)} / {roomLabel}）
                  </span>
                </h2>
              </div>

              {data.ranking.length === 0 ? (
                <div className="px-5 py-8 text-center text-gray-400">
                  該当期間のデータがありません
                </div>
              ) : (
                <div className="divide-y divide-gray-100">
                  {data.ranking.map((entry) => (
                    <div key={entry.user.id} className="flex items-center gap-4 px-5 py-3">
                      <span
                        className={`w-8 text-center text-lg font-bold ${entry.rank <= 3 ? "text-2xl" : "text-gray-400"}`}
                      >
                        {MEDALS[entry.rank - 1] ?? entry.rank}
                      </span>
                      <UserAvatar user={entry.user} size="small" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-gray-800">
                          {entry.user.displayName}
                        </p>
                      </div>
                      <span className="text-sm font-semibold text-gray-700">
                        {type === "visits" ? `${entry.value}日` : formatDuration(entry.value)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )
      }
    </QueryState>
  );
}
