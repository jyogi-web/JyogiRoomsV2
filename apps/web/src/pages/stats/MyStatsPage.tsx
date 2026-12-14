// 自分の利用統計（旧システムの stats/me を移植したもの）
// 訪問日数・滞在時間の合計、訪問カレンダー、部室ごとの集計を表示する
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router";
import { QueryState } from "../../components/QueryState.tsx";
import { api, call } from "../../lib/api.ts";
import { formatDuration } from "../../lib/format.ts";
import { Heatmap } from "./Heatmap.tsx";
import { PeriodSelect } from "./PeriodSelect.tsx";
import { heatmapPeriodLabel, parsePeriod, periodLabel } from "./periods.ts";
import { StatsDisabled } from "./StatsDisabled.tsx";

/** 「3時間5分」の単位だけ小さく表示する */
function StyledDuration({ seconds }: { seconds: number }) {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return (
    <>
      {hours > 0 && (
        <>
          {hours}
          <span className="text-sm font-normal">時間</span>
        </>
      )}
      {minutes}
      <span className="text-sm font-normal">分</span>
    </>
  );
}

export function MyStatsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const period = parsePeriod(searchParams.get("period"));

  const query = useQuery({
    queryKey: ["stats", "me", period],
    queryFn: () => call(api.api.stats.me.$get({ query: { period } })),
    // 期間を切り替えている間は、前の結果を表示したままにする（フィルターを消さない）
    placeholderData: keepPreviousData,
    // 取得のたびにサーバーへ閲覧ログが記録されるため、タブに戻っただけでは再取得しない
    refetchOnWindowFocus: false,
  });

  return (
    <QueryState query={query}>
      {(data) =>
        !data.enabled ? (
          <StatsDisabled />
        ) : (
          <div
            className={`space-y-6 px-4 py-6 md:px-8 ${query.isPlaceholderData ? "opacity-60" : ""}`}
          >
            <div className="flex items-center justify-between">
              <h1 className="text-2xl font-bold text-gray-800">📊 利用統計</h1>
              <Link to="/stats/ranking" className="btn btn-secondary text-sm">
                👑 ランキングを見る
              </Link>
            </div>

            <div className="card p-4">
              <div className="flex flex-wrap items-end gap-3">
                <PeriodSelect
                  value={period}
                  onChange={(value) => setSearchParams({ period: value }, { replace: true })}
                />
              </div>
            </div>

            <div className="card p-5">
              <h2 className="mb-4 text-lg font-bold text-gray-800">
                全体
                <span className="text-sm font-normal text-gray-500">（{periodLabel(period)}）</span>
              </h2>
              <div className="grid grid-cols-2 gap-4">
                <div className="rounded-xl bg-blue-50 p-4 text-center">
                  <p className="mb-1 text-xs font-medium text-blue-600">訪問日数</p>
                  <p className="text-2xl font-bold text-blue-800">
                    {data.stats.totalVisitDays}
                    <span className="text-sm font-normal">日</span>
                  </p>
                </div>
                <div className="rounded-xl bg-green-50 p-4 text-center">
                  <p className="mb-1 text-xs font-medium text-green-600">滞在時間</p>
                  <p className="text-2xl font-bold text-green-800">
                    <StyledDuration seconds={data.stats.totalSeconds} />
                  </p>
                </div>
              </div>
            </div>

            <div className="card p-5">
              <h2 className="mb-4 text-lg font-bold text-gray-800">
                訪問カレンダー
                <span className="text-sm font-normal text-gray-500">
                  （{heatmapPeriodLabel(period)}）
                </span>
              </h2>
              <Heatmap days={data.stats.heatmap.days} />
              <div className="mt-4 flex items-center gap-2 text-xs text-gray-500">
                <span>少ない</span>
                <div className="h-3 w-3 rounded-sm bg-gray-100" />
                <div className="h-3 w-3 rounded-sm bg-green-200" />
                <div className="h-3 w-3 rounded-sm bg-green-400" />
                <div className="h-3 w-3 rounded-sm bg-green-600" />
                <div className="h-3 w-3 rounded-sm bg-green-800" />
                <span>多い</span>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
              {data.stats.perRoom.map((item) => (
                <div key={item.room.id} className="card p-5">
                  <h3 className="mb-3 text-base font-bold text-gray-800">{item.room.name}</h3>
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-sm text-gray-600">訪問日数</span>
                      <span className="text-sm font-semibold text-gray-800">
                        {item.visitDays}日
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-sm text-gray-600">滞在時間</span>
                      <span className="text-sm font-semibold text-gray-800">
                        {formatDuration(item.totalSeconds)}
                      </span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )
      }
    </QueryState>
  );
}
