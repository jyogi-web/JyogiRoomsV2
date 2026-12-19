// ゲームのプレイ履歴（新しい順）
import { useInfiniteQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { Icon } from "../../components/Icons.tsx";
import { QueryState } from "../../components/QueryState.tsx";
import { UserAvatar } from "../../components/UserAvatar.tsx";
import { api, call } from "../../lib/api.ts";
import { elapsedSince, formatMonthDay, formatTime } from "../../lib/format.ts";
import { queryKeys } from "../../lib/queries.ts";

export function GameHistoryPage() {
  const history = useInfiniteQuery({
    queryKey: queryKeys.gameHistory,
    queryFn: ({ pageParam }) =>
      call(api.api.games.history.$get({ query: pageParam ? { beforeId: String(pageParam) } : {} })),
    initialPageParam: null as number | null,
    getNextPageParam: (page) => page.nextBeforeId,
  });

  return (
    <div className="mx-auto max-w-3xl space-y-6 px-4 py-6 md:px-8">
      <div className="flex items-center">
        <Link
          to="/games"
          className="mr-4 text-gray-500 hover:text-gray-700"
          aria-label="ゲーム状況に戻る"
        >
          <Icon name="arrowLeft" className="h-6 w-6" />
        </Link>
        <h1 className="text-2xl font-bold text-gray-800">ゲームの履歴</h1>
      </div>

      <QueryState query={history}>
        {(data) => {
          const sessions = data.pages.flatMap((p) => p.sessions);
          if (sessions.length === 0) {
            return <div className="card py-8 text-center text-gray-500">履歴はまだありません</div>;
          }
          return (
            <div className="space-y-3">
              {sessions.map((s) => (
                <div key={s.id} className="card p-4">
                  <h2 className="font-bold break-words text-gray-800">{s.game.name}</h2>
                  <p className="mt-1 text-xs text-gray-500">
                    {formatMonthDay(s.startedAt)} {formatTime(s.startedAt)}〜{formatTime(s.endedAt)}
                    （{elapsedSince(s.startedAt, new Date(s.endedAt))}）・{s.participants.length}人
                  </p>
                  <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-2">
                    {s.participants.map((user) => (
                      <li key={user.id} className="flex items-center gap-1.5">
                        <UserAvatar user={user} size="xs" />
                        <span className="text-xs text-gray-700">{user.displayName}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
              {history.hasNextPage && (
                <button
                  type="button"
                  disabled={history.isFetchingNextPage}
                  className="btn btn-secondary w-full text-sm"
                  onClick={() => void history.fetchNextPage()}
                >
                  もっと見る
                </button>
              )}
            </div>
          );
        }}
      </QueryState>
    </div>
  );
}
