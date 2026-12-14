// 施錠アナウンス設定（旧システムの admin/scheduled_announcements/edit を移植したもの）
import { useState } from "react";
import { QueryState } from "../../components/QueryState.tsx";
import { api, call } from "../../lib/api.ts";
import { useApiMutation } from "../../lib/mutation.ts";
import { adminKeys, useAdminAnnouncementQuery } from "./queries.ts";

const HOURS = Array.from({ length: 24 }, (_, i) => i);
// 分は5分刻みで選ぶ
const MINUTES = Array.from({ length: 12 }, (_, i) => i * 5);
const pad = (n: number) => String(n).padStart(2, "0");

const selectClass =
  "rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-transparent focus:ring-2 focus:ring-primary focus:outline-none";

export function AdminAnnouncementPage() {
  const announcement = useAdminAnnouncementQuery();

  return (
    <div className="space-y-6">
      <h2 className="text-xl font-bold text-gray-800">施錠アナウンス設定</h2>

      <QueryState query={announcement}>
        {(data) => (
          <AnnouncementForm saved={data.announcement} defaultMessage={data.defaultMessage} />
        )}
      </QueryState>
    </div>
  );
}

function AnnouncementForm({
  saved,
  defaultMessage,
}: {
  saved: { enabled: boolean; hour: number; minute: number; message: string };
  defaultMessage: string;
}) {
  // 編集中の値。保存済みの値（saved）とは別に持つ
  const [enabled, setEnabled] = useState(saved.enabled);
  const [hour, setHour] = useState(saved.hour);
  const [minute, setMinute] = useState(saved.minute);
  const [message, setMessage] = useState(saved.message);

  const save = useApiMutation({
    mutationFn: () =>
      call(api.api.admin.announcement.$patch({ json: { enabled, hour, minute, message } })),
    successMessage: "施錠アナウンス設定を更新しました",
    invalidate: [adminKeys.announcement],
  });

  return (
    <div className="card max-w-2xl p-6">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <div className="space-y-5">
          {/* 有効/無効 */}
          <div className="flex items-center gap-3">
            <input
              id="announcement-enabled"
              type="checkbox"
              checked={enabled}
              onChange={(e) => setEnabled(e.target.checked)}
              className="h-5 w-5 rounded border-gray-300 text-primary focus:ring-primary"
            />
            <label htmlFor="announcement-enabled" className="text-sm font-medium text-gray-700">
              アナウンスを有効にする
            </label>
          </div>

          {/* 実行時刻 */}
          <div>
            <label
              htmlFor="announcement-hour"
              className="mb-1 block text-sm font-medium text-gray-700"
            >
              実行時刻（JST）
            </label>
            <div className="flex items-center gap-2">
              <select
                id="announcement-hour"
                value={hour}
                onChange={(e) => setHour(Number(e.target.value))}
                className={selectClass}
              >
                {HOURS.map((h) => (
                  <option key={h} value={h}>
                    {pad(h)}
                  </option>
                ))}
              </select>
              <span className="font-medium text-gray-500">:</span>
              <select
                aria-label="分"
                value={minute}
                onChange={(e) => setMinute(Number(e.target.value))}
                className={selectClass}
              >
                {MINUTES.map((m) => (
                  <option key={m} value={m}>
                    {pad(m)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* メッセージ */}
          <div>
            <div className="mb-1 flex items-center justify-between">
              <label htmlFor="announcement-message" className="text-sm font-medium text-gray-700">
                アナウンス文面
              </label>
              <button
                type="button"
                className="cursor-pointer text-xs text-gray-500 underline hover:text-primary"
                onClick={() => {
                  if (window.confirm("文面をデフォルトに戻しますか？")) setMessage(defaultMessage);
                }}
              >
                デフォルト文面に戻す
              </button>
            </div>
            <textarea
              id="announcement-message"
              rows={6}
              maxLength={2000}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Discordに送信されるメッセージを入力してください"
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-transparent focus:ring-2 focus:ring-primary focus:outline-none"
            />
            <p className="mt-1 text-xs text-gray-500">
              Discordのマークダウン記法（**太字** など）が使えます
            </p>
          </div>

          {/* 保存済みの設定 */}
          <div>
            <p className="mb-1 block text-sm font-medium text-gray-700">現在の設定</p>
            <div className="rounded-lg border border-gray-200 bg-gray-50 p-3">
              <p className="text-sm text-gray-600">
                状態:{" "}
                <span
                  className={`font-medium ${saved.enabled ? "text-green-600" : "text-red-600"}`}
                >
                  {saved.enabled ? "有効" : "無効"}
                </span>
              </p>
              <p className="text-sm text-gray-600">
                実行時刻:{" "}
                <span className="font-medium">
                  {pad(saved.hour)}:{pad(saved.minute)}
                </span>{" "}
                JST
              </p>
            </div>
          </div>

          <div>
            <button type="submit" disabled={save.isPending} className="btn btn-primary px-6">
              保存
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
