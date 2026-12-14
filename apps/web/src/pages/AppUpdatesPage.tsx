// アップデート履歴（旧システムの app_updates/index を移植したもの）
import { useQuery } from "@tanstack/react-query";
import { QueryState } from "../components/QueryState.tsx";
import { api, call } from "../lib/api.ts";
import { formatFullDate } from "../lib/format.ts";

export function AppUpdatesPage() {
  const query = useQuery({
    queryKey: ["app-updates"],
    queryFn: () => call(api.api["app-updates"].$get()),
    // 管理者には 403（権限なし）が返る。再試行しても結果は変わらないので、すぐエラーを表示する
    retry: false,
  });

  return (
    <div className="space-y-6 px-4 py-6 md:px-8">
      <h1 className="text-2xl font-bold text-gray-800">🔄 アップデート履歴</h1>

      <QueryState query={query}>
        {(data) =>
          data.appUpdates.length === 0 ? (
            <div className="card p-8 text-center text-gray-400">
              アップデート情報はまだありません
            </div>
          ) : (
            <div className="space-y-4">
              {data.appUpdates.map((update) => (
                <div key={update.id} className="card p-5">
                  <div className="mb-2 flex items-start justify-between gap-3">
                    <h2 className="text-lg font-bold text-gray-800">{update.title}</h2>
                    <span className="shrink-0 rounded bg-gray-100 px-2 py-1 text-xs font-medium text-gray-500">
                      {formatFullDate(update.releasedOn)}
                    </span>
                  </div>
                  <p className="text-sm whitespace-pre-wrap text-gray-600">{update.description}</p>
                </div>
              ))}
            </div>
          )
        }
      </QueryState>
    </div>
  );
}
