// データを変更する操作（予約の作成・退室など）の共通処理
// 成功・失敗をトースト表示し、成功時は関連する表示を最新の状態に更新する。
import type { QueryKey } from "@tanstack/react-query";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useToast } from "../components/Toast.tsx";
import { errorMessage } from "./api.ts";

export function useApiMutation<TVariables = void, TResult = unknown>(options: {
  mutationFn: (variables: TVariables) => Promise<TResult>;
  /** 成功時に表示するメッセージ */
  successMessage?: string | ((result: TResult, variables: TVariables) => string);
  /** 成功時に再取得するデータ（例: [["rooms"], ["me"]]） */
  invalidate?: QueryKey[];
  onSuccess?: (result: TResult, variables: TVariables) => void;
}) {
  const queryClient = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: options.mutationFn,
    onSuccess: async (result, variables) => {
      const message =
        typeof options.successMessage === "function"
          ? options.successMessage(result, variables)
          : options.successMessage;
      if (message) toast.success(message);
      await Promise.all(
        (options.invalidate ?? []).map((queryKey) => queryClient.invalidateQueries({ queryKey })),
      );
      options.onSuccess?.(result, variables);
    },
    onError: (error) => toast.error(errorMessage(error)),
  });
}
