// 第２部室のゲーム状況（部室に貼る QR コードの飛び先）
// スマートフォンで「開く → ゲームを選ぶ」「開く → 参加する」だけで済むように、操作を最初から表示する
import { useState } from "react";
import { Link } from "react-router";
import { QueryState } from "../../components/QueryState.tsx";
import { UserAvatar } from "../../components/UserAvatar.tsx";
import { api, call } from "../../lib/api.ts";
import { useMe } from "../../lib/auth.tsx";
import { elapsedSince, formatTime } from "../../lib/format.ts";
import { useApiMutation } from "../../lib/mutation.ts";
import type { GameSession, GameStatus } from "../../lib/queries.ts";
import { queryKeys, useGameStatusQuery } from "../../lib/queries.ts";
import type { GameTitle } from "./GamePicker.tsx";
import { GamePicker } from "./GamePicker.tsx";
import { GameTitleManager } from "./GameTitleManager.tsx";

const invalidate = [queryKeys.games];

export function GamesPage() {
  const me = useMe();
  const status = useGameStatusQuery();

  return (
    <div className="mx-auto max-w-3xl space-y-6 px-4 py-6 md:px-8">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-gray-800">🎮 ゲーム状況</h1>
        <Link to="/games/history" className="btn btn-secondary text-sm">
          📋 履歴を見る
        </Link>
      </div>

      <QueryState query={status}>
        {(data) => (
          <>
            {data.sessions.length === 0 ? (
              <div className="card py-8 text-center text-gray-500">
                {data.room.name}でプレイ中のゲームはありません
              </div>
            ) : (
              <div className="space-y-4">
                {data.sessions.map((session) => (
                  <SessionCard key={session.id} session={session} isInside={data.isInside} />
                ))}
              </div>
            )}
            <StartSection status={data} />
          </>
        )}
      </QueryState>

      {me.permissions.adminOrManager && <GameTitleManager />}
    </div>
  );
}

function StartSection({ status }: { status: GameStatus }) {
  const joined = status.sessions.some((s) => s.isJoined);
  const [opened, setOpened] = useState(false);
  const start = useApiMutation({
    mutationFn: (game: GameTitle) =>
      call(api.api.games.sessions.$post({ json: { gameId: game.id } })),
    successMessage: (_, game) => `「${game.name}」を開始しました`,
    invalidate,
    onSuccess: () => setOpened(false),
  });

  if (!status.isInside) {
    return (
      <p className="rounded-xl border border-blue-200 bg-blue-50 p-4 text-sm text-blue-800">
        開始・参加するには、先に{status.room.name}のリーダーに学生証をタッチして入室してください。
      </p>
    );
  }
  if (joined && !opened) {
    return (
      <button
        type="button"
        className="btn btn-secondary w-full text-sm"
        onClick={() => setOpened(true)}
      >
        別のゲームを始める
      </button>
    );
  }
  return (
    <section className="card p-5">
      <h2 className="text-lg font-bold text-gray-800">ゲームを始める</h2>
      <p className="mt-1 mb-4 text-xs text-gray-500">
        {joined
          ? "始めると、今のゲームからは自動で抜けます。"
          : "選ぶとすぐに開始します。一緒に遊ぶ人は、各自のスマートフォンから参加してください。"}
      </p>
      <GamePicker
        busy={start.isPending}
        onSelect={(game) => {
          const playing = status.sessions.some((s) => s.game.id === game.id);
          if (
            !playing ||
            window.confirm(
              `「${game.name}」は既にプレイ中です。一緒に遊ぶ場合は「参加する」を押してください。\n別のグループとして新しく始めますか？`,
            )
          ) {
            start.mutate(game);
          }
        }}
      />
    </section>
  );
}

