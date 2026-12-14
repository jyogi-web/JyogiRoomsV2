// 管理画面の共通レイアウト（旧システムの layouts/admin と admin/_nav を移植したもの）
// 見出しとメニューを表示し、その下に各ページを表示する
import { Outlet, useLocation, useNavigate } from "react-router";
import { useMe } from "../../lib/auth.tsx";

interface NavItem {
  label: string;
  to: string;
  /** 開発者（admin）のみ表示する */
  developerOnly?: boolean;
}

const NAV_ITEMS: NavItem[] = [
  { label: "ユーザー管理", to: "/admin" },
  { label: "学生証情報", to: "/admin/cards" },
  { label: "譲渡履歴", to: "/admin/key-transfer-logs" },
  { label: "閲覧ログ", to: "/admin/view-logs" },
  { label: "施錠アナウンス", to: "/admin/announcement" },
  { label: "アップデート情報", to: "/admin/app-updates", developerOnly: true },
  { label: "設定", to: "/admin/settings", developerOnly: true },
];

function isCurrent(item: NavItem, pathname: string) {
  const path = pathname.replace(/\/$/, "");
  // ユーザー管理は、/admin 自体とユーザー・ロールの詳細画面
  if (item.to === "/admin") {
    return path === "/admin" || path.startsWith("/admin/roles") || path.startsWith("/admin/users");
  }
  return path.startsWith(item.to);
}

function AdminNav() {
  const me = useMe();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const items = NAV_ITEMS.filter((item) => !item.developerOnly || me.permissions.admin);
  const current = items.find((item) => isCurrent(item, pathname));

  return (
    <div>
      <select
        aria-label="管理メニュー"
        value={current?.to ?? ""}
        onChange={(e) => {
          if (e.target.value) void navigate(e.target.value);
        }}
        className="cursor-pointer rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-800 focus:border-transparent focus:ring-2 focus:ring-primary focus:outline-none"
      >
        <option value="" disabled>
          メニューを選択
        </option>
        {items.map((item) => (
          <option key={item.to} value={item.to}>
            {item.label}
          </option>
        ))}
      </select>
    </div>
  );
}

export function AdminLayout() {
  const me = useMe();
  return (
    <div className="space-y-6 px-4 py-6 md:px-8">
      <h1 className="text-2xl font-bold text-gray-800">🛡️ 管理画面</h1>
      {me.permissions.adminOrManager ? (
        <>
          <AdminNav />
          <Outlet />
        </>
      ) : (
        // 権限のないユーザーには各ページを表示しない（サーバー側でも拒否している）
        <div className="card p-8 text-center text-gray-500">権限がありません</div>
      )}
    </div>
  );
}
