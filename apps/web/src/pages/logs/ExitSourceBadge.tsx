// 退室方法のバッジ（旧システムの RoomStatusesHelper#exit_source_badge）
const LABELS: Record<string, string> = {
  nfc: "NFC",
  web: "Web",
  discord: "Discord",
  forced: "代理退室",
  room_close: "一斉退室",
};

export function ExitSourceBadge({
  source,
  small = false,
}: {
  source: string | null;
  small?: boolean;
}) {
  return (
    <span
      className={`inline-block rounded bg-gray-100 px-1.5 py-0.5 font-medium text-gray-600 ${small ? "text-[11px]" : "text-xs"}`}
    >
      {(source && LABELS[source]) ?? "不明"}
    </span>
  );
}
