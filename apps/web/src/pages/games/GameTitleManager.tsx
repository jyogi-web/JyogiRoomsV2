// ゲームの候補の管理（admin / manager のみ）。対象外のゲームを候補から外す・戻す
import { QueryState } from "../../components/QueryState.tsx";
import { api, call } from "../../lib/api.ts";
import { useApiMutation } from "../../lib/mutation.ts";
import { queryKeys, useGameTitlesQuery } from "../../lib/queries.ts";

export function GameTitleManager() {
  const titles = useGameTitlesQuery();
  const setHidden = useApiMutation({
    mutationFn: ({ id, hidden }: { id: number; name: string; hidden: boolean }) =>
      call(
        api.api.games.titles[":gameId"].$patch({ param: { gameId: String(id) }, json: { hidden } }),
      ),
    successMessage: (_, { name, hidden }) =>
      `「${name}」を候補${hidden ? "から外しました" : "に戻しました"}`,
    invalidate: [queryKeys.gameTitles],
  });

  return (
    <details className="card p-5">
      <summary className="cursor-pointer text-sm font-bold text-gray-700">
        ゲームの候補を管理（管理者のみ）
      </summary>
      <p className="mt-2 text-xs text-gray-500">
        候補から外しても、過去の履歴は残ります。プレイ中のゲームには影響しません。
      </p>
      <QueryState query={titles}>
        {(data) => (
          <ul className="mt-3 divide-y divide-gray-100">
            {data.games.map((game) => (
              <li key={game.id} className="flex items-center justify-between gap-3 py-2">
                <span
                  className={`min-w-0 text-sm break-words ${game.hidden ? "text-gray-400 line-through" : "text-gray-800"}`}
                >
                  {game.name}
                </span>
                <button
                  type="button"
                  disabled={setHidden.isPending}
                  className="btn btn-secondary shrink-0 text-xs"
                  onClick={() => setHidden.mutate({ ...game, hidden: !game.hidden })}
                >
                  {game.hidden ? "戻す" : "外す"}
                </button>
              </li>
            ))}
          </ul>
        )}
      </QueryState>
    </details>
  );
}
