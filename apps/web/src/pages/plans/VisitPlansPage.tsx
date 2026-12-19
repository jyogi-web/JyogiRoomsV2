// 来室予定（1週間分を日付ごとのリストで表示する）
import { useState } from "react";
import { useSearchParams } from "react-router";
import { QueryState } from "../../components/QueryState.tsx";
import { UserAvatar } from "../../components/UserAvatar.tsx";
import { api, call } from "../../lib/api.ts";
import { useMe } from "../../lib/auth.tsx";
import { addDays, formatMonthDay, jstDateString } from "../../lib/format.ts";
import { useApiMutation } from "../../lib/mutation.ts";
import type { VisitPlan } from "../../lib/queries.ts";
import { queryKeys, useVisitPlansQuery } from "../../lib/queries.ts";
import { VisitPlanForm } from "./VisitPlanForm.tsx";
import { formatSlots } from "./slots.ts";

const DAYS = 7;

export function VisitPlansPage() {
  const today = jstDateString();
  const [params, setParams] = useSearchParams();
  const param = params.get("from") ?? "";
  const from = /^\d{4}-\d{2}-\d{2}$/.test(param) ? param : today;
  const plans = useVisitPlansQuery(from, DAYS);
  const move = (date: string) => setParams(date === today ? {} : { from: date });

  return (
    <div className="mx-auto max-w-3xl space-y-4 px-4 py-6 md:px-8">
      <div>
        <h1 className="text-2xl font-bold text-gray-800">🙋 来室予定</h1>
        <p className="mt-1 text-xs text-gray-500">
          部室に行くつもりの時間を共有します。部室の予約ではないため、利用時間は確保されません。
        </p>
      </div>

      <div className="flex gap-2">
        <button
          type="button"
          className="btn btn-secondary flex-1 text-sm"
          onClick={() => move(addDays(from, -DAYS))}
        >
          前の週
        </button>
        <button
          type="button"
          className="btn btn-secondary flex-1 text-sm"
          disabled={from === today}
          onClick={() => move(today)}
        >
          今日から
        </button>
        <button
          type="button"
          className="btn btn-secondary flex-1 text-sm"
          onClick={() => move(addDays(from, DAYS))}
        >
          次の週
        </button>
      </div>

      <QueryState query={plans}>
        {(data) => (
          <div className="space-y-3">
            {Array.from({ length: DAYS }, (_, i) => addDays(from, i)).map((date) => (
              <DaySection
                key={date}
                date={date}
                isToday={date === today}
                isPast={date < today}
                rooms={data.rooms}
                plans={data.plans.filter((p) => p.date === date)}
              />
            ))}
          </div>
        )}
      </QueryState>
    </div>
  );
}

function DaySection({
  date,
  isToday,
  isPast,
  rooms,
  plans,
}: {
  date: string;
  isToday: boolean;
  isPast: boolean;
  rooms: Array<{ id: number; name: string }>;
  plans: VisitPlan[];
}) {
  const me = useMe();
  const [adding, setAdding] = useState(false);
  const create = useApiMutation({
    mutationFn: (json: { roomId: number; slots: number[]; openEnded: boolean }) =>
      call(api.api["visit-plans"].$post({ json: { date, ...json } })),
    successMessage: "来室予定を登録しました",
    invalidate: [queryKeys.visitPlans],
    onSuccess: () => setAdding(false),
  });
  // 同じ日・部室の予定は1件にまとめるため、登録済みの部室は選択肢に出さない
  const selectable = rooms.filter(
    (room) => !plans.some((p) => p.room.id === room.id && p.user.id === me.user.id),
  );

  return (
    <section className={`card ${isToday ? "!border-primary/40" : ""}`}>
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-bold text-gray-800">
          {formatMonthDay(date)}
          {isToday && <span className="ml-2 text-xs font-semibold text-primary">今日</span>}
        </h2>
        {!isPast && (adding || selectable.length > 0) && (
          <button
            type="button"
            className="btn btn-secondary text-sm"
            aria-label={`${formatMonthDay(date)}の予定を${adding ? "追加しない" : "追加"}`}
            onClick={() => setAdding((v) => !v)}
          >
            {adding ? "やめる" : "＋ 追加"}
          </button>
        )}
      </div>

      {adding && (
        <div className="mt-3 border-t border-gray-100 pt-3">
          <VisitPlanForm
            rooms={selectable}
            busy={create.isPending}
            submitLabel="登録する"
            onSubmit={({ roomId, ...time }) => create.mutate({ roomId: roomId!, ...time })}
          />
        </div>
      )}

      {plans.length === 0 && !adding && <p className="mt-2 text-sm text-gray-400">予定なし</p>}
      {rooms.map((room) => {
        const roomPlans = plans.filter((p) => p.room.id === room.id);
        return (
          roomPlans.length > 0 && (
            <div key={room.id} className="mt-3">
              <h3 className="text-xs font-semibold text-gray-500">
                {room.name}（{roomPlans.length}人）
              </h3>
              <ul className="mt-1 divide-y divide-gray-100">
                {roomPlans.map((plan) => (
                  <PlanItem key={plan.id} plan={plan} isPast={isPast} />
                ))}
              </ul>
            </div>
          )
        );
      })}
    </section>
  );
}

function PlanItem({ plan, isPast }: { plan: VisitPlan; isPast: boolean }) {
  const [editing, setEditing] = useState(false);
  const param = { id: String(plan.id) };
  const update = useApiMutation({
    mutationFn: (json: { slots: number[]; openEnded: boolean }) =>
      call(api.api["visit-plans"][":id"].$patch({ param, json })),
    successMessage: "来室予定を変更しました",
    invalidate: [queryKeys.visitPlans],
    onSuccess: () => setEditing(false),
  });
  const remove = useApiMutation({
    mutationFn: () => call(api.api["visit-plans"][":id"].$delete({ param })),
    successMessage: "来室予定を削除しました",
    invalidate: [queryKeys.visitPlans],
  });
  const busy = update.isPending || remove.isPending;

  return (
    <li className="py-2">
      <div className="flex items-center gap-2">
        <UserAvatar user={plan.user} size="small" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-gray-800">{plan.user.displayName}</p>
          <p className="text-sm text-gray-600">{formatSlots(plan)}</p>
        </div>
        {plan.canEdit && !isPast && (
          <button
            type="button"
            disabled={busy}
            className="btn btn-secondary shrink-0 px-3 text-xs"
            onClick={() => setEditing((v) => !v)}
          >
            {editing ? "やめる" : "変更"}
          </button>
        )}
      </div>
      {editing && (
        <div className="mt-3 space-y-2">
          <VisitPlanForm
            initial={plan}
            busy={busy}
            submitLabel="変更する"
            onSubmit={({ slots, openEnded }) => update.mutate({ slots, openEnded })}
          />
          <button
            type="button"
            disabled={busy}
            className="btn w-full text-sm text-red-600 hover:bg-red-50"
            onClick={() => {
              if (window.confirm(`${plan.user.displayName}の来室予定を削除しますか？`))
                remove.mutate();
            }}
          >
            この予定を削除
          </button>
        </div>
      )}
    </li>
  );
}
