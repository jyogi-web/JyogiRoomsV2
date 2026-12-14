// ユーザーを検索して 1 人選ぶ入力欄（旧システムの譲渡画面の検索処理を移植したもの）
import { useEffect, useId, useRef, useState } from "react";
import { UserAvatar } from "../../components/UserAvatar.tsx";

export interface PickerUser {
  id: number;
  displayName: string;
  username: string | null;
  avatarUrl: string | null;
}

// ひらがなをカタカナに揃えて、どちらで入力しても検索に一致するようにする
const toKatakana = (text: string) =>
  text.replace(/[ぁ-ゖ]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x60));

function filterUsers(users: PickerUser[], query: string) {
  if (!query) return users;
  const q = toKatakana(query.toLowerCase());
  return users.filter(
    (u) =>
      toKatakana(u.displayName.toLowerCase()).includes(q) ||
      (u.username?.toLowerCase().includes(q) ?? false),
  );
}

export function UserPicker({
  users,
  selected,
  onSelect,
}: {
  users: PickerUser[];
  selected: PickerUser | null;
  onSelect: (user: PickerUser | null) => void;
}) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const listId = useId();

  // 入力欄と候補の外側をクリックしたら候補を閉じる
  useEffect(() => {
    const closeOnOutsideClick = (event: MouseEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("click", closeOnOutsideClick);
    return () => document.removeEventListener("click", closeOnOutsideClick);
  }, []);

  if (selected) {
    return (
      <div className="flex items-center justify-between rounded-lg border border-blue-200 bg-blue-50 p-3">
        <div className="flex items-center gap-3">
          <UserAvatar user={selected} size="small" />
          <div>
            <p className="text-sm font-semibold text-gray-800">{selected.displayName}</p>
            {selected.username && <p className="text-xs text-gray-500">@{selected.username}</p>}
          </div>
        </div>
        <button
          type="button"
          aria-label="選択を解除"
          className="text-lg text-gray-400 hover:text-gray-600"
          onClick={() => {
            setQuery("");
            onSelect(null);
          }}
        >
          &times;
        </button>
      </div>
    );
  }

  const filtered = filterUsers(users, query);
  return (
    <div className="relative" ref={containerRef}>
      <label htmlFor={`${listId}-input`} className="sr-only">
        ユーザーを検索
      </label>
      <input
        id={`${listId}-input`}
        type="text"
        value={query}
        placeholder="ユーザー名またはIDで検索"
        autoComplete="off"
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-transparent focus:ring-2 focus:ring-primary focus:outline-none"
        onChange={(event) => {
          setQuery(event.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
      />
      {open && (
        <div
          id={listId}
          role="listbox"
          aria-label="検索結果"
          className="absolute z-10 mt-1 max-h-60 w-full overflow-y-auto rounded-lg border border-gray-200 bg-white shadow-lg"
        >
          {filtered.length === 0 ? (
            <div className="px-3 py-2 text-sm text-gray-400">該当するユーザーがいません</div>
          ) : (
            filtered.map((user) => (
              <button
                key={user.id}
                type="button"
                role="option"
                aria-selected={false}
                className="flex w-full cursor-pointer items-center gap-3 px-3 py-2 text-left transition-colors hover:bg-gray-50"
                onClick={() => {
                  onSelect(user);
                  setOpen(false);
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
