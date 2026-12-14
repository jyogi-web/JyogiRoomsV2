// 学生証の登録申請の進み具合の表示（カード待ち → 読み取り結果の確認 / 期限切れ）
// 旧システムの nfc_cards/index にあったポーリングの JS を React に移植したもの
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Loading } from "../../components/QueryState.tsx";
import { ApiError, api, call, errorMessage } from "../../lib/api.ts";
import { StudentCardBox } from "./StudentCardBox.tsx";

/** 申請の状態を取得する query の key（["card"] 配下にすると、登録確定時の再取得で 404 になるため分けている） */
export const registrationQueryKey = (id: number) => ["card-registration", id] as const;

const POLLING_INTERVAL_MS = 1500;

// 申請が見つからないなど（4xx）は、確認を続けても結果が変わらないので止める
const isClientError = (error: unknown) =>
  error instanceof ApiError && error.status >= 400 && error.status < 500;

const grayButtonClass =
  "rounded-lg bg-gray-200 px-4 py-2 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-300";

export function RegistrationProgress({
  registrationId,
  roomName,
  confirming,
  onConfirm,
  onReset,
}: {
  registrationId: number;
  roomName: string;
  confirming: boolean;
  onConfirm: () => void;
  /** 申請を取り消して、部室の選択からやり直す */
  onReset: () => void;
}) {
  const query = useQuery({
    queryKey: registrationQueryKey(registrationId),
    queryFn: () =>
      call(api.api.card.registrations[":id"].$get({ param: { id: String(registrationId) } })),
    // 期限切れになるまで、読み取り結果を確認し続ける。通信エラーのときも次の確認で再試行する
    refetchInterval: (q) =>
      q.state.data?.registration.state === "expired" || isClientError(q.state.error)
        ? false
        : POLLING_INTERVAL_MS,
    retry: (count, error) => !isClientError(error) && count < 2,
  });
  const registration = query.data?.registration;

  // 登録の確定中は、確定で申請が消えたことによる「見つからない」エラーを表示しない
  const failed = isClientError(query.error) || (!registration && !query.isPending);
  if (failed && !confirming) {
    return <ErrorView message={errorMessage(query.error)} onRetry={onReset} />;
  }
  if (!registration) return <Loading />;

  if (registration.state === "expired") {
    return <ErrorView message="タイムアウトしました。再度お試しください。" onRetry={onReset} />;
  }

  if (registration.state === "waiting") {
    return (
      <div>
        <div className="mb-4 flex items-center gap-3">
          <div className="h-5 w-5 animate-spin rounded-full border-2 border-primary border-t-transparent" />
          <p className="text-sm font-medium text-gray-700">カードを読み取り中...</p>
        </div>
        <p className="mb-1 text-xs text-gray-500">
          {roomName}のカードリーダーに学生証をかざしてください
        </p>
        {registration.rejectedAt && (
          <p className="mb-2 rounded-lg bg-amber-50 p-3 text-xs text-amber-800" role="alert">
            入力した学籍番号と一致しないカードが読み取られました。入力した学籍番号と、かざした学生証を確認してください（学生証以外のカードは登録できません）。
          </p>
        )}
        <Countdown expiresAt={registration.expiresAt} />
        <button type="button" className={grayButtonClass} onClick={onReset}>
          キャンセル
        </button>
      </div>
    );
  }

  // 読み取り済み。氏名や学籍番号が取れていなければ登録できない
  if (!registration.studentId || !registration.studentName) {
    return (
      <ErrorView
        message="学生証の情報を読み取れませんでした。もう一度登録を始めて、長めにかざしてみてください。"
        onRetry={onReset}
      />
    );
  }
  return (
    <div>
      <p className="mb-3 text-sm font-medium text-green-600">カードを読み取りました</p>
      <div className="mb-4">
        <StudentCardBox studentName={registration.studentName} studentId={registration.studentId} />
      </div>
      <p className="mb-1 text-sm text-gray-600">
        あなた自身の学生証であることを確認して、登録してください。
      </p>
      <Countdown expiresAt={registration.expiresAt} />
      <div className="flex gap-3">
        <button
          type="button"
          disabled={confirming}
          className="btn btn-primary text-sm"
          onClick={onConfirm}
        >
          このカードを登録する
        </button>
        <button type="button" className={grayButtonClass} onClick={onReset}>
          キャンセル
        </button>
      </div>
    </div>
  );
}

function ErrorView({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div>
      <div className="mb-4 rounded-lg border border-red-200 bg-red-50 p-4">
        <p className="text-sm text-red-700">{message}</p>
      </div>
      <button type="button" className="btn btn-primary text-sm" onClick={onRetry}>
        再試行
      </button>
    </div>
  );
}

/** 残り時間の表示。見た目だけの表示で、期限切れの判定はサーバーの状態で行う */
function Countdown({ expiresAt }: { expiresAt: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const seconds = Math.max(0, Math.ceil((new Date(expiresAt).getTime() - now) / 1000));
  return (
    <p className="mb-3 text-xs text-gray-500">
      残り時間: <span className="font-mono">{seconds}</span>秒
    </p>
  );
}
