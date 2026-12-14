// ユーザーの検索・選択（旧システムの入退室ログにあった JavaScript の絞り込みを移植したもの）
// 表示名・ユーザー名で検索できる。ひらがなで入力してもカタカナの名前に一致する
import { useEffect, useRef, useState } from "react";
import { UserAvatar } from "../../components/UserAvatar.tsx";

export interface UserOption {
  id: number;
  displayName: string;
  username: string | null;
  avatarUrl: string | null;
}

/** ひらがなをカタカナにそろえる */
const toKatakana = (s: string) =>
  s.replace(/[ぁ-ゖ]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x60));

function filterUsers(users: Array<UserOption>, query: string) {
  if (!query) return users.slice(0, 20);
  const q = toKatakana(query.toLowerCase());
  return users.filter(
    (u) =>
      toKatakana(u.displayName.toLowerCase()).includes(q) ||
      (u.username?.toLowerCase().includes(q) ?? false),
  );
}

export function UserSearch({
  users,
  selectedId,
  onChange,
}: {
  users: Array<UserOption>;
  selectedId: number | null;
  onChange: (userId: number | null) => void;
}) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  // 検索欄の外をクリックしたら候補を閉じる
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!containerRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("click", close);
    return () => document.removeEventListener("click", close);
  }, [open]);

  if (selectedId !== null) {
    const selected = users.find((u) => u.id === selectedId);
    return (
      <div className="flex items-center justify-between rounded-lg border border-blue-200 bg-blue-50 p-2">
        <div className="flex items-center gap-2">
          {selected && <UserAvatar user={selected} size="xs" />}
          <span className="text-sm font-medium text-gray-800">
            {selected?.displayName ?? `ユーザーID: ${selectedId}`}
          </span>
        </div>
        <button
          type="button"
          aria-label="ユーザーの絞り込みを解除"
          className="text-lg text-gray-400 hover:text-gray-600"
          onClick={() => {
            setQuery("");
            onChange(null);
          }}
        >
          &times;
        </button>
      </div>
    );
  }

  const results = filterUsers(users, query);
  return (
    <div ref={containerRef} className="relative">
      <input
        type="text"
        className="input text-sm"
        placeholder="ユーザー名で検索"
        autoComplete="off"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
      />
      {open && (
        <div
          role="listbox"
          className="absolute z-10 mt-1 max-h-60 w-full overflow-y-auto rounded-lg border border-gray-200 bg-white shadow-lg"
        >
          {results.length === 0 ? (
            <div className="px-3 py-2 text-sm text-gray-400">該当するユーザーがいません</div>
          ) : (
            results.map((user) => (
              <button
                key={user.id}
                type="button"
                className="flex w-full cursor-pointer items-center gap-3 px-3 py-2 text-left transition-colors hover:bg-gray-50"
                onClick={() => {
                  setOpen(false);
                  onChange(user.id);
                }}
              >
                <UserAvatar user={user} size="small" />
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-gray-800">{user.displayName}</p>
                  {user.username && <p className="text-xs text-gray-500">@{user.username}</p>}
                </div>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}
