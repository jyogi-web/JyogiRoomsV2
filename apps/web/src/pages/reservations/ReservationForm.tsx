// 予約の入力フォーム（新規作成・編集で共通）
// 日付は変更できない（変えたい場合は予約し直す）。入力内容の検証はサーバー側で行い、
// エラーはトーストで表示してフォームの入力内容は保持する。
import { useState } from "react";
import { Icon } from "../../components/Icons.tsx";
import { formatDateWithWeekday } from "./dates.ts";

export interface ReservationFormValues {
  startTime: string;
  endTime: string;
  purpose: string;
  notifyKeyHolders: boolean;
}

const TIME_INPUT_CLASS =
  "block w-full max-w-full rounded-lg border border-gray-300 bg-white p-2 pl-8 text-sm text-gray-900 focus:border-primary focus:ring-primary sm:p-2.5 sm:pl-10 sm:text-lg";
const LABEL_CLASS = "mb-2 block text-sm font-bold text-gray-700";

export function ReservationForm({
  date,
  initialValues,
  submitText,
  showNotifyOption,
  isPending,
  onSubmit,
}: {
  /** YYYY-MM-DD */
  date: string;
  initialValues: ReservationFormValues;
  submitText: string;
  /** 「鍵持ちにメンションする」を表示する（新規作成時のみ） */
  showNotifyOption: boolean;
  isPending: boolean;
  onSubmit: (values: ReservationFormValues) => void;
}) {
  const [startTime, setStartTime] = useState(initialValues.startTime);
  const [endTime, setEndTime] = useState(initialValues.endTime);
  const [purpose, setPurpose] = useState(initialValues.purpose);
  const [notifyKeyHolders, setNotifyKeyHolders] = useState(initialValues.notifyKeyHolders);

  function changeStartTime(value: string) {
    setStartTime(value);
    // 終了時間が未入力、または開始時間以前になった場合は、開始時間に合わせる
    if (!endTime || endTime <= value) setEndTime(value);
  }

  return (
    <form
      className="space-y-6"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit({ startTime, endTime, purpose, notifyKeyHolders });
      }}
    >
      <div>
        <label htmlFor="reservation-date" className={LABEL_CLASS}>
          日付
        </label>
        <div className="relative">
          <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3">
            <Icon name="calendar" className="h-5 w-5 text-gray-400" />
          </div>
          <input
            id="reservation-date"
            type="text"
            value={formatDateWithWeekday(date)}
            disabled
            className="block w-full cursor-not-allowed rounded-lg border border-gray-300 bg-gray-50 p-2.5 pl-10 text-sm font-medium text-gray-800"
          />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2 overflow-hidden sm:gap-4">
        <div className="min-w-0 overflow-hidden">
          <label htmlFor="reservation-start-time" className={LABEL_CLASS}>
            開始時間
          </label>
          <div className="relative">
            <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3">
              <Icon name="clock" className="h-5 w-5 text-gray-400" />
            </div>
            <input
              id="reservation-start-time"
              type="time"
              required
              value={startTime}
              onChange={(event) => changeStartTime(event.target.value)}
              className={TIME_INPUT_CLASS}
            />
          </div>
        </div>
        <div className="min-w-0 overflow-hidden">
          <label htmlFor="reservation-end-time" className={LABEL_CLASS}>
            終了時間
          </label>
          <div className="relative">
            <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3">
              <Icon name="clock" className="h-5 w-5 text-gray-400" />
            </div>
            <input
              id="reservation-end-time"
              type="time"
              required
              value={endTime}
              onChange={(event) => setEndTime(event.target.value)}
              className={TIME_INPUT_CLASS}
            />
          </div>
        </div>
      </div>

      <div>
        <label htmlFor="reservation-purpose" className={LABEL_CLASS}>
          利用目的（任意）
        </label>
        <input
          id="reservation-purpose"
          type="text"
          placeholder="例：面接、会議など"
          maxLength={15}
          value={purpose}
          onChange={(event) => setPurpose(event.target.value)}
          className="block w-full rounded-lg border border-gray-300 bg-white p-2.5 text-sm text-gray-900 focus:border-primary focus:ring-primary"
        />
      </div>

      {showNotifyOption && (
        <div className="flex items-center gap-2">
          <input
            id="reservation-notify"
            type="checkbox"
            checked={notifyKeyHolders}
            onChange={(event) => setNotifyKeyHolders(event.target.checked)}
            className="h-4 w-4 rounded border-gray-300 text-primary focus:ring-primary"
          />
          <label htmlFor="reservation-notify" className="text-sm text-gray-700">
            鍵持ちにメンションする
          </label>
        </div>
      )}

      <div className="pt-6">
        <button
          type="submit"
          disabled={isPending}
          className="btn btn-primary w-full justify-center py-3 text-base shadow-lg shadow-primary/30"
        >
          {submitText}
        </button>
      </div>
    </form>
  );
}
