// ユーザーのアイコン（Discord のアバター。未設定なら表示名の頭文字）
// 旧システムの UserAvatarComponent を移植したもの

const SIZES = {
  xs: "w-6 h-6 text-[10px]",
  small: "w-8 h-8 text-xs",
  medium: "w-10 h-10 text-sm",
  large: "w-14 h-14 text-lg",
  xl: "w-20 h-20 text-xl",
} as const;

export function UserAvatar({
  user,
  size = "medium",
  className = "",
  borderless = false,
}: {
  user: { displayName: string; avatarUrl: string | null } | null | undefined;
  size?: keyof typeof SIZES;
  className?: string;
  borderless?: boolean;
}) {
  const sizeClass = SIZES[size];
  if (user?.avatarUrl) {
    return (
      <img
        src={user.avatarUrl}
        alt={user.displayName}
        className={`${sizeClass} rounded-full object-cover shadow-sm ${className}`}
        loading="lazy"
      />
    );
  }
  return (
    <div
      className={`${sizeClass} flex items-center justify-center rounded-full bg-gray-200 font-bold text-gray-500 shadow-sm ${
        borderless ? "" : "border-2 border-white"
      } ${className}`}
      aria-label={user?.displayName}
    >
      {Array.from(user?.displayName ?? "?")[0]}
    </div>
  );
}

const ROLE_BADGES = {
  admin: { label: "開発者", className: "bg-red-100 text-red-700" },
  manager: { label: "管理者", className: "bg-amber-100 text-amber-700" },
  observer: { label: "監視者", className: "bg-purple-100 text-purple-700" },
  member: { label: "member", className: "bg-blue-100 text-blue-700" },
} as const;

export function RoleBadge({
  role,
  small = false,
}: {
  role: keyof typeof ROLE_BADGES | null;
  small?: boolean;
}) {
  const badge = role
    ? ROLE_BADGES[role]
    : { label: "未設定", className: "bg-gray-100 text-gray-700" };
  return (
    <span
      className={`inline-block rounded-full px-3 py-1 font-semibold ${badge.className} ${small ? "text-xs" : "text-sm"}`}
    >
      {badge.label}
    </span>
  );
}