function SessionCard({ session, isInside }: { session: GameSession; isInside: boolean }) {
  const [changing, setChanging] = useState(false);
  const param = { sessionId: String(session.id) };
  const name = session.game.name;

  const join = useApiMutation({
    mutationFn: () => call(api.api.games.sessions[":sessionId"].join.$post({ param })),
    successMessage: `「${name}」に参加しました`,
    invalidate,
  });
  const leave = useApiMutation({
    mutationFn: () => call(api.api.games.leave.$post()),
    successMessage: `「${name}」から抜けました`,
    invalidate,
  });
  const end = useApiMutation({
    mutationFn: () => call(api.api.games.sessions[":sessionId"].end.$post({ param })),
    successMessage: `「${name}」を終了しました`,
    invalidate,
  });
  const change = useApiMutation({
    mutationFn: (game: GameTitle) =>
      call(api.api.games.sessions[":sessionId"].change.$post({ param, json: { gameId: game.id } })),
    successMessage: (_, game) => `「${game.name}」に変更しました`,
    invalidate,
  });
  const confirmPlaying = useApiMutation({
    mutationFn: () => call(api.api.games.sessions[":sessionId"].confirm.$post({ param })),
    invalidate,
  });
  const busy =
    join.isPending ||
    leave.isPending ||
    end.isPending ||
    change.isPending ||
    confirmPlaying.isPending;

  return (
    <section className="card p-5">
      <div className="flex items-start justify-between gap-3">
        <h2 className="min-w-0 text-lg font-bold break-words text-gray-800">{name}</h2>
        <span className="shrink-0 rounded-full bg-green-100 px-2.5 py-1 text-xs font-semibold text-green-700">
          {session.participants.length}人でプレイ中
        </span>
      </div>
      <p className="mt-1 text-xs text-gray-500">
        {formatTime(session.startedAt)} 開始（{elapsedSince(session.startedAt)}）・最終更新{" "}
        {formatTime(session.lastActivityAt)}
      </p>

      {session.needsConfirmation && (
        <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
          <p className="font-bold">⏰ まだ遊んでいますか？</p>
          <p className="mt-1 text-xs">長時間更新がありません。終わっていたら終了してください。</p>
          {session.canManage && (
            <button
              type="button"
              disabled={busy}
              className="btn btn-secondary mt-2 text-sm"
              onClick={() => confirmPlaying.mutate()}
            >
              まだ遊んでいる
            </button>
          )}
        </div>
      )}

      <ul className="mt-4 flex flex-wrap gap-x-4 gap-y-2">
        {session.participants.map(({ user }) => (
          <li key={user.id} className="flex items-center gap-2">
            <UserAvatar user={user} size="small" />
            <span className="text-sm font-medium text-gray-800">{user.displayName}</span>
          </li>
        ))}
      </ul>

      <div className="mt-4 flex flex-wrap gap-2">
        {!session.isJoined && isInside && (
          <button
            type="button"
            disabled={busy}
            className="btn btn-primary min-h-12 w-full"
            onClick={() => join.mutate()}
          >
            参加する
          </button>
        )}
        {session.isJoined && (
          <button
            type="button"
            disabled={busy}
            className="btn flex-1 bg-orange-500 text-sm text-white hover:bg-orange-600"
            onClick={() => leave.mutate()}
          >
            抜ける
          </button>
        )}
        {session.canManage && (
          <>
            <button
              type="button"
              disabled={busy}
              className="btn btn-secondary flex-1 text-sm"
              onClick={() => setChanging((v) => !v)}
            >
              {changing ? "変更をやめる" : "ゲームを変更"}
            </button>
            <button
              type="button"
              disabled={busy}
              className="btn flex-1 bg-red-500 text-sm text-white hover:bg-red-600"
              onClick={() => {
                if (window.confirm(`「${name}」を終了しますか？\n参加者全員のプレイが終了します。`))
                  end.mutate();
              }}
            >
              終了する
            </button>
          </>
        )}
      </div>

      {changing && (
        <div className="mt-4 border-t border-gray-100 pt-4">
          <p className="mb-3 text-xs text-gray-500">参加者はそのままで、遊ぶゲームを変更します。</p>
          <GamePicker busy={busy} onSelect={(game) => change.mutate(game)} />
        </div>
      )}
    </section>
  );
}
