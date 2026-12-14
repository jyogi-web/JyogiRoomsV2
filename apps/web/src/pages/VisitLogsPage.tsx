// 入退室ログ（旧システムの room_statuses/logs を移植したもの）
// 指定した日の入室・退室の履歴を、日付・部室・ユーザーで絞り込んで表示する
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import { QueryState } from "../components/QueryState.tsx";
import { UserAvatar } from "../components/UserAvatar.tsx";
import { api, call } from "../lib/api.ts";
import { formatDuration, formatMonthDay, formatTime, jstDateString } from "../lib/format.ts";
import { useRoomsQuery, useUsersQuery } from "../lib/queries.ts";
import { ExitSourceBadge } from "./logs/ExitSourceBadge.tsx";
import { UserSearch } from "./logs/UserSearch.tsx";

/** URL の date を検証する。不正な値は今日として扱う */
function parseDate(value: string | null) {
  const valid = value && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value));
  return valid ? value : jstDateString();
}

/** URL の ID を検証する。不正な値は絞り込みなしとして扱う */
function parseId(value: string | null) {
  return value && /^[1-9]\d*$/.test(value) ? Number(value) : null;
}

const roomBadgeClass = "inline-block rounded bg-gray-100 px-1.5 py-0.5 font-medium text-gray-700";
/** 「12/14(月) 13:05」 */
const formatMonthDayTime = (at: string) => `${formatMonthDay(at)} ${formatTime(at)}`;

function useVisitLogs(date: string, roomId: number | null, userId: number | null) {
  return useQuery({
    queryKey: ["visit-logs", date, roomId, userId],
    queryFn: () =>
      call(
        api.api["visit-logs"].$get({
          query: { date, roomId: roomId?.toString(), userId: userId?.toString() },
        }),
      ),
    // 絞り込みを切り替えている間は、前の結果を表示したままにする
    placeholderData: keepPreviousData,
  });
}

