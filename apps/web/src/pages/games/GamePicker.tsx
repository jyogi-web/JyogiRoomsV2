// ゲームの選択（よく遊ぶ順のボタン）と、一覧にないゲームの追加
import { useState } from "react";
import { QueryState } from "../../components/QueryState.tsx";
import { api, call } from "../../lib/api.ts";
import { useApiMutation } from "../../lib/mutation.ts";
import { queryKeys, useGameTitlesQuery } from "../../lib/queries.ts";

export interface GameTitle {
  id: number;
  name: string;
}

/** 表記の違いを無視して検索する（サーバーの重複判定 gameNameKey と同じ規則） */
const toKey = (name: string) => name.normalize("NFKC").toLowerCase().replace(/\s+/g, "");

export function GamePicker({
  busy,
  onSelect,
}: {
  busy: boolean;
  onSelect: (game: GameTitle) => void;
}) {
  const titles = useGameTitlesQuery();
  const [input, setInput] = useState("");
  const create = useApiMutation({
    mutationFn: (name: string) => call(api.api.games.titles.$post({ json: { name } })),
    invalidate: [queryKeys.gameTitles],
    onSuccess: ({ game }) => {
      setInput("");
      onSelect(game);
    },
  });
  const disabled = busy || create.isPending;
  const key = toKey(input);

  return (
    <QueryState query={titles}>
      {(data) => {
        const selectable = data.games.filter((g) => !g.hidden);
        const matched = selectable.filter((g) => toKey(g.name).includes(key));
        const canAdd = key !== "" && !selectable.some((g) => toKey(g.name) === key);
        return (
          <div className="space-y-3">
            <input
              type="search"
              className="input"
              placeholder="ゲーム名で検索・追加"
              aria-label="ゲーム名で検索・追加"
              maxLength={50}
              value={input}
              onChange={(e) => setInput(e.target.value)}
            />
            <div className="grid max-h-80 grid-cols-2 gap-2 overflow-y-auto sm:grid-cols-3">
              {matched.map((game) => (
                <button
                  key={game.id}
                  type="button"
                  disabled={disabled}
                  className="btn btn-secondary min-h-14 text-sm break-words"
                  onClick={() => onSelect(game)}
                >
                  {game.name}
                </button>
              ))}
            </div>
            {canAdd && (
              <div>
                <button
                  type="button"
                  disabled={disabled}
                  className="btn btn-primary min-h-12 w-full text-sm"
                  onClick={() => create.mutate(input)}
                >
                  「{input.trim()}」を追加して選ぶ
                </button>
                <p className="mt-2 text-xs text-gray-500">
                  Switchなどの部室の機器や、スマホ・携帯機で遊ぶゲームを追加してください（PCゲームは対象外です）。
                </p>
              </div>
            )}
            {selectable.length === 0 && key === "" && (
              <p className="text-sm text-gray-500">
                まだゲームが登録されていません。上の欄にゲーム名を入力して追加してください。
              </p>
            )}
          </div>
        );
      }}
    </QueryState>
  );
}
