// ログイン画面（旧システムの dashboard/landing を移植したもの）
// ローカル開発では、Discord を使わずにサンプルユーザーとしてログインできる
import { useQuery } from "@tanstack/react-query";
import { Navigate, useSearchParams } from "react-router";
import { RoleBadge, UserAvatar } from "../components/UserAvatar.tsx";
import { useToast } from "../components/Toast.tsx";
import { api, call, errorMessage } from "../lib/api.ts";
import { useMeQuery } from "../lib/auth.tsx";

const ERROR_MESSAGES: Record<string, string> = {
  not_member: "じょぎの Discord サーバーに参加しているアカウントでログインしてください。",
  failed: "ログインに失敗しました。もう一度お試しください。",
  config: "ログインの設定が完了していません。管理者に連絡してください。",
};

const FEATURES = [
  {
    emoji: "🚪",
    color: "bg-green-100",
    title: "部室状況",
    text: "今だれが部室にいるか、開室中かをリアルタイムで確認。学生証で入退室を自動記録します。",
  },
  {
    emoji: "📅",
    color: "bg-blue-100",
    title: "部室予約",
    text: "カレンダーから日付を選んで予約の作成・編集。予約状況はWeb・Discordどちらからでも確認可能。",
  },
  {
    emoji: "🔑",
    color: "bg-amber-100",
    title: "鍵管理",
    text: "鍵の所持者を一目で確認。譲渡や割り当てもアプリ上で完結します。",
  },
];

function safeReturnTo(value: string | null) {
  return value && value.startsWith("/") && !value.startsWith("//") ? value : "/";
}

export function LoginPage() {
  const [params] = useSearchParams();
  const me = useMeQuery();
  const returnTo = safeReturnTo(params.get("return_to"));
  const error = params.get("error");

  if (me.data) return <Navigate to={returnTo} replace />;

  return (
    <div className="min-h-screen bg-gradient-to-b from-blue-50 via-white to-gray-50">
      <div className="px-4 pt-16 pb-12 text-center md:pt-24 md:pb-16">
        <div className="mx-auto max-w-4xl">
          <img
            src="/JyogiRoomsIcon.webp"
            alt="Jyogi Rooms"
            className="mx-auto mb-6 h-20 w-20 rounded-2xl shadow-lg md:h-24 md:w-24"
          />
          <h1 className="mb-4 text-3xl font-bold text-gray-900 md:text-5xl">Jyogi Rooms</h1>
          <p className="mx-auto max-w-2xl text-lg leading-relaxed text-gray-600 md:text-xl">
            部室の利用状況確認・予約・鍵管理を
            <br className="md:hidden" />
            ひとつにまとめた運用アプリ
          </p>
          {error && (
            <p
              className="mx-auto mt-6 max-w-md rounded-lg bg-red-50 p-3 text-sm text-red-700"
              role="alert"
            >
              {ERROR_MESSAGES[error] ?? ERROR_MESSAGES.failed}
            </p>
          )}
          <div className="mt-8">
            <a
              href={`/auth/login?return_to=${encodeURIComponent(returnTo)}`}
              className="inline-flex items-center gap-3 rounded-xl bg-[#5865F2] px-6 py-3 font-bold text-white shadow-md transition-colors hover:bg-[#4752C4]"
            >
              Discord でログイン
            </a>
          </div>
          {params.get("dev") === "1" || import.meta.env.DEV ? (
            <DevLogin returnTo={returnTo} />
          ) : null}
        </div>
      </div>

      <div className="px-4 py-12 md:py-16">
        <div className="mx-auto grid max-w-5xl gap-6 md:grid-cols-3">
          {FEATURES.map((f) => (
            <div key={f.title} className="card p-6">
              <div
                className={`mb-4 flex h-12 w-12 items-center justify-center rounded-xl ${f.color}`}
              >
                <span className="text-2xl">{f.emoji}</span>
              </div>
              <h3 className="mb-2 text-lg font-bold text-gray-800">{f.title}</h3>
              <p className="text-sm leading-relaxed text-gray-600">{f.text}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/**
 * 開発用ログイン（ローカル開発専用。本番のサーバーはこの API を受け付けない）
 * サンプルデータのユーザーを選んで、権限ごとの表示や操作を確認できる。
 */
function DevLogin({ returnTo }: { returnTo: string }) {
  const toast = useToast();
  const users = useQuery({
    queryKey: ["dev-users"],
    queryFn: () => call(api.auth.dev.users.$get()),
    retry: false,
  });
  if (users.isError || !users.data) return null;

  const login = async (userId: number) => {
    try {
      await call(api.auth.dev.login.$post({ json: { userId } }));
      window.location.href = returnTo;
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };

  return (
    <div className="mx-auto mt-10 max-w-md rounded-2xl border-2 border-dashed border-amber-300 bg-amber-50 p-4 text-left">
      <p className="text-sm font-bold text-amber-800">🛠 開発用ログイン（ローカル環境のみ）</p>
      <ul className="mt-3 space-y-2">
        {users.data.users.map((user) => (
          <li key={user.id}>
            <button
              type="button"
              onClick={() => void login(user.id)}
              className="flex w-full items-center gap-3 rounded-lg bg-white px-3 py-2 text-left shadow-sm hover:bg-gray-50"
            >
              <UserAvatar user={user} size="small" />
              <span className="flex-1 text-sm font-medium">{user.displayName}</span>
              <RoleBadge role={user.role} small />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
