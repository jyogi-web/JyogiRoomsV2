// 読み込み中・エラーの表示
// 「データが存在しない」と「取得に失敗した」を区別して表示するために使う
import type { ReactNode } from "react";
import bunnyLoading from "../assets/bunny_loading_small.gif";
import { errorMessage } from "../lib/api.ts";

export function Loading({ label = "読み込み中..." }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-3 py-10 text-sm text-gray-500">
      <img src={bunnyLoading} alt="" className="h-10 w-10" />
      <span>{label}</span>
    </div>
  );
}

export function LoadingScreen() {
  return (
    <div className="flex min-h-screen items-center justify-center">
      <Loading />
    </div>
  );
}

export function ErrorBox({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  return (
    <div
      className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700"
      role="alert"
    >
      <p className="font-bold">⚠️ 情報を取得できませんでした</p>
      <p className="mt-1">{errorMessage(error)}</p>
      {onRetry && (
        <button type="button" className="btn btn-secondary mt-3 text-sm" onClick={onRetry}>
          再読み込み
        </button>
      )}
    </div>
  );
}

/**
 * useQuery の結果に応じて、読み込み中・エラー・データを出し分ける。
 * 例: <QueryState query={roomsQuery}>{(data) => <RoomList rooms={data.rooms} />}</QueryState>
 */
export function QueryState<T>({
  query,
  children,
}: {
  query: { data: T | undefined; error: unknown; isPending: boolean; refetch: () => unknown };
  children: (data: T) => ReactNode;
}) {
  if (query.isPending) return <Loading />;
  if (query.data === undefined)
    return <ErrorBox error={query.error} onRetry={() => void query.refetch()} />;
  return <>{children(query.data)}</>;
}
