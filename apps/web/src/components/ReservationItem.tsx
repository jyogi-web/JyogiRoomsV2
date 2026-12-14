// 予約の1件表示（旧システムの ReservationComponent を移植したもの）
import type { ReactNode } from "react";
import { formatMonthDay, formatTime } from "../lib/format.ts";
import { UserAvatar } from "./UserAvatar.tsx";

export interface ReservationView {
  id: number;
  startAt: string;
  endAt: string;
  purpose: string | null;
  user: { id: number; displayName: string; avatarUrl: string | null };
}

/** ホーム画面用: 日付・時間・利用目的・予約者を1行で表示する */
export function ReservationRow({ reservation }: { reservation: ReservationView }) {
  return (
    <div className="card relative flex items-center gap-3 overflow-hidden !rounded-lg py-2.5 pr-3 pl-4">
      <div className="absolute top-0 left-0 h-full w-1 bg-primary" />
      <div className="flex flex-shrink-0 text-sm text-gray-800">
        <span className="w-16 font-bold">{formatMonthDay(reservation.startAt)}</span>
        <span>
          {formatTime(reservation.startAt)}~{formatTime(reservation.endAt)}
        </span>
      </div>
      {reservation.purpose && (
        <span className="min-w-0 truncate rounded bg-blue-100 px-2 py-0.5 text-xs font-medium text-blue-700">
          {reservation.purpose}
        </span>
      )}
      <div className="ml-auto flex flex-shrink-0 items-center gap-2">
        <span className="text-sm font-medium text-gray-700">{reservation.user.displayName}</span>
        <UserAvatar user={reservation.user} size="small" />
      </div>
    </div>
  );
}

/** 日付ごとの一覧用: 予約者・時間・利用目的と、操作ボタン（actions）を表示する */
export function ReservationListItem({
  reservation,
  actions,
}: {
  reservation: ReservationView;
  actions?: ReactNode;
}) {
  return (
    <div className="flex items-center justify-between rounded-lg border border-blue-100 bg-white p-3 shadow-sm">
      <div className="flex min-w-0 items-center">
        <div className="mr-3 flex-shrink-0">
          <UserAvatar user={reservation.user} size="small" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-medium text-gray-900">
            {reservation.user.displayName}
          </div>
          <div className="mt-0.5 flex items-center gap-2">
            <div className="text-xs whitespace-nowrap text-gray-500">
              {formatTime(reservation.startAt)} ~ {formatTime(reservation.endAt)}
            </div>
            {reservation.purpose && (
              <div className="max-w-[200px] truncate rounded bg-blue-100 px-2 py-0.5 text-xs font-medium text-blue-700">
                {reservation.purpose}
              </div>
            )}
          </div>
        </div>
      </div>
      {actions && <div className="ml-4 flex items-center gap-2">{actions}</div>}
    </div>
  );
}
