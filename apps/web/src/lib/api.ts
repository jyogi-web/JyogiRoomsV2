// サーバー API の呼び出し
//
// サーバー側のルート定義（apps/server/src/routes/*.ts）から型を自動で取り込むため、
// API の URL・入力・レスポンスの型を手で書く必要はない。
//
// 使い方:
//   const data = await call(api.api.rooms.$get());
//   await call(api.api.rooms[":roomId"].exit.$post({ param: { roomId: "1" } }));
import type { AppType } from "@jyogi-rooms/server/types";
import type { ClientResponse } from "hono/client";
import { hc } from "hono/client";
import type { ClientErrorStatusCode, ServerErrorStatusCode } from "hono/utils/http-status";

export const api = hc<AppType>("/");

/** API がエラーを返したときの例外。message はそのまま画面に表示できる */
export class ApiError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

/**
 * API を呼び出し、成功時は JSON を返す。失敗時は ApiError を投げる。
 * 通信自体に失敗した場合（オフラインなど）も ApiError（status: 0）になる。
 */
export async function call<R extends ClientResponse<unknown, number, string>>(
  request: Promise<R>,
): Promise<SuccessBody<R>> {
  let response: R;
  try {
    response = await request;
  } catch {
    throw new ApiError(0, "サーバーに接続できません。通信環境を確認してください");
  }
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null;
    throw new ApiError(
      response.status,
      body?.error ?? `エラーが発生しました（${response.status}）`,
    );
  }
  return (await response.json()) as SuccessBody<R>;
}

/** レスポンスの型のうち、成功（エラー以外）のときの JSON の型 */
type SuccessBody<R> =
  R extends ClientResponse<infer T, infer S, string>
    ? S extends ClientErrorStatusCode | ServerErrorStatusCode
      ? never
      : T
    : never;

/** 例外から画面に表示するメッセージを取り出す */
export function errorMessage(error: unknown) {
  if (error instanceof ApiError) return error.message;
  return "予期しないエラーが発生しました";
}
