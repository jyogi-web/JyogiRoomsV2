// 来室予定の時間帯の表示

/** 1〜5 は 1〜5限、6 は放課後（サーバーの domain/visit-plans.ts と同じ） */
export const SLOTS = [1, 2, 3, 4, 5, 6];

export const slotLabel = (slot: number) => (slot === 6 ? "放課後" : `${slot}限`);

/** 続いている時間帯をまとめて表示する（例: 「2限、4限〜終了未定」「1限〜3限」） */
export function formatSlots({ slots, openEnded }: { slots: number[]; openEnded: boolean }) {
  const ranges: Array<{ start: number; end: number }> = [];
  for (const slot of slots) {
    const last = ranges.at(-1);
    if (last && last.end === slot - 1) last.end = slot;
    else ranges.push({ start: slot, end: slot });
  }
  return ranges
    .map(({ start, end }, i) => {
      if (openEnded && i === ranges.length - 1) return `${slotLabel(start)}〜終了未定`;
      return start === end ? slotLabel(start) : `${slotLabel(start)}〜${slotLabel(end)}`;
    })
    .join("、");
}
