// 管理画面の複数のページで使う小さな部品
import type { ReactNode } from "react";
import { Link } from "react-router";
import { Icon } from "../../components/Icons.tsx";
import { useMe } from "../../lib/auth.tsx";

/** 「〜に戻る」リンク */
export function BackLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link
      to={to}
      className="inline-flex items-center gap-2 rounded-lg bg-gray-100 px-4 py-2 font-medium text-gray-800 transition-colors hover:bg-gray-200"
    >
      <Icon name="arrowLeft" className="h-4 w-4" />
      {children}
    </Link>
  );
}

/**
 * 開発者（admin）だけが使える画面を囲む。管理者（manager）には案内を表示する。
 * 中の画面は開発者のときだけ表示されるので、データ取得も開発者のときだけ行われる。
 * （サーバー側でも拒否している）
 */
export function DeveloperOnly({ children }: { children: ReactNode }) {
  const me = useMe();
  if (!me.permissions.admin) {
    return (
      <div className="card p-8 text-center text-gray-500">この機能は開発者のみ利用できます</div>
    );
  }
  return children;
}

/** @username の表示（ユーザー名が未設定なら空） */
export function atName(username: string | null) {
  return username ? `@${username}` : "";
}

/** 「3時間前」のような相対表示 */
export function timeAgo(value: string) {
  const minutes = Math.floor((Date.now() - new Date(value).getTime()) / 60_000);
  if (minutes < 1) return "たった今";
  if (minutes < 60) return `${minutes}分前`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}時間前`;
  return `${Math.floor(hours / 24)}日前`;
}