export function VisitLogsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const date = parseDate(searchParams.get("date"));
  const roomId = parseId(searchParams.get("room"));
  const userId = parseId(searchParams.get("user"));
  const [view, setView] = useState<"split" | "combined">("split");

  const rooms = useRoomsQuery();
  const users = useUsersQuery();
  const logs = useVisitLogs(date, roomId, userId);

  /** 値が null のときは URL からその条件を取り除く */
  function changeParam(key: string, value: string | null) {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (value === null) next.delete(key);
        else next.set(key, value);
        return next;
      },
      { replace: true },
    );
  }

  return (
    <div className="space-y-6 px-4 py-6 md:px-8">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold text-gray-800">📋 入退室ログ</h1>
        <Link to="/rooms" className="btn btn-secondary text-sm">
          🚪 部室状況に戻る
        </Link>
      </div>

      <div className="card p-4">
        <div className="flex flex-wrap items-end gap-3">
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-gray-600">日付</span>
            <input
              type="date"
              className="input text-sm shadow-sm"
              value={date}
              // 入力が途中で空になったときは更新しない
              onChange={(e) => e.target.value && changeParam("date", e.target.value)}
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-gray-600">部室</span>
            <select
              className="input text-sm shadow-sm"
              value={roomId ?? "all"}
              onChange={(e) =>
                changeParam("room", e.target.value === "all" ? null : e.target.value)
              }
            >
              <option value="all">全部室</option>
              {rooms.data?.rooms.map((r) => (
                <option key={r.room.id} value={r.room.id}>
                  {r.room.name}
                </option>
              ))}
            </select>
          </label>
          <div className="min-w-[200px] flex-1">
            <span className="mb-1 block text-xs font-medium text-gray-600">ユーザー</span>
            <UserSearch
              users={users.data?.users ?? []}
              selectedId={userId}
              onChange={(id) => changeParam("user", id === null ? null : String(id))}
            />
          </div>
        </div>
      </div>

      <div className="card">
        <div className="flex flex-col gap-2 border-b border-gray-100 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <h2 className="text-lg font-bold whitespace-nowrap text-gray-800">入退室履歴</h2>
          <div className="flex shrink-0 self-start rounded-lg bg-gray-100 p-0.5 sm:self-auto">
            {(
              [
                ["split", "入退室別"],
                ["combined", "まとめて表示"],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                className={`rounded-md px-3 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                  view === value ? "bg-white text-gray-800 shadow-sm" : "text-gray-500"
                }`}
                onClick={() => setView(value)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <QueryState query={logs}>
          {(data) =>
            data.logs.length === 0 ? (
              <div className="px-5 py-8 text-center text-gray-400">選択日のデータがありません</div>
            ) : (
              <div
                className={`divide-y divide-gray-100 ${logs.isPlaceholderData ? "opacity-60" : ""}`}
              >
                {view === "split" ? (
                  <SplitList logs={data.logs} />
                ) : (
                  <CombinedList visits={data.visits} />
                )}
              </div>
            )
          }
        </QueryState>
      </div>
    </div>
  );
}

type VisitLogsResponse = NonNullable<ReturnType<typeof useVisitLogs>["data"]>;
type VisitLog = VisitLogsResponse["logs"][number];
type Visit = VisitLogsResponse["visits"][number];

/** 入退室別表示: 入室と退室を1件ずつ表示する */
function SplitList({ logs }: { logs: Array<VisitLog> }) {
  return logs.map((log) => {
    const isEnter = log.type === "enter";
    return (
      <div
        key={`${log.type}-${log.at}-${log.user.id}-${log.room.id}`}
        className="flex items-center gap-3 px-5 py-3"
      >
        <span
          className={`w-14 rounded-full px-2 py-0.5 text-center text-xs font-semibold ${
            isEnter ? "bg-green-100 text-green-700" : "bg-orange-100 text-orange-700"
          }`}
        >
          {isEnter ? "入室" : "退室"}
        </span>
        <UserAvatar user={log.user} size="small" />
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <p className="truncate text-sm font-medium text-gray-800">{log.user.displayName}</p>
            {!isEnter && (
              <div className="shrink-0">
                <ExitSourceBadge source={log.source} small />
              </div>
            )}
          </div>
          <p className="text-xs text-gray-500">
            <span className={roomBadgeClass}>{log.room.name}</span> {formatMonthDayTime(log.at)}
          </p>
        </div>
      </div>
    );
  });
}

/** まとめて表示: 入室から退室までを1件にまとめて、滞在時間も表示する */
function CombinedList({ visits }: { visits: Array<Visit> }) {
  return visits.map((visit) => {
    const { enteredAt, exitedAt } = visit;
    const stayedSeconds = exitedAt
      ? Math.floor((new Date(exitedAt).getTime() - new Date(enteredAt).getTime()) / 1000)
      : null;
    return (
      <div
        key={`${enteredAt}-${visit.user.id}-${visit.room.id}`}
        className="flex items-center gap-3 px-5 py-3"
      >
        <UserAvatar user={visit.user} size="small" />
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <p className="truncate text-sm font-medium text-gray-800">{visit.user.displayName}</p>
            {exitedAt && (
              <div className="flex shrink-0 items-center gap-2">
                <ExitSourceBadge source={visit.source} />
                {stayedSeconds !== null && (
                  <span className="inline-block rounded bg-blue-50 px-1.5 py-0.5 text-xs font-medium text-blue-600">
                    {formatDuration(stayedSeconds)}
                  </span>
                )}
              </div>
            )}
          </div>
          <p className="text-xs text-gray-500">
            <span className={roomBadgeClass}>{visit.room.name}</span>{" "}
            {formatMonthDayTime(enteredAt)}
            {exitedAt ? (
              <> → {formatMonthDayTime(exitedAt)}</>
            ) : (
              <span className="font-medium text-green-600"> 入室中</span>
            )}
          </p>
        </div>
      </div>
    );
  });
}
