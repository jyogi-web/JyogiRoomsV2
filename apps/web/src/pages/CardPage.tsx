// 学生証管理（旧システムの nfc_cards/index を移植したもの）
// 登録済みの学生証の確認・削除と、学生証の登録を行う
import { useQuery } from "@tanstack/react-query";
import { QueryState } from "../components/QueryState.tsx";
import { api, call } from "../lib/api.ts";
import { formatFullDate } from "../lib/format.ts";
import { useApiMutation } from "../lib/mutation.ts";
import { queryKeys } from "../lib/queries.ts";
import { CardRegistration } from "./card/CardRegistration.tsx";
import { DeviceSection } from "./card/DeviceSection.tsx";
import { StudentCardBox } from "./card/StudentCardBox.tsx";

export function CardPage() {
  const card = useQuery({ queryKey: queryKeys.card, queryFn: () => call(api.api.card.$get()) });

  return (
    <div className="space-y-6 px-4 py-6 md:px-8">
      <h1 className="text-2xl font-bold text-gray-800">🪪 学生証管理</h1>

      <QueryState query={card}>
        {(data) => (data.card ? <RegisteredCard card={data.card} /> : <CardRegistration />)}
      </QueryState>

      <DeviceSection />

      <UsageGuide />
    </div>
  );
}

function RegisteredCard({
  card,
}: {
  card: {
    studentId: string | null;
    studentName: string | null;
    registeredAt: string;
    cardUidSuffix: string;
  };
}) {
  const remove = useApiMutation({
    mutationFn: () => call(api.api.card.$delete()),
    successMessage: "学生証を削除しました",
    invalidate: [queryKeys.card, queryKeys.me],
  });

  return (
    <div className="card p-6">
      <h2 className="mb-4 text-lg font-bold text-gray-800">登録済みカード</h2>
      <StudentCardBox
        studentName={card.studentName}
        studentId={card.studentId}
        headerRight={
          <span className="text-xs text-gray-500">{formatFullDate(card.registeredAt)} 登録</span>
        }
        // カード番号は末尾 4 桁だけ表示する
        footer={
          <p className="font-mono text-xs tracking-wider text-gray-500">
            カード番号: **** {card.cardUidSuffix}
          </p>
        }
      />
      <div className="mt-3 flex justify-end">
        <button
          type="button"
          disabled={remove.isPending}
          className="px-3 py-1.5 text-xs font-medium text-red-500 transition-colors hover:text-red-700"
          onClick={() => {
            if (window.confirm("このカードを削除しますか？")) remove.mutate();
          }}
        >
          カードを削除
        </button>
      </div>
    </div>
  );
}

function UsageGuide() {
  return (
    <div className="card p-6">
      <h2 className="mb-4 text-lg font-bold text-gray-800">使い方</h2>
      <div className="space-y-4">
        <div>
          <h3 className="mb-2 text-sm font-bold text-gray-700">学生証の登録方法</h3>
          <ol className="list-inside list-decimal space-y-1 text-sm text-gray-600">
            <li>登録する部室を選び、学籍番号を入力して「カード登録を開始」ボタンを押す</li>
            <li>2分以内に、選んだ部室のカードリーダーに学生証をかざす</li>
            <li>画面に表示されたカード情報を確認して「このカードを登録する」を押す</li>
          </ol>
        </div>
        <div>
          <h3 className="mb-2 text-sm font-bold text-gray-700">入退室の仕方</h3>
          <p className="text-sm text-gray-600">
            登録済みの学生証を部室のカードリーダーにかざすだけで入退室できます。
            <br />
            かざすたびに入室と退室が自動で切り替わります。
          </p>
        </div>
        <div className="rounded-lg border border-blue-200 bg-blue-50 p-3">
          <p className="text-xs text-blue-700">
            部室が閉まっている状態でかざすと自動で開室されます。
            <br />
            最後の1人が退室すると自動で閉室されます。
          </p>
        </div>
      </div>
    </div>
  );
}
