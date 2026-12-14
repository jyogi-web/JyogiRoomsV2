// 学生証の登録（部室と学籍番号を入力 → その部室のカードリーダーにかざす → 読み取り結果を確認して登録）
// 旧システムの nfc_cards/index にあった登録の流れを React に移植したもの。
// 旧システムと違い、どの部室のリーダーで読み取るかと、自分の学籍番号を先に入力する。
// サーバーは学籍番号が一致する学生証だけを受け付けるため、他の人のカードが登録されることはない。
import type { MutableRefObject } from "react";
import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { QueryState } from "../../components/QueryState.tsx";
import { api, call } from "../../lib/api.ts";
import { useApiMutation } from "../../lib/mutation.ts";
import { queryKeys, useRoomsQuery } from "../../lib/queries.ts";
import { RegistrationProgress, registrationQueryKey } from "./RegistrationProgress.tsx";

// 確定前の登録申請を取り消す。失敗しても困らないので結果は無視する
// （申請は 2 分で自動的に期限切れになる）
function discardPendingRegistration(pendingIdRef: MutableRefObject<number | null>) {
  const id = pendingIdRef.current;
  if (id === null) return;
  pendingIdRef.current = null;
  // keepalive: タブを閉じる・更新するときでも、リクエストが送られるようにする
  void call(
    api.api.card.registrations[":id"].$delete(
      { param: { id: String(id) } },
      { init: { keepalive: true } },
    ),
  ).catch(() => {});
}

export function CardRegistration() {
  const queryClient = useQueryClient();
  const rooms = useRoomsQuery();
  const [roomId, setRoomId] = useState<number | null>(null);
  const [studentId, setStudentId] = useState("");
  const [registrationId, setRegistrationId] = useState<number | null>(null);
  // 画面を離れるときに取り消せるよう、確定前の申請の ID を保持する
  const pendingIdRef = useRef<number | null>(null);

  // 別の画面へ移動する・ページを閉じるときは、確定していない申請を取り消す
  useEffect(() => {
    const discard = () => discardPendingRegistration(pendingIdRef);
    window.addEventListener("pagehide", discard);
    return () => {
      window.removeEventListener("pagehide", discard);
      discard();
    };
  }, []);

  const start = useApiMutation({
    mutationFn: (input: { roomId: number; studentId: string }) =>
      call(api.api.card.registrations.$post({ json: input })),
    onSuccess: ({ registration }) => {
      // 開始直後の状態を保存しておき、最初の確認までの間も画面を表示できるようにする
      queryClient.setQueryData(registrationQueryKey(registration.id), { registration });
      pendingIdRef.current = registration.id;
      setRegistrationId(registration.id);
    },
  });

  const confirm = useApiMutation({
    mutationFn: async (id: number) => {
      const result = await call(
        api.api.card.registrations[":id"].confirm.$post({ param: { id: String(id) } }),
      );
      pendingIdRef.current = null; // 登録済みなので、画面を離れるときの取り消しは不要
      return result;
    },
    successMessage: "学生証を登録しました",
    invalidate: [queryKeys.card, queryKeys.me],
  });

  // 申請を取り消して、部室の選択に戻る
  const reset = () => {
    discardPendingRegistration(pendingIdRef);
    setRegistrationId(null);
  };

  return (
    <div className="card p-6">
      <h2 className="mb-4 text-lg font-bold text-gray-800">学生証を登録</h2>
      <p className="mb-4 text-sm text-gray-600">
        登録を開始すると2分間カードの読み取り待ち状態になります。
        <br />
        登録する部室と自分の学籍番号を入力し、その部室のカードリーダーに学生証をかざしてください。
      </p>

      <QueryState query={rooms}>
        {(data) => {
          if (registrationId !== null) {
            const registrationRoom = data.rooms.find((r) => r.room.id === roomId);
            return (
              <RegistrationProgress
                registrationId={registrationId}
                roomName={registrationRoom?.room.name ?? "選択した部室"}
                confirming={confirm.isPending}
                onConfirm={() => confirm.mutate(registrationId)}
                onReset={reset}
              />
            );
          }

          // 部室が 1 つだけなら最初から選択済みにする
          const selectedRoomId = roomId ?? (data.rooms.length === 1 ? data.rooms[0].room.id : null);
          return (
            <div>
              <fieldset className="mb-4">
                <legend className="mb-2 text-sm font-medium text-gray-700">登録する部室</legend>
                <div className="grid gap-2 sm:grid-cols-3">
                  {data.rooms.map(({ room }) => (
                    <label
                      key={room.id}
                      className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm ${
                        room.id === selectedRoomId
                          ? "border-primary bg-blue-50 font-medium text-primary"
                          : "border-gray-200 text-gray-700 hover:bg-gray-50"
                      }`}
                    >
                      <input
                        type="radio"
                        name="registration-room"
                        className="accent-primary"
                        checked={room.id === selectedRoomId}
                        onChange={() => setRoomId(room.id)}
                      />
                      {room.name}
                    </label>
                  ))}
                </div>
              </fieldset>
              <label className="mb-4 block max-w-xs">
                <span className="mb-1 block text-sm font-medium text-gray-700">学籍番号</span>
                <input
                  type="text"
                  className="input text-sm"
                  value={studentId}
                  onChange={(e) => setStudentId(e.target.value)}
                  placeholder="例: s24a001"
                  autoComplete="off"
                />
                <span className="mt-1 block text-xs text-gray-500">
                  学生証に記載されている学籍番号を入力してください。一致する学生証だけが登録されます。
                </span>
              </label>
              <button
                type="button"
                disabled={selectedRoomId === null || !studentId.trim() || start.isPending}
                className="btn btn-primary text-sm"
                onClick={() => {
                  if (selectedRoomId === null) return;
                  setRoomId(selectedRoomId);
                  start.mutate({ roomId: selectedRoomId, studentId: studentId.trim() });
                }}
              >
                カード登録を開始
              </button>
            </div>
          );
        }}
      </QueryState>
    </div>
  );
}
