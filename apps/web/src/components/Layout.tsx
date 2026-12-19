// ログイン後の共通レイアウト（PC: 左サイドバー / スマートフォン: 上部ヘッダーと下部ナビ）
// 旧システムの layouts/application.html.erb を移植したもの
import { useState } from "react";
import { Link, NavLink, Outlet } from "react-router";
import { useLogout, useMe } from "../lib/auth.tsx";
import type { IconName } from "./Icons.tsx";
import { Icon } from "./Icons.tsx";
import { UserAvatar } from "./UserAvatar.tsx";

interface NavItem {
  to: string;
  icon: IconName;
  label: string;
  /** 前方一致で選択中にする（例: /admin 配下） */
  matchPrefix?: boolean;
  /** スマートフォンの下部ナビには出さない（幅が足りないため。ホームから開ける） */
  desktopOnly?: boolean;
}

function useNavItems(): NavItem[] {
  const me = useMe();
  const items: NavItem[] = [
    { to: "/", icon: "home", label: "ホーム" },
    { to: "/rooms", icon: "door", label: "部室状況" },
    { to: "/games", icon: "game", label: "ゲーム", matchPrefix: true },
    { to: "/plans", icon: "clock", label: "来室予定", desktopOnly: true },
    { to: "/reservations", icon: "calendar", label: "部室予約", matchPrefix: true },
  ];
  // 鍵の所持者と管理者のみ鍵管理を表示する
  if (me.permissions.adminOrManager || me.keyRoomIds.length > 0) {
    items.push({ to: "/keys", icon: "key", label: "鍵管理", matchPrefix: true });
  }
  items.push({ to: "/stats", icon: "chart", label: "統計", matchPrefix: true });
  if (me.permissions.adminOrManager) {
    items.push({ to: "/admin", icon: "shield", label: "管理画面", matchPrefix: true });
  }
  return items;
}

function AppBrand({ sizeClass }: { sizeClass: string }) {
  return (
    <Link to="/" className="flex items-center gap-2">
      <img
        src="/JyogiRoomsIcon.webp"
        alt="Jyogi Rooms"
        className={`${sizeClass} rounded-full object-cover`}
      />
      <span className="text-xl font-bold text-gray-800">Jyogi Rooms</span>
    </Link>
  );
}

function UserMenuItems({ onNavigate }: { onNavigate?: () => void }) {
  const me = useMe();
  const logout = useLogout();
  return (
    <>
      <Link
        to="/card"
        onClick={onNavigate}
        className="flex w-full items-center gap-3 px-4 py-3 text-gray-700 transition-colors hover:bg-gray-50"
      >
        <Icon name="card" />
        <span className="text-sm font-medium">学生証管理</span>
        {!me.hasCard && <span className="ml-auto text-xs font-medium text-red-500">未登録</span>}
      </Link>
      <button
        type="button"
        onClick={() => {
          if (window.confirm("ログアウトしますか？")) void logout();
        }}
        className="flex w-full items-center gap-3 border-t border-gray-100 px-4 py-3 text-left text-red-600 transition-colors hover:bg-red-50"
      >
        <Icon name="logout" />
        <span className="text-sm font-medium">ログアウト</span>
      </button>
    </>
  );
}

