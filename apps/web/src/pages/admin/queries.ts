// 管理画面のデータ取得（React Query）
// queryKey は、更新後の再取得（useApiMutation の invalidate）にも使う
import { useQuery } from "@tanstack/react-query";
import { api, call } from "../../lib/api.ts";

export const adminKeys = {
  /** 管理画面のデータすべて（更新後にまとめて再取得したいときに使う） */
  all: ["admin"],
  users: ["admin", "users"],
  user: (id: number) => ["admin", "users", id],
  roles: ["admin", "roles"],
  cards: ["admin", "cards"],
  keyTransferLogs: ["admin", "key-transfer-logs"],
  viewLogs: (category: ViewCategory | undefined) => ["admin", "view-logs", category ?? "all"],
  settings: ["admin", "settings"],
  announcement: ["admin", "announcement"],
  appUpdates: ["admin", "app-updates"],
} as const;

const fetchUsers = () => call(api.api.admin.users.$get());
const fetchUser = (id: number) =>
  call(api.api.admin.users[":id"].$get({ param: { id: String(id) } }));

export type AdminUser = Awaited<ReturnType<typeof fetchUsers>>["users"][number];
export type AdminUserDetail = Awaited<ReturnType<typeof fetchUser>>["user"];
export type RoleName = NonNullable<AdminUser["role"]>;

/** ロールの選択肢（サーバー側の定義と同じ。型で食い違いを検知できる） */
export const ROLE_NAMES: RoleName[] = ["admin", "manager", "member", "observer"];

export const VIEW_CATEGORIES = ["room_status", "ranking", "stats", "app"] as const;
export type ViewCategory = (typeof VIEW_CATEGORIES)[number];

export function useAdminUsersQuery() {
  return useQuery({ queryKey: adminKeys.users, queryFn: fetchUsers });
}

export function useAdminUserQuery(id: number) {
  return useQuery({ queryKey: adminKeys.user(id), queryFn: () => fetchUser(id) });
}

export function useAdminRolesQuery() {
  return useQuery({
    queryKey: adminKeys.roles,
    queryFn: () => call(api.api.admin.roles.$get()),
  });
}

export function useAdminCardsQuery() {
  return useQuery({
    queryKey: adminKeys.cards,
    queryFn: () => call(api.api.admin.cards.$get()),
  });
}

export function useAdminKeyTransferLogsQuery() {
  return useQuery({
    queryKey: adminKeys.keyTransferLogs,
    queryFn: () => call(api.api.admin["key-transfer-logs"].$get()),
  });
}

export function useAdminViewLogsQuery(category: ViewCategory | undefined) {
  return useQuery({
    queryKey: adminKeys.viewLogs(category),
    queryFn: () => call(api.api.admin["view-logs"].$get({ query: category ? { category } : {} })),
  });
}

export function useAdminSettingsQuery() {
  return useQuery({
    queryKey: adminKeys.settings,
    queryFn: () => call(api.api.admin.settings.$get()),
  });
}

export function useAdminAnnouncementQuery() {
  return useQuery({
    queryKey: adminKeys.announcement,
    queryFn: () => call(api.api.admin.announcement.$get()),
  });
}

export function useAdminAppUpdatesQuery() {
  return useQuery({
    queryKey: adminKeys.appUpdates,
    queryFn: () => call(api.api.admin["app-updates"].$get()),
  });
}
