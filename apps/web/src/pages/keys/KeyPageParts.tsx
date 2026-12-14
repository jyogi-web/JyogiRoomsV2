// 鍵管理の各画面で共通して使う部品
import type { ReactNode } from "react";
import { Link } from "react-router";
import { queryKeys } from "../../lib/queries.ts";

/** 鍵を変更したあとに再取得するデータ（鍵一覧・部室の鍵持ち表示・ナビの鍵管理の表示） */
export const keyMutationInvalidate = [queryKeys.keys, queryKeys.rooms, queryKeys.me];

/** 譲渡・割り当て画面の見出しと「戻る」リンク */
export function KeyFormLayout({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="space-y-6 px-4 py-6 md:px-8">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold text-gray-800">{title}</h1>
        <Link to="/keys" className="text-sm font-medium text-primary hover:text-primary-hover">
          戻る
        </Link>
      </div>
      {children}
    </div>
  );
}

/** 画面を表示できないとき（権限がない、対象が見つからないなど）の案内 */
export function KeyNotice({
  message,
  link,
}: {
  message: string;
  link?: { to: string; label: string };
}) {
  return (
    <div className="card space-y-3 p-6">
      <p className="text-sm text-gray-700">{message}</p>
      {link && (
        <Link
          to={link.to}
          className="inline-block text-sm font-medium text-primary hover:text-primary-hover"
        >
          {link.label}
        </Link>
      )}
    </div>
  );
}
