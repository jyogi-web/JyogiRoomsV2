// 部室の開室・閉室の表示

export function OpenBadge({ isOpen, large = false }: { isOpen: boolean; large?: boolean }) {
  const size = large ? "px-2.5 py-1" : "px-2 py-0.5";
  const dot = large ? "h-2 w-2" : "h-1.5 w-1.5";
  return isOpen ? (
    <span
      className={`inline-flex items-center gap-1 rounded-full bg-green-100 text-xs font-semibold text-green-700 ${size}`}
    >
      <span className={`animate-pulse rounded-full bg-green-500 ${dot}`} />
      {large ? "開室中" : "開室"}
    </span>
  ) : (
    <span
      className={`inline-flex items-center gap-1 rounded-full bg-gray-100 text-xs font-semibold text-gray-500 ${size}`}
    >
      <span className={`rounded-full bg-gray-400 ${dot}`} />
      閉室
    </span>
  );
}

/** 状況を取得できなかった部室（閉室とは区別して表示する） */
export function UnknownBadge() {
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-700">
      ⚠️ 取得失敗
    </span>
  );
}
