// ログイン中のユーザー情報
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { Navigate, useLocation } from "react-router";
import { LoadingScreen } from "../components/QueryState.tsx";
import { ApiError, api, call } from "./api.ts";

export const meQueryKey = ["me"] as const;

export function useMeQuery() {
  return useQuery({
    queryKey: meQueryKey,
    queryFn: () => call(api.api.me.$get()),
    // 未ログイン（401）は再試行しない
    retry: (count, error) => !(error instanceof ApiError && error.status === 401) && count < 2,
    staleTime: 60_000,
  });
}

export type Me = NonNullable<ReturnType<typeof useMeQuery>["data"]>;

/** ログイン済みの画面でのみ使う。ユーザー情報を返す */
export function useMe(): Me {
  const { data } = useMeQuery();
  if (!data) throw new Error("useMe はログイン済みの画面（RequireLogin の内側）でのみ使用できます");
  return data;
}

/** ログインしていなければログイン画面へ移動する */
export function RequireLogin({ children }: { children: ReactNode }) {
  const { data, error, isPending } = useMeQuery();
  const location = useLocation();
  if (isPending) return <LoadingScreen />;
  if (error instanceof ApiError && error.status === 401) {
    const returnTo = location.pathname + location.search;
    return <Navigate to={`/login?return_to=${encodeURIComponent(returnTo)}`} replace />;
  }
  if (!data) {
    return (
      <div className="flex min-h-screen items-center justify-center p-6 text-center text-gray-600">
        <div>
          <p className="font-bold">サーバーに接続できませんでした</p>
          <p className="mt-2 text-sm">{error?.message}</p>
          <button
            type="button"
            className="btn btn-secondary mt-4"
            onClick={() => window.location.reload()}
          >
            再読み込み
          </button>
        </div>
      </div>
    );
  }
  return children;
}

export function useLogout() {
  const queryClient = useQueryClient();
  return async () => {
    await call(api.auth.logout.$post()).catch(() => {});
    queryClient.clear();
    window.location.href = "/login";
  };
}
