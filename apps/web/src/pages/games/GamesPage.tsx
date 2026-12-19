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
                {groupByGame(data.sessions).map((sessions) => (
                  <GameCard
                    key={sessions[0].game.id}
                    sessions={sessions}
                    isInside={data.isInside}
                  />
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

/** 同じゲームのグループをまとめる（先に始まったゲームが上） */
function groupByGame(sessions: Array<GameSession>) {
  const groups = new Map<number, Array<GameSession>>();
  for (const session of sessions) {
    groups.set(session.game.id, [...(groups.get(session.game.id) ?? []), session]);
  }
  return [...groups.values()];
}

/** 1つのゲームと、それをプレイ中のグループ */
function GameCard({ sessions, isInside }: { sessions: Array<GameSession>; isInside: boolean }) {
  const count = sessions.reduce((sum, s) => sum + s.participants.length, 0);
  return (
    <section className="card p-5">
      <div className="flex items-start justify-between gap-3">
        <h2 className="min-w-0 text-lg font-bold break-words text-gray-800">
          {sessions[0].game.name}
        </h2>
        <span className="shrink-0 rounded-full bg-green-100 px-2.5 py-1 text-xs font-semibold text-green-700">
          {count}人でプレイ中
        </span>
      </div>
      <div className="divide-y divide-gray-200">
        {sessions.map((session) => (
          <SessionGroup key={session.id} session={session} isInside={isInside} />
        ))}
      </div>
    </section>
  );
}

/** 一度に募集できる人数（サーバー側の上限と同じ） */
const RECRUIT_MAX = 10;
/** ボタン1つで募集できる人数（これより多い場合は「メモ・募集」から選ぶ） */
const QUICK_RECRUIT_COUNTS = [1, 2, 3, 4];

interface SessionDetails {
  note: string;
  recruitCount: number | null;
}

/** メモと募集の入力欄（どちらも任意） */
function DetailsFields({
  value,
  onChange,
}: {
  value: SessionDetails;
  onChange: (value: SessionDetails) => void;
}) {
  return (
    <div className="space-y-2">
      <input
        type="text"
        className="input text-sm"
        aria-label="ひとことメモ（任意）"
        placeholder="ひとことメモ（任意。例: 星墓プレイ中）"
        maxLength={50}
        value={value.note}
        onChange={(e) => onChange({ ...value, note: e.target.value })}
      />
      <label className="flex items-center gap-2 text-sm text-gray-700">
        <span className="shrink-0">📣 一緒に遊ぶ人を</span>
        <select
          className="input text-sm"
          value={value.recruitCount ?? ""}
          onChange={(e) => onChange({ ...value, recruitCount: Number(e.target.value) || null })}
        >
          <option value="">募集しない</option>
          {Array.from({ length: RECRUIT_MAX }, (_, i) => i + 1).map((n) => (
            <option key={n} value={n}>
              @{n} 募集
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

const NO_DETAILS: SessionDetails = { note: "", recruitCount: null };

function StartSection({ status }: { status: GameStatus }) {
  const joined = status.sessions.some((s) => s.isJoined);
  const [opened, setOpened] = useState(false);
  const [details, setDetails] = useState(NO_DETAILS);
  const start = useApiMutation({
    mutationFn: (game: GameTitle) =>
      call(api.api.games.sessions.$post({ json: { gameId: game.id, ...details } })),
    successMessage: (_, game) => `「${game.name}」を開始しました`,
    invalidate,
    onSuccess: () => {
      setOpened(false);
      setDetails(NO_DETAILS);
    },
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
      <div className="mb-3">
        <DetailsFields value={details} onChange={setDetails} />
      </div>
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

function SessionGroup({ session, isInside }: { session: GameSession; isInside: boolean }) {
  const [changing, setChanging] = useState(false);
  /** 編集中のメモと募集。null なら編集していない */
  const [draft, setDraft] = useState<SessionDetails | null>(null);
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
  const update = useApiMutation({
    mutationFn: (json: SessionDetails) =>
      call(api.api.games.sessions[":sessionId"].$patch({ param, json })),
    successMessage: "メモと募集を更新しました",
    invalidate,
    onSuccess: () => setDraft(null),
  });
  const recruit = useApiMutation({
    mutationFn: (recruitCount: number | null) =>
      call(
        api.api.games.sessions[":sessionId"].$patch({
          param,
          json: { note: session.note, recruitCount },
        }),
      ),
    successMessage: (_, count) =>
      count ? `@${count} でDiscordに募集しました` : "募集を終えました",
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
    update.isPending ||
    recruit.isPending ||
    confirmPlaying.isPending;

  return (
    <div className="py-4 last:pb-0">
      {(session.recruitCount || session.note) && (
        <p className="mb-2 text-sm break-words text-gray-800">
          {session.recruitCount && (
            <span className="mr-2 inline-block rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-bold text-amber-800">
              📣 @{session.recruitCount} 募集中
            </span>
          )}
          {session.note}
        </p>
      )}
      <p className="text-xs text-gray-500">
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

      {session.isJoined && !draft && (
        <div className="mt-4 rounded-xl bg-amber-50 p-3">
          {session.recruitCount ? (
            <button
              type="button"
              disabled={busy}
              className="btn btn-secondary w-full text-sm"
              onClick={() => recruit.mutate(null)}
            >
              募集を終える
            </button>
          ) : (
            <>
              <p className="mb-2 text-xs text-amber-800">
                📣 あと何人？ 押すとすぐにDiscordで募集します
              </p>
              <div className="grid grid-cols-4 gap-2">
                {QUICK_RECRUIT_COUNTS.map((count) => (
                  <button
                    key={count}
                    type="button"
                    aria-label={`@${count} で募集する`}
                    disabled={busy}
                    className="btn btn-secondary text-sm"
                    onClick={() => recruit.mutate(count)}
                  >
                    @{count}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      )}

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
            className="btn flex-1 whitespace-nowrap bg-orange-500 text-sm text-white hover:bg-orange-600"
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
              className="btn btn-secondary flex-1 whitespace-nowrap text-sm"
              onClick={() => setChanging((v) => !v)}
            >
              {changing ? "変更をやめる" : "ゲームを変更"}
            </button>
            <button
              type="button"
              disabled={busy}
              className="btn btn-secondary flex-1 whitespace-nowrap text-sm"
              onClick={() =>
                setDraft(
                  draft ? null : { note: session.note ?? "", recruitCount: session.recruitCount },
                )
              }
            >
              {draft ? "編集をやめる" : "メモ・募集"}
            </button>
            <button
              type="button"
              disabled={busy}
              className="btn flex-1 whitespace-nowrap bg-red-500 text-sm text-white hover:bg-red-600"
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

      {draft && (
        <form
          className="mt-4 border-t border-gray-100 pt-4"
          onSubmit={(e) => {
            e.preventDefault();
            update.mutate(draft);
          }}
        >
          <DetailsFields value={draft} onChange={setDraft} />
          <button type="submit" disabled={busy} className="btn btn-primary mt-2 w-full text-sm">
            保存する
          </button>
        </form>
      )}

      {changing && (
        <div className="mt-4 border-t border-gray-100 pt-4">
          <p className="mb-3 text-xs text-gray-500">参加者はそのままで、遊ぶゲームを変更します。</p>
          <GamePicker busy={busy} onSelect={(game) => change.mutate(game)} />
        </div>
      )}
    </div>
  );
}
