// 部室の Wi-Fi で使う端末の登録（登録すると、接続中に「部室状況」から入室できる）
import { useState } from "react";
import { api, call } from "../../lib/api.ts";
import { useApiMutation } from "../../lib/mutation.ts";
import { queryKeys, useDeviceQuery } from "../../lib/queries.ts";

export function DeviceSection() {
  const { data } = useDeviceQuery();
  const [macAddress, setMacAddress] = useState("");

  const register = useApiMutation({
    mutationFn: () => call(api.api.device.$put({ json: { macAddress } })),
    successMessage: "端末を登録しました",
    invalidate: [queryKeys.device],
    onSuccess: () => setMacAddress(""),
  });
  const remove = useApiMutation({
    mutationFn: () => call(api.api.device.$delete()),
    successMessage: "端末の登録を削除しました",
    invalidate: [queryKeys.device],
  });

  if (!data?.enabled) return null;

  return (
    <div className="card p-6">
      <h2 className="mb-2 text-lg font-bold text-gray-800">📶 Wi-Fi で入室する端末</h2>
      <p className="mb-4 text-sm text-gray-600">
        スマートフォンを登録すると、部室の Wi-Fi に接続している間、「部室状況」から入室できます。
        接続の確認には1〜2分かかることがあります。
      </p>

      {data.device ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="font-mono text-sm text-gray-800">{data.device.macAddress}</p>
            <p className="text-xs text-gray-500">
              {data.connectedRoomIds.length > 0
                ? "部室の Wi-Fi への接続を確認できています"
                : "部室の Wi-Fi への接続を確認できていません"}
            </p>
          </div>
          <button
            type="button"
            disabled={remove.isPending}
            className="px-3 py-1.5 text-xs font-medium text-red-500 transition-colors hover:text-red-700"
            onClick={() => {
              if (window.confirm("この端末の登録を削除しますか？")) remove.mutate();
            }}
          >
            登録を削除
          </button>
        </div>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            register.mutate();
          }}
        >
          <label className="mb-4 block max-w-xs">
            <span className="mb-1 block text-sm font-medium text-gray-700">MACアドレス</span>
            <input
              type="text"
              className="input text-sm"
              value={macAddress}
              onChange={(e) => setMacAddress(e.target.value)}
              placeholder="例: a2:b3:c4:d5:e6:f7"
              autoComplete="off"
            />
          </label>
          <button
            type="submit"
            disabled={!macAddress.trim() || register.isPending}
            className="btn btn-primary text-sm"
          >
            端末を登録
          </button>
        </form>
      )}

      <div className="mt-4 space-y-1 text-xs text-gray-500">
        <p>
          部室の Wi-Fi に接続した状態で、スマートフォンの Wi-Fi 設定からその Wi-Fi
          の詳細を開くと確認できます。
        </p>
        <p>
          iPhone: 「プライベートWi-Fiアドレス」を「固定」にして、その下の「Wi-Fiアドレス」を入力
          <br />
          Android: 詳細に表示される「MACアドレス」（ランダムMACアドレス）を入力
        </p>
        <p>
          Wi-Fi の設定を削除して接続し直すと変わることがあります。その場合は登録し直してください。
        </p>
      </div>
    </div>
  );
}
