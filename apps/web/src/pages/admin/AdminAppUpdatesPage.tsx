// アップデート情報の管理（旧システムの admin/app_updates/index を移植したもの）。開発者のみ
import { Link } from "react-router";
import { QueryState } from "../../components/QueryState.tsx";
import { api, call } from "../../lib/api.ts";
import { useApiMutation } from "../../lib/mutation.ts";
import { DeveloperOnly } from "./AdminParts.tsx";
import { adminKeys, useAdminAppUpdatesQuery } from "./queries.ts";

export function AdminAppUpdatesPage() {
  return (
    <DeveloperOnly>
      <AppUpdatesPanel />
    </DeveloperOnly>
  );
}

function AppUpdatesPanel() {
  const appUpdates = useAdminAppUpdatesQuery();

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h2 className="text-xl font-bold text-gray-800">アップデート情報</h2>
        <Link to="/admin/app-updates/new" className="btn btn-primary text-sm">
          + 新規追加
        </Link>
      </div>

      <QueryState query={appUpdates}>
        {(data) =>
          data.appUpdates.length === 0 ? (
            <div className="card p-8 text-center text-gray-400">
              アップデート情報はまだありません
            </div>
          ) : (
            <div className="space-y-3">
              {data.appUpdates.map((update) => (
                <AppUpdateItem key={update.id} update={update} />
              ))}
            </div>
          )
        }
      </QueryState>
    </div>
  );
}

function AppUpdateItem({
  update,
}: {
  update: { id: number; title: string; description: string; releasedOn: string };
}) {
  const remove = useApiMutation({
    mutationFn: () =>
      call(api.api.admin["app-updates"][":id"].$delete({ param: { id: String(update.id) } })),
    successMessage: "削除しました",
    invalidate: [adminKeys.appUpdates],
  });

  return (
    <div className="card p-5">
      <div className="mb-2 flex items-start justify-between gap-3">
        <h3 className="text-lg font-bold text-gray-800">{update.title}</h3>
        {/* releasedOn は日付のみ（YYYY-MM-DD）なので、時刻変換はせず区切りだけ変える */}
        <span className="shrink-0 rounded bg-gray-100 px-2 py-1 text-xs font-medium text-gray-500">
          {update.releasedOn.replaceAll("-", "/")}
        </span>
      </div>
      <p className="mb-3 text-sm whitespace-pre-wrap text-gray-600">{update.description}</p>
      <div className="flex gap-2">
        <Link
          to={`/admin/app-updates/${update.id}/edit`}
          className="text-sm font-medium text-primary hover:text-primary-hover"
        >
          編集
        </Link>
        <button
          type="button"
          disabled={remove.isPending}
          className="cursor-pointer text-sm font-medium text-red-500 hover:text-red-700 disabled:opacity-50"
          onClick={() => {
            if (window.confirm(`「${update.title}」を削除しますか？`)) remove.mutate();
          }}
        >
          削除
        </button>
      </div>
    </div>
  );
}
