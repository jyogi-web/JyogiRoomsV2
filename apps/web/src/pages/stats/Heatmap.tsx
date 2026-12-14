// 訪問カレンダー（旧システムの stats/me のヒートマップを移植したもの）
// 1マスが1日、1列が1週間（日曜始まり）。色が濃いほどその日の滞在時間が長い
import { useEffect, useRef, useState } from "react";
import { formatDuration, formatFullDate } from "../../lib/format.ts";

export interface HeatmapDay {
  date: string;
  seconds: number;
  /** 0〜4（色の濃さ） */
  level: number;
  /** 選択した期間に含まれる日か（含まれない日は空白にする） */
  inPeriod: boolean;
  rooms: Array<{ roomName: string; seconds: number }>;
}

// Tailwind は完成した文字列でクラス名を探すため、`bg-green-${n}` のようには書けない
const LEVEL_COLORS = [
  "bg-gray-100",
  "bg-green-200",
  "bg-green-400",
  "bg-green-600",
  "bg-green-800",
];
// 日曜から土曜までの7行のうち、月・水・金だけ表示する
const WEEKDAY_LABELS = ["", "月", "", "水", "", "金", ""];

function tooltipText(day: HeatmapDay) {
  return [
    formatFullDate(day.date),
    `合計: ${formatDuration(day.seconds)}`,
    ...day.rooms.map((r) => `${r.roomName}: ${formatDuration(r.seconds)}`),
  ].join("\n");
}

export function Heatmap({ days }: { days: Array<HeatmapDay> }) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [tooltip, setTooltip] = useState<{ text: string; target: DOMRect } | null>(null);

  const weeks: Array<Array<HeatmapDay>> = [];
  for (let i = 0; i < days.length; i += 7) {
    weeks.push(days.slice(i, i + 7));
  }

  // 最新の週が見えるように、右端までスクロールしておく
  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollLeft = el.scrollWidth;
  }, [days]);

  // スマートフォンにはマウスを離すイベントがないため、画面のどこかをタップしたら閉じる
  useEffect(() => {
    if (!tooltip) return;
    const close = () => setTooltip(null);
    document.addEventListener("click", close);
    return () => document.removeEventListener("click", close);
  }, [tooltip]);

  return (
    <>
      <div ref={scrollRef} className="overflow-x-auto">
        <div className="inline-flex gap-0.5">
          <div className="sticky left-0 z-10 mr-1 flex flex-col gap-0.5 bg-white text-xs text-gray-500">
            {WEEKDAY_LABELS.map((label, i) => (
              <div key={i} className="h-3 leading-3">
                {label}
              </div>
            ))}
          </div>
          {weeks.map((week) => (
            <div key={week[0]!.date} className="flex flex-col gap-0.5">
              {week.map((day) =>
                day.inPeriod ? (
                  <div
                    key={day.date}
                    className={`h-3 w-3 cursor-pointer rounded-sm ${LEVEL_COLORS[day.level] ?? LEVEL_COLORS[0]}`}
                    onMouseEnter={(e) =>
                      setTooltip({
                        text: tooltipText(day),
                        target: e.currentTarget.getBoundingClientRect(),
                      })
                    }
                    onMouseLeave={() => setTooltip(null)}
                    // 直前に表示したツールチップを、上の「画面のタップで閉じる」処理で消さないようにする
                    onClick={(e) => e.stopPropagation()}
                  />
                ) : (
                  // 期間外の日は、曜日の位置がずれないように空白のマスを置く
                  <div key={day.date} className="h-3 w-3" />
                ),
              )}
            </div>
          ))}
        </div>
      </div>
      {tooltip && <Tooltip text={tooltip.text} target={tooltip.target} />}
    </>
  );
}

/** マスの上に表示する説明。画面の端からはみ出さないように位置を調整する */
function Tooltip({ text, target }: { text: string; target: DOMRect }) {
  return (
    <div
      ref={(el) => {
        if (!el) return;
        const tip = el.getBoundingClientRect();
        const left = target.left + target.width / 2 - tip.width / 2;
        const top = target.top - tip.height - 8;
        el.style.left = `${Math.max(8, Math.min(left, window.innerWidth - tip.width - 8))}px`;
        // 上に収まらないときはマスの下に表示する
        el.style.top = `${top < 8 ? target.bottom + 8 : top}px`;
      }}
      className="pointer-events-none fixed z-50 rounded-lg bg-gray-900 px-3 py-2 text-xs whitespace-pre-line text-white shadow-lg"
    >
      {text}
    </div>
  );
}
