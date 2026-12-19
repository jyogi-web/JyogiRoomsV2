// 来室予定の入力（部室と時間帯をボタンで選ぶ）
import { useState } from "react";
import { SLOTS, formatSlots, slotLabel } from "./slots.ts";

function ToggleButton({
  selected,
  onClick,
  children,
}: {
  selected: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      className={`btn min-h-11 px-2 text-sm ${selected ? "btn-primary" : "btn-secondary"}`}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

export function VisitPlanForm({
  rooms,
  initial,
  busy,
  submitLabel,
  onSubmit,
}: {
  /** 選べる部室。変更のときは部室を変えられないため指定しない */
  rooms?: Array<{ id: number; name: string }>;
  initial?: { slots: number[]; openEnded: boolean };
  busy: boolean;
  submitLabel: string;
  onSubmit: (value: { roomId: number | null; slots: number[]; openEnded: boolean }) => void;
}) {
  const [roomId, setRoomId] = useState<number | null>(null);
  const [slots, setSlots] = useState<number[]>(initial?.slots ?? []);
  const [openEnded, setOpenEnded] = useState(initial?.openEnded ?? false);
  const toggle = (slot: number) =>
    setSlots((current) =>
      (current.includes(slot) ? current.filter((s) => s !== slot) : [...current, slot]).sort(
        (a, b) => a - b,
      ),
    );
  const canSubmit = slots.length > 0 && (!rooms || roomId !== null);

  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit({ roomId, slots, openEnded });
      }}
    >
      {rooms && (
        <div className="grid grid-cols-3 gap-2" role="group" aria-label="部室">
          {rooms.map((room) => (
            <ToggleButton
              key={room.id}
              selected={roomId === room.id}
              onClick={() => setRoomId(room.id)}
            >
              {room.name}
            </ToggleButton>
          ))}
        </div>
      )}
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-6" role="group" aria-label="時間帯">
        {SLOTS.map((slot) => (
          <ToggleButton key={slot} selected={slots.includes(slot)} onClick={() => toggle(slot)}>
            {slotLabel(slot)}
          </ToggleButton>
        ))}
      </div>
      <label className="flex min-h-11 items-center gap-2 text-sm text-gray-700">
        <input
          type="checkbox"
          className="h-5 w-5"
          checked={openEnded}
          onChange={(e) => setOpenEnded(e.target.checked)}
        />
        帰る時間は未定（最後に選んだ時間帯から）
      </label>
      <button
        type="submit"
        disabled={busy || !canSubmit}
        className="btn btn-primary min-h-12 w-full text-sm"
      >
        {slots.length > 0 ? `${formatSlots({ slots, openEnded })} で${submitLabel}` : submitLabel}
      </button>
    </form>
  );
}
