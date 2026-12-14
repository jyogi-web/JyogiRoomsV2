// 設定（旧システムの admin/settings/edit を移植したもの）。開発者のみ
import { useState } from "react";
import { QueryState } from "../../components/QueryState.tsx";
import { api, call } from "../../lib/api.ts";
import { useApiMutation } from "../../lib/mutation.ts";
import { DeveloperOnly } from "./AdminParts.tsx";
import { adminKeys, useAdminSettingsQuery } from "./queries.ts";

export function AdminSettingsPage() {
  return (
    <DeveloperOnly>
      <SettingsPanel />
    </DeveloperOnly>
  );
}

function SettingsPanel() {
  const settings = useAdminSettingsQuery();

  return (
    <div className="space-y-6">
      <h2 className="text-xl font-bold text-gray-800">設定</h2>

      <QueryState query={settings}>
        {(data) => (
          <div className="card max-w-2xl space-y-4 p-6">
            {/* 現在の状態 */}
            <div className="flex items-center justify-between border-b border-gray-100 pb-4">
              <div>
                <p className="font-medium text-gray-800">統計・ランキング</p>
                <p className="text-sm text-gray-500">現在の状態</p>
              </div>
              {data.settings.statsEnabled ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-green-100 px-3 py-1 text-sm font-medium text-green-700">
                  🟢 表示中
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-full bg-gray-200 px-3 py-1 text-sm font-medium text-gray-600">
                  🚧 非表示（工事中）
                </span>
              )}
            </div>

            <SettingsForm statsEnabled={data.settings.statsEnabled} />
          </div>
        )}
      </QueryState>
    </div>
  );
}

function SettingsForm({ statsEnabled }: { statsEnabled: boolean }) {
  // 編集中の値。保存済みの値（statsEnabled）とは別に持つ
  const [value, setValue] = useState(statsEnabled);

  const save = useApiMutation({
    mutationFn: (newValue: boolean) =>
      call(api.api.admin.settings.$patch({ json: { statsEnabled: newValue } })),
    successMessage: "設定を更新しました",
    invalidate: [adminKeys.settings],
  });

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate(value);
      }}
    >
      <div>
        <label className="flex cursor-pointer items-center gap-3">
          <input
            type="checkbox"
            checked={value}
            onChange={(e) => setValue(e.target.checked)}
            className="h-5 w-5 rounded border-gray-300 text-primary focus:ring-primary"
          />
          <span className="font-medium text-gray-800">統計・ランキングを表示する</span>
        </label>
        <p className="mt-2 text-sm text-gray-500">
          オフにすると、Web の統計・ランキング画面と Discord の <code>/rank</code>・<code>/me</code>{" "}
          が「現在工事中です」と表示されます。
        </p>
      </div>

      <div>
        <button type="submit" disabled={save.isPending} className="btn btn-primary">
          保存
        </button>
      </div>
    </form>
  );
}