export function Layout() {
  const me = useMe();
  const navItems = useNavItems();
  const [menuOpen, setMenuOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  return (
    <>
      {/* PC: サイドバー */}
      <aside className="fixed top-0 left-0 z-30 hidden h-screen w-64 flex-col border-r border-gray-200 bg-white md:flex">
        <div className="flex h-16 items-center border-b border-gray-100 px-6">
          <AppBrand sizeClass="w-12 h-12" />
        </div>
        <nav className="flex-1 space-y-1 px-4 py-6">
          {navItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={!item.matchPrefix}
              className={({ isActive }) =>
                `group flex items-center gap-3 rounded-lg px-4 py-3 transition-all duration-150 active:scale-95 ${
                  isActive
                    ? "bg-primary text-white"
                    : "text-gray-600 hover:bg-gray-50 hover:text-primary"
                }`
              }
            >
              <Icon name={item.icon} />
              <span className="font-medium">{item.label}</span>
            </NavLink>
          ))}
        </nav>
        <div className="px-4 pb-2">
          <Link
            to="/updates"
            className="flex items-center gap-3 rounded-lg px-3 py-2 text-gray-600 transition-colors hover:bg-gray-100"
          >
            <Icon name="bell" />
            <span className="text-sm font-medium">アップデート履歴</span>
          </Link>
        </div>
        <div className="relative border-t border-gray-200 p-4">
          <button
            type="button"
            onClick={() => setMenuOpen((open) => !open)}
            className="flex w-full items-center gap-3 rounded-lg px-2 py-2 transition-colors hover:bg-gray-100"
          >
            <div className="relative">
              <UserAvatar user={me.user} />
              {!me.hasCard && (
                <span className="absolute -top-1 -right-1 h-3.5 w-3.5 rounded-full border-2 border-white bg-red-500" />
              )}
            </div>
            <div className="flex flex-1 flex-col text-left">
              <span className="text-sm font-bold text-gray-800">{me.user.displayName}</span>
              {me.user.username && (
                <span className="text-xs text-gray-500">@{me.user.username}</span>
              )}
            </div>
          </button>
          {menuOpen && (
            <div className="absolute right-4 bottom-full left-4 mb-2 overflow-hidden rounded-lg border border-gray-200 bg-white shadow-lg">
              <UserMenuItems onNavigate={() => setMenuOpen(false)} />
            </div>
          )}
        </div>
      </aside>

      {/* スマートフォン: ヘッダー */}
      <header className="fixed top-0 left-0 z-30 flex h-14 w-full items-center justify-between border-b border-gray-200 bg-white px-4 md:hidden">
        <AppBrand sizeClass="w-11 h-11" />
        <div className="flex items-center gap-3">
          <Link
            to="/updates"
            className="text-gray-500 hover:text-gray-700"
            aria-label="アップデート履歴"
          >
            <Icon name="bell" className="h-6 w-6" />
          </Link>
          <div className="relative">
            <button
              type="button"
              className="relative"
              onClick={() => setMobileMenuOpen((open) => !open)}
            >
              <UserAvatar user={me.user} size="small" />
              {!me.hasCard && (
                <span className="absolute -top-1 -right-1 h-3 w-3 rounded-full border-2 border-white bg-red-500" />
              )}
            </button>
            {mobileMenuOpen && (
              <>
                <button
                  type="button"
                  aria-label="メニューを閉じる"
                  className="fixed inset-0 z-40 cursor-default"
                  onClick={() => setMobileMenuOpen(false)}
                />
                <div className="absolute top-full right-0 z-50 mt-2 w-48 overflow-hidden rounded-lg border border-gray-200 bg-white shadow-lg">
                  <div className="border-b border-gray-100 px-4 py-3">
                    <p className="text-sm font-bold text-gray-800">{me.user.displayName}</p>
                    {me.user.username && (
                      <p className="text-xs text-gray-500">@{me.user.username}</p>
                    )}
                  </div>
                  <UserMenuItems onNavigate={() => setMobileMenuOpen(false)} />
                </div>
              </>
            )}
          </div>
        </div>
      </header>

      <main className="pt-14 pb-20 md:ml-64 md:pt-0 md:pb-0">
        <Outlet />
      </main>

      {/* スマートフォン: 下部ナビゲーション */}
      <nav className="safe-area-bottom fixed bottom-0 left-0 z-50 flex h-20 w-full items-start justify-around border-t border-gray-200 bg-white px-2 pt-1 pb-6 md:hidden">
        {navItems
          .filter((item) => !item.desktopOnly)
          .map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={!item.matchPrefix}
              className={({ isActive }) =>
                `group flex h-full w-full flex-col items-center justify-center transition-all duration-150 active:scale-90 ${
                  isActive ? "text-primary" : "text-gray-400 hover:text-primary"
                }`
              }
            >
              <Icon name={item.icon} className="h-6 w-6" />
              <span className="mt-1 text-[10px] font-medium">{item.label}</span>
            </NavLink>
          ))}
      </nav>
    </>
  );
}

/** ページの見出し（各画面の上部） */
export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-2xl font-bold text-gray-800">{title}</h1>
        {description && <p className="mt-1 text-sm text-gray-500">{description}</p>}
      </div>
      {actions}
    </div>
  );
}

/** ページ本体の余白と最大幅 */
export function Page({ children }: { children: React.ReactNode }) {
  return <div className="mx-auto max-w-5xl p-4 md:p-8">{children}</div>;
}
